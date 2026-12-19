# Ustawienia dla dmgbuild (Python) – zapisuje .DS_Store wprost, więc tło i ikony działają też w GitHub Actions bez Findera.
# Uruchamiane z build/dmg-mac.sh:  dmgbuild -s build/dmg/ustawienia.py -D app=… -D tlo=… "Craftmate" plik.dmg
import os
app = defines['app']                      # noqa: F821 (dmgbuild podaje `defines`)
tlo = defines['tlo']                      # noqa: F821 – .tiff z wersją zwykłą i retina (@2x)
ikona = defines.get('ikona')              # noqa: F821
nazwa = os.path.basename(app)

format = 'UDZO'
filesystem = 'HFS+'
files = [app]
symlinks = {'Applications': '/Applications'}
if ikona:
    icon = ikona
background = tlo
# okno dokładnie w rozmiarze tła (660×420) – bez pasków, żeby nic nie wystawało poza obrazek
window_rect = ((200, 140), (660, 420))
show_status_bar = False
show_tab_view = False
show_toolbar = False
show_pathbar = False
show_sidebar = False
default_view = 'icon-view'
show_icon_preview = False
include_icon_view_settings = True
arrange_by = None
grid_offset = (0, 0)
grid_spacing = 100
label_pos = 'bottom'
text_size = 13
icon_size = 128
icon_locations = {nazwa: (175, 205), 'Applications': (485, 205)}
hide_extensions = [nazwa]
