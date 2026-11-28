"""Rendert das App-Icon „Bühne“ (28.11.2026): die gelbe Koordination allein, groß und mit ganzem Kopf auf warmem
Schwarz, dahinter ein weicher Schein, unten an der Kante der Glut-Lichtpunkt. Figur wie Bot() in web/src/ui.tsx
(Farben aus web/src/pluesch.css). Das Fell ist ein SVG-Filter, deshalb rendert Chrome im Headless-Modus statt Python.
Entwurf: mockups/app-icon-clean.html, Variante B.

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

SUN = ('#e8b23c', '#ffe39a', '#94660e')  # --p, --p-hi, --p-lo der Koordination

# Fell wie #tw-fur in ui.tsx, aber feiner und mit weniger Körnung: im Icon ist die Figur rund 16-mal so groß
# wie in der Seitenleiste, mit den Werten aus der App würde das Fell zu grobem Sand.
FUR = '''<filter id="fur" x="-20%" y="-20%" width="140%" height="140%" color-interpolation-filters="sRGB">
  <feTurbulence type="fractalNoise" baseFrequency="2.0" numOctaves="3" seed="7" result="n"/>
  <feDisplacementMap in="SourceGraphic" in2="n" scale="1.8" xChannelSelector="R" yChannelSelector="G" result="d"/>
  <feTurbulence type="fractalNoise" baseFrequency="3.6" numOctaves="2" seed="11" result="g"/>
  <feColorMatrix in="g" type="matrix" values="0.33 0.33 0.33 0 0 0.33 0.33 0.33 0 0 0.33 0.33 0.33 0 0 0 0 0 0 1" result="gg"/>
  <feComposite in="d" in2="gg" operator="arithmetic" k1="0.42" k2="0.82" k3="0" k4="0" result="t"/>
  <feComposite in="t" in2="d" operator="in"/>
</filter>'''


def plush(x, y, w):
    """Figur in einer 40er Box wie Bot(): Kopf ganz sichtbar (cy 30.5, rx 21, ry 19.5), Augen auf 22.5."""
    c, hi, lo = SUN
    return f'''<svg x="{x}" y="{y}" width="{w}" height="{w}" viewBox="0 0 40 40" overflow="visible">
  <defs><radialGradient id="pg" cx=".42" cy=".2" r=".72"><stop offset="0" stop-color="{hi}"/><stop offset=".45" stop-color="{c}"/><stop offset="1" stop-color="{lo}"/></radialGradient></defs>
  <ellipse cx="20" cy="30.5" rx="21" ry="19.5" fill="url(#pg)" filter="url(#fur)"/>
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
        f'<ellipse cx="{t(512)}" cy="{t(560)}" rx="{300 * k}" ry="{260 * k}" fill="#f2a446" opacity=".13" filter="url(#soft)"/>'
        # Glut-Lichtpunkt an der Unterkante
        + f'<ellipse cx="{t(512)}" cy="{t(918)}" rx="{190 * k}" ry="{34 * k}" fill="#fc964c" opacity=".55" filter="url(#blur)"/>'
        + plush(t(222), t(186), 580 * k)
        + f'<rect x="{t(372)}" y="{t(921)}" width="{280 * k}" height="{3 * k}" rx="{1.5 * k}" fill="#ffd3a8" opacity=".9"/>'
    )
    edge = '<rect x="101" y="101" width="822" height="822" rx="184" fill="none" stroke="#fff" stroke-opacity=".08" stroke-width="2"/>' if mac else ''
    shadow = ' filter="url(#drop)"' if mac else ''
    return f'''<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024" viewBox="0 0 1024 1024">
<defs>
  {FUR}
  <filter id="blur" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="{26 * k}"/></filter>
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
