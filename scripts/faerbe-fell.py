"""Färbt die Graustufen-Fell-Renders (scripts/render-fell.py) pro Agentenfarbe ein.

Aufruf:  python scripts/faerbe-fell.py [--roh scripts/fell-roh] [--out web/public/fell] [--size 256] [--vorschau /tmp/fell.png]
        fürs App-Icon:  python scripts/faerbe-fell.py --roh scripts/fell-roh/icon --icon desktop/scripts/icon-fell.webp
Braucht numpy und Pillow. Helligkeit wird per Verlauf lo → p → hi abgebildet, so trifft jede Figur
genau die Farbe aus web/src/pluesch.css (die Liste hier muss dazu passen).
"""
import sys, os
import numpy as np
from PIL import Image

argv = sys.argv[1:]
def arg(name, default):
    return argv[argv.index(name) + 1] if name in argv else default

ROH = arg('--roh', 'scripts/fell-roh')
OUT = arg('--out', 'web/public/fell')
SIZE = int(arg('--size', '256'))
PREVIEW = arg('--vorschau', None)
ICON = arg('--icon', None)  # z. B. --icon desktop/scripts/icon-fell.webp: nur Gelb/flauschig in voller Größe (fürs App-Icon)

# --p, --p-hi, --p-lo aus pluesch.css
COLORS = {
    'sun':    ('#e8b23c', '#ffe39a', '#94660e'),
    'amber':  ('#e9a23a', '#ffd38f', '#8f5a0c'),
    'ember':  ('#e2733f', '#ffc09c', '#8c3613'),
    'clay':   ('#c9805c', '#f3c6ad', '#74402a'),
    'rose':   ('#e2587a', '#ffb3c4', '#8e2440'),
    'violet': ('#8a7be0', '#d2cbff', '#433a93'),
    'sky':    ('#4d97d6', '#b5dcfa', '#1d4e7e'),
    'teal':   ('#2fa7a3', '#9fe6e2', '#11605d'),
    'mint':   ('#41ae84', '#a9ebcd', '#17604a'),
    'lime':   ('#93b83d', '#d9f09a', '#4c6a12'),
    'slate':  ('#8d96a3', '#d9dee5', '#4a525e'),
}
FURS = ['fluffy', 'smooth', 'shaggy']
TILE = (13, 12, 11)

def rgb(h): return np.array([int(h[i:i + 2], 16) for i in (1, 3, 5)], dtype=np.float64) / 255

def gradient(name):
    p, hi, lo = (rgb(h) for h in COLORS[name])
    stops = [(0.0, lo * 0.55), (0.18, lo), (0.48, p), (0.80, hi), (1.0, hi * 0.7 + 0.3)]
    xs = np.array([s[0] for s in stops]); cs = np.stack([s[1] for s in stops])
    return xs, cs

def colorize(L, name):
    xs, cs = gradient(name)
    return np.stack([np.interp(L, xs, cs[:, c]) for c in range(3)], -1)

def load(kind):
    im = np.asarray(Image.open(os.path.join(ROH, f'grau-{kind}.png')).convert('RGBA'), dtype=np.float64) / 255
    a = im[..., 3]
    # vorgemultipliziert? Blender speichert gerade (straight) Alpha.
    L = im[..., :3].mean(-1)
    m = a > 0.5
    lo, hi = np.percentile(L[m], 1.5), np.percentile(L[m], 99.3)
    L = np.clip((L - lo) / (hi - lo), 0, 1)
    # Mittlere Helligkeit bei allen Fellarten gleich, sonst wirkt langes Fell ausgewaschen
    L = L ** (np.log(0.48) / np.log(max(np.median(L[m]), 1e-3)))
    return L, a

def main():
    if ICON:
        L, a = load('fluffy')
        Image.fromarray(np.uint8(np.dstack([colorize(L, 'sun'), a]) * 255 + 0.5)).save(ICON, quality=92, method=6)
        print('geschrieben:', ICON); return
    os.makedirs(OUT, exist_ok=True)
    sheet = []
    for kind in FURS:
        if not os.path.exists(os.path.join(ROH, f'grau-{kind}.png')):
            print('fehlt:', kind); continue
        L, a = load(kind)
        row = []
        for name in COLORS:
            c = colorize(L, name)
            img = Image.fromarray(np.uint8(np.dstack([c, a]) * 255 + 0.5))
            img.resize((SIZE, SIZE), Image.LANCZOS).save(os.path.join(OUT, f'{name}-{kind}.webp'), 'WEBP', quality=86, method=6)
            if PREVIEW:
                bg = Image.new('RGBA', img.size, TILE + (255,))
                row.append(Image.alpha_composite(bg, img).convert('RGB').resize((128, 128), Image.LANCZOS))
        if row: sheet.append(row)
    if PREVIEW and sheet:
        W = Image.new('RGB', (128 * len(sheet[0]) + 8 * (len(sheet[0]) + 1), 128 * len(sheet) + 8 * (len(sheet) + 1)), (24, 22, 20))
        for r, row in enumerate(sheet):
            for c, im in enumerate(row): W.paste(im, (8 + c * 136, 8 + r * 136))
        W.save(PREVIEW)
    print('fertig')

main()
