#!/bin/sh
# Session du tableau (1.2.1) : /usr/bin/labwc-pi sans « -m ». Sans la fusion des
# configurations, labwc ne lit que ~/.config/labwc/autostart (kanshi et
# pi/kiosque.sh) : ni wf-panel-pi, ni pcmanfm-pi, donc ni barre ni fond d'écran.
. /usr/bin/setup_env
if raspi-config nonint is_pi; then
  export WLR_DRM_FORCE_LIBLIFTOFF=1
  raspi-config nonint gpu_has_mmu || export WLR_RENDERER=pixman
fi
exec /usr/bin/labwc
