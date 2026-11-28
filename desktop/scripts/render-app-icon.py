"""Rendert das App-Icon „Zu dritt“ (28.11.2026): Koordination vorne, Support und Lead-Recherche dahinter,
als Plüsch-Figuren wie Bot() in web/src/ui.tsx (Farben aus web/src/pluesch.css). Das Fell ist ein SVG-Filter,
deshalb rendert Chrome im Headless-Modus statt Python.

Aufruf (aus teamwerk/):  python3 desktop/scripts/render-app-icon.py
Schreibt:
  desktop/src-tauri/icons/source.png                       Mac, 1024 px im macOS-Raster (824er Fläche, Rand transparent)
  ios/Teamwerk/Assets.xcassets/AppIcon.appiconset/icon.png iPhone, 1024 px randlos und deckend (iOS rundet selbst)
  web/public/app-icon.png                                  256 px, Vorschau in den Einstellungen
Danach für den Mac:  cd desktop && npx tauri icon src-tauri/icons/source.png
"""
import os, subprocess, tempfile

ROOT = os.path.normpath(os.path.join(os.path.dirname(__file__), '..', '..'))
CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'

FACES = {  # --p, --p-hi, --p-lo
    'sun': ('#e8b23c', '#ffe39a', '#94660e'),
    'violet': ('#8a7be0', '#d2cbff', '#433a93'),
    'teal': ('#2fa7a3', '#9fe6e2', '#11605d'),
}

# Fell wie #tw-fur in ui.tsx, aber feiner: im Icon ist eine Figur 30-mal so groß wie in der Seitenleiste,
# mit den Werten aus der App würde das Fell zu grobem Sand.
FUR = '''<filter id="fur" x="-20%" y="-20%" width="140%" height="140%" color-interpolation-filters="sRGB">
  <feTurbulence type="fractalNoise" baseFrequency="1.9" numOctaves="3" seed="7" result="n"/>
  <feDisplacementMap in="SourceGraphic" in2="n" scale="2.2" xChannelSelector="R" yChannelSelector="G" result="d"/>
  <feTurbulence type="fractalNoise" baseFrequency="3.2" numOctaves="2" seed="11" result="g"/>
  <feColorMatrix in="g" type="matrix" values="0.33 0.33 0.33 0 0 0.33 0.33 0.33 0 0 0.33 0.33 0.33 0 0 0 0 0 0 1" result="gg"/>
  <feComposite in="d" in2="gg" operator="arithmetic" k1="1.1" k2="0.5" k3="0" k4="0" result="t"/>
  <feComposite in="t" in2="d" operator="in"/>
</filter>'''


def plush(face, x, y, w, look=(0, 0)):
    c, hi, lo = FACES[face]
    gid = 'g' + face
    return f'''<svg x="{x}" y="{y}" width="{w}" height="{w}" viewBox="0 0 40 40" overflow="visible">
  <defs><radialGradient id="{gid}" cx=".42" cy=".22" r=".7"><stop offset="0" stop-color="{hi}"/><stop offset=".45" stop-color="{c}"/><stop offset="1" stop-color="{lo}"/></radialGradient></defs>
  <ellipse cx="20" cy="29" rx="25" ry="24" fill="url(#{gid})" filter="url(#fur)"/>
  <g fill="#f6f2ea" transform="translate({look[0]} {look[1]})"><ellipse cx="15.4" cy="21.5" rx="2.5" ry="3.7"/><ellipse cx="24.6" cy="21.5" rx="2.5" ry="3.7"/></g>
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
    figs = (
        plush('violet', t(110), t(250), 440 * k, (1.8, 0.4))
        + plush('teal', t(474), t(250), 440 * k, (-1.8, 0.4))
        + f'<ellipse cx="{t(512)}" cy="{t(760)}" rx="{300 * k}" ry="{210 * k}" fill="#000" opacity=".5" filter="url(#blur)"/>'
        + plush('sun', t(247), t(420), 530 * k)
    )
    edge = '<rect x="101" y="101" width="822" height="822" rx="184" fill="none" stroke="#fff" stroke-opacity=".08" stroke-width="2"/>' if mac else ''
    shadow = ' filter="url(#drop)"' if mac else ''
    return f'''<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024" viewBox="0 0 1024 1024">
<defs>
  {FUR}
  <filter id="blur" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="{22 * k}"/></filter>
  <filter id="drop" x="-10%" y="-10%" width="120%" height="130%"><feDropShadow dx="0" dy="14" stdDeviation="18" flood-opacity=".35"/></filter>
  <linearGradient id="bg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#221f1c"/><stop offset="1" stop-color="#0f0d0c"/></linearGradient>
  <clipPath id="clip">{shape}</clipPath>
</defs>
<g{shadow}>{shape.replace('/>', ' fill="url(#bg)"/>')}</g>
<g clip-path="url(#clip)">{figs}</g>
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
