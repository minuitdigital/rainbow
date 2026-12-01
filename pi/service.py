# -*- coding: utf-8 -*-
"""
Service du Pi : `python3 pi/service.py [port]`. Un seul processus.
Sert la page (comme serve.py), lit les GPIO avec 20 ms d'anti-rebond et
pousse chaque changement à la page par WebSocket sur /ws. Broches : MATERIEL §7.

La page se branche avec « ?pi » (src/pi.js). Sans gpiozero (ordinateur),
le service sert quand même la page ; /ws reste ouvert, muet.
"""

import base64
import glob
import hashlib
import json
import os
import select
import struct
import sys
import threading
import time

try:
    import fcntl
except ImportError:  # Windows : pas de manette à régler
    fcntl = None

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..'))
import serve  # noqa: E402

try:
    from gpiozero import Button, PWMLED
except ImportError:
    Button = PWMLED = None

# commande -> numéro GPIO (BCM). Poussoirs : un message à l'appui, et
# {'k': 'relache'} au relâché (pour /test/ ; plaque.relache n'existe pas).
# Interrupteurs : un message à chaque changement, et l'état à la connexion.
# ALLUMAGE (GPIO 3) n'est pas lu ici : l'overlay gpio-shutdown le tient (config.txt).
PUSH = {'arcEnCiel': 5, 'teleportation': 6, 'repere': 13, 'maison': 19}
SWITCH = {'couloir': 17, 'couleur': 27, 'interface': 22, 'formule': 23, 'poeme': 24}
# LED du tableau, en PWM, 470 Ω en série : la page envoie /led?0..1
# (0 = papier sous le piéton, éteinte ; 1 = le plus fort de la Terre).
LED = 18
led = None

clients = set()
lock = threading.Lock()
switches = {}
pad = {'a': [], 'b': []}   # la manette lue dans js0 : axes -1..1, boutons

# Les réglages 1.2 de l'admin : le Pi fait foi. Hors du dépôt, pour ne
# jamais gêner un `git pull`. Seulement ce qui diffère du code.
REGLAGES = os.path.expanduser('~/reglages-1-2.json')


def read_reglages():
    try:
        with open(REGLAGES, encoding='utf-8') as f:
            o = json.load(f)
        return o if isinstance(o, dict) else {}
    except (OSError, ValueError):
        return {}


def frame(text):
    """Trame WebSocket texte, serveur -> client (non masquée)."""
    b = text.encode('utf-8')
    n = len(b)
    head = bytes([0x81, n]) if n < 126 else bytes([0x81, 126]) + n.to_bytes(2, 'big')
    return head + b


def send(wfile, msg):
    wfile.write(frame(json.dumps(msg)))
    wfile.flush()


def broadcast(msg):
    with lock:
        for w in list(clients):
            try:
                send(w, msg)
            except OSError:
                clients.discard(w)


def start_gpio():
    global led
    if Button is None:
        print('  gpiozero absent : pas de GPIO')
        return
    led = PWMLED(LED)
    for name, pin in PUSH.items():
        b = Button(pin, pull_up=True, bounce_time=0.02)
        b.when_pressed = lambda n=name: broadcast({'k': n})
        b.when_released = lambda n=name: broadcast({'k': 'relache', 'v': n})
        switches[name] = b  # garde la référence : sinon le ramasse-miettes la ferme
    for name, pin in SWITCH.items():
        b = Button(pin, pull_up=True, bounce_time=0.02)
        # Câblés à l'envers sur le tableau (22/10) : contact fermé = sur –.
        b.when_pressed = lambda n=name: broadcast({'k': n, 'v': False})
        b.when_released = lambda n=name: broadcast({'k': n, 'v': True})
        switches[name] = b


def no_dead_zone():
    """Linux (joydev) met une zone morte de 1/16 de la course au milieu de
    chaque axe, et Chromium lit joydev : on la retire. La Leonardo envoie
    0..65535. Refait à chaque connexion de la page, car un nouveau
    branchement (ou un nouveau chargement du croquis) la remet."""
    if fcntl is None:
        return
    for js in glob.glob('/dev/input/js*'):
        try:
            fd = os.open(js, os.O_RDONLY | os.O_NONBLOCK)
            n = struct.unpack('B', fcntl.ioctl(fd, 0x80016a11, bytes(1)))[0]  # JSIOCGAXES
            # JS_CORR_BROKEN, centre 32767, pente 2^29 / 32767, sans zone morte
            corr = struct.pack('8ihH', 32767, 32767, 16384, 16384, 0, 0, 0, 0, 0, 1) * n
            fcntl.ioctl(fd, 0x40246a21, corr)  # JSIOCSCORR
            os.close(fd)
        except OSError as e:
            print('  %s : %s' % (js, e))


