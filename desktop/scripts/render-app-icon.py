"""Rendert das App-Icon (29.11.2026): die gelbe Koordination im 3D-Fell, groß und unten angeschnitten wie in der
Kachel der App, auf warmem Schwarz mit weichem Schein. Das Fell ist ein Blender-Render
(scripts/render-fell.py --out scripts/fell-roh/icon --fur fluffy --size 1100, dann
scripts/faerbe-fell.py --roh scripts/fell-roh/icon --icon desktop/scripts/icon-fell.webp), Augen als SVG darüber.
Chrome im Headless-Modus setzt alles zusammen.

Aufruf (aus teamwerk/):  python3 desktop/scripts/render-app-icon.py
Schreibt:
  desktop/src-tauri/icons/source.png                       Mac, 1024 px im macOS-Raster (824er Fläche, Rand transparent)
  ios/Teamwerk/Assets.xcassets/AppIcon.appiconset/icon.png iPhone, 1024 px randlos und deckend (iOS rundet selbst)
  web/public/app-icon.png                                  256 px, Vorschau in den Einstellungen und Apple-Touch-Icon
Danach für den Mac:  cd desktop && npx tauri icon src-tauri/icons/source.png
Das Favicon (web/public/favicon.svg) ist dieselbe Figur flach, ohne Fell.
"""
import os, subprocess, tempfile

ROOT = os.path.normpath(os.path.join(os.path.dirname(__file__), '..', '..'))
CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'

import base64
FUR_PNG = os.path.join(os.path.dirname(__file__), 'icon-fell.webp')
FUR_URI = 'data:image/webp;base64,' + base64.b64encode(open(FUR_PNG, 'rb').read()).decode()


def plush(x, y, w):
    """Figur in einer 40er Box wie Bot(): Fellbild füllt die Box, Augen auf 22.5."""
    return f'''<svg x="{x}" y="{y}" width="{w}" height="{w}" viewBox="0 0 40 40" overflow="visible">
  <image href="{FUR_URI}" x="0" y="0" width="40" height="40"/>
  <g fill="#f6f2ea"><ellipse cx="15.4" cy="22.5" rx="2.5" ry="3.7"/><ellipse cx="24.6" cy="22.5" rx="2.5" ry="3.7"/></g>
</svg>'''


def icon_svg(mac: bool) -> str:
    """mac=True: Fläche 824 px mit Rundung und Schatten im 1024er Raster. Sonst randlos (iPhone)."""
    if mac:
        ox, k = 100, 1.0
        shape = '<rect x="100" y="100" width="824" height="824" rx="185"/>'
    else:  # die 824er Fläche auf 1024 aufziehen
        ox, k = 0, 1024 / 824
        shape = '<rect width="1024" height="1024"/>'
    t = lambda v: (v - 100) * k + ox  # Koordinate aus dem Mac-Raster
    inner = (
        # Schein hinter dem Kopf
        f'<ellipse cx="{t(512)}" cy="{t(470)}" rx="{340 * k}" ry="{280 * k}" fill="#f2a446" opacity=".16" filter="url(#soft)"/>'
        # Figur füllt die Fläche und ist unten angeschnitten, wie in der Kachel
        + plush(t(100), t(100), 824 * k)
    )
    edge = '<rect x="101" y="101" width="822" height="822" rx="184" fill="none" stroke="#fff" stroke-opacity=".08" stroke-width="2"/>' if mac else ''
    shadow = ' filter="url(#drop)"' if mac else ''
    return f'''<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024" viewBox="0 0 1024 1024">
<defs>
  <filter id="soft" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="{60 * k}"/></filter>
  <filter id="drop" x="-10%" y="-10%" width="120%" height="130%"><feDropShadow dx="0" dy="14" stdDeviation="18" flood-opacity=".3"/></filter>
  <radialGradient id="bg" cx=".5" cy=".35" r=".8"><stop offset="0" stop-color="#1c1915"/><stop offset="1" stop-color="#0b0a09"/></radialGradient>
  <clipPath id="clip">{shape}</clipPath>
</defs>
<g{shadow}>{shape.replace('/>', ' fill="url(#bg)"/>')}</g>
<g clip-path="url(#clip)">{inner}</g>
{edge}
</svg>'''


def render(svg: str, out: str, size: int = 1024):
    with tempfile.TemporaryDirectory() as tmp:
        page = os.path.join(tmp, 'icon.html')
        with open(page, 'w') as f:
            f.write(f'<!doctype html><style>html,body{{margin:0;background:transparent}}svg{{display:block;width:{size}px;height:{size}px}}</style>{svg}')
        subprocess.run([CHROME, '--headless=new', '--disable-gpu', '--hide-scrollbars', '--force-device-scale-factor=1',
                        '--default-background-color=00000000', f'--window-size={size},{size}', f'--screenshot={out}', page],
                       check=True, capture_output=True)
    print('geschrieben:', os.path.relpath(out, ROOT))


if __name__ == '__main__':
    render(icon_svg(True), os.path.join(ROOT, 'desktop/src-tauri/icons/source.png'))
    render(icon_svg(False), os.path.join(ROOT, 'ios/Teamwerk/Assets.xcassets/AppIcon.appiconset/icon.png'))
    os.makedirs(os.path.join(ROOT, 'web/public'), exist_ok=True)
    render(icon_svg(False), os.path.join(ROOT, 'web/public/app-icon.png'), 256)