def read_pad():
    """La manette passée à la page par /ws. Chromium tient chaque axe à 0
    tant qu'il ne l'a pas vu près du milieu (kMinAxisResetValue, 0,1) : le
    premier demi-tour d'un rotatif était perdu. js0 donne tout l'état dès
    l'ouverture. Au plus un message par 20 ms, et seulement s'il a bougé."""
    sent = {'a': [], 'b': []}
    last = 0
    while True:
        try:
            fd = os.open('/dev/input/js0', os.O_RDONLY)
        except OSError:
            time.sleep(2)
            continue
        no_dead_zone()
        last = time.monotonic()   # la rafale d'ouverture part entière, 20 ms après
        try:
            while True:
                if select.select([fd], [], [], 0.02)[0]:
                    e = os.read(fd, 8)
                    if len(e) < 8:
                        break
                    _, v, t, n = struct.unpack('IhBB', e)
                    key, val = ('b', v != 0) if t & 1 else ('a', round(v / 32767, 3))
                    with lock:
                        pad[key] += [0] * (n + 1 - len(pad[key]))
                        pad[key][n] = val
                now = time.monotonic()
                if now - last < 0.02:
                    continue
                with lock:
                    moved = pad['b'] != sent['b'] or len(pad['a']) != len(sent['a']) or any(
                        abs(x - y) > 0.004 for x, y in zip(pad['a'], sent['a']))
                    snap = {'a': list(pad['a']), 'b': list(pad['b'])}
                if moved:
                    broadcast({'k': 'pad', 'v': snap})
                    sent, last = snap, now
        except OSError:
            pass
        os.close(fd)
        with lock:
            pad['a'], pad['b'] = [], []


class Handler(serve.Handler):

    def reply_json(self, code, obj):
        b = json.dumps(obj).encode()
        self.send_response(code)
        self.send_header('Content-Type', 'application/json')
        self.send_header('Content-Length', str(len(b)))
        self.end_headers()
        self.wfile.write(b)

    def do_POST(self):
        """/reglages : {nom: nombre, ...}, gardé puis poussé aux pages."""
        if self.path != '/reglages':
            return self.send_error(404)
        n = int(self.headers.get('Content-Length') or 0)
        if not 0 < n < 4096:
            return self.send_error(400)
        try:
            new = json.loads(self.rfile.read(n))
        except ValueError:
            return self.send_error(400)
        if not isinstance(new, dict) or not all(
                isinstance(k, str) and len(k) < 32 and isinstance(v, (int, float))
                and not isinstance(v, bool) for k, v in new.items()):
            return self.send_error(400)
        with lock:
            o = read_reglages()
            o.update(new)
            with open(REGLAGES, 'w', encoding='utf-8') as f:
                json.dump(o, f)
        broadcast({'k': 'reglages', 'v': new})
        self.reply_json(200, o)

    def do_GET(self):
        path, _, query = self.path.partition('?')
        if path == '/led':
            try:
                v = min(1.0, max(0.0, float(query)))
            except ValueError:
                return self.send_error(400)
            if led is not None:
                led.value = v
            self.send_response(204)
            return serve.http.server.SimpleHTTPRequestHandler.end_headers(self)
        if path == '/reglages':
            with lock:
                return self.reply_json(200, read_reglages())
        if path != '/ws':
            return super().do_GET()
        key = self.headers.get('Sec-WebSocket-Key')
        if not key:
            return self.send_error(400)
        accept = base64.b64encode(hashlib.sha1(
            (key + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11').encode()).digest()).decode()
        self.send_response(101, 'Switching Protocols')
        self.send_header('Upgrade', 'websocket')
        self.send_header('Connection', 'Upgrade')
        self.send_header('Sec-WebSocket-Accept', accept)
        # Pas serve.Handler.end_headers : le cache n'a rien à faire ici.
        http_end = serve.http.server.SimpleHTTPRequestHandler.end_headers
        http_end(self)
        self.close_connection = True
        no_dead_zone()
        with lock:
            try:
                if pad['a']:
                    send(self.wfile, {'k': 'pad', 'v': pad})
                for name in SWITCH:
                    if name in switches:
                        send(self.wfile, {'k': name, 'v': not switches[name].is_pressed})
            except OSError:
                return
            clients.add(self.wfile)
        try:
            while self.rfile.read(1024):  # on ignore ce que dit la page ; EOF = fermée
                pass
        except OSError:
            pass
        finally:
            with lock:
                clients.discard(self.wfile)


if __name__ == '__main__':
    port = int(sys.argv[1]) if len(sys.argv) > 1 else 8000
    start_gpio()
    no_dead_zone()
    if fcntl is not None:
        threading.Thread(target=read_pad, daemon=True).start()
    print('Estimateur — service du Pi\n  http://localhost:%d/?pi\n' % port)
    try:
        with serve.Server(('', port), Handler) as httpd:
            httpd.serve_forever()
    except KeyboardInterrupt:
        print('\narrêté.')
