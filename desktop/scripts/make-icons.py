"""Zeichnet das Menüleisten-Symbol der Desktop-App (Template, schwarz mit Alpha) ohne Zusatzpakete:
die Plüsch-Figur als Kuppel, die Augen ausgestanzt. Das App-Icon selbst rendert render-app-icon.py.
app_icon() unten ist das alte Sechseck-Icon und wird nicht mehr geschrieben."""
import struct, zlib, os

HEX = [(11, 4.5), (29, 4.5), (37.5, 20), (29, 35.5), (11, 35.5), (2.5, 20)]
EYES = [(13.5, 14.5, 4, 9, 2), (22.5, 14.5, 4, 9, 2)]
SUB = 4  # Unterzeilen pro Pixel für weiche Kanten


def poly_span(pts, y):
    xs = []
    n = len(pts)
    for i in range(n):
        (x1, y1), (x2, y2) = pts[i], pts[(i + 1) % n]
        if y1 == y2:
            continue
        if min(y1, y2) <= y < max(y1, y2):
            xs.append(x1 + (y - y1) * (x2 - x1) / (y2 - y1))
    return [(min(xs), max(xs))] if len(xs) >= 2 else []


def rrect_span(x, y0, w, h, r, y):
    if not (y0 <= y < y0 + h):
        return []
    dy = 0.0
    if y < y0 + r:
        dy = y0 + r - y
    elif y > y0 + h - r:
        dy = y - (y0 + h - r)
    inset = r - (max(r * r - dy * dy, 0) ** 0.5) if dy else 0.0
    return [(x + inset, x + w - inset)]


def layer(size, span):
    """Deckung 0..1 je Pixel für eine Form, gegeben als Funktion y -> Liste von x-Intervallen."""
    cov = [[0.0] * size for _ in range(size)]
    for py in range(size):
        row = cov[py]
        for s in range(SUB):
            y = py + (s + 0.5) / SUB
            for xl, xr in span(y):
                a, b = max(xl, 0.0), min(xr, float(size))
                if b <= a:
                    continue
                i0, i1 = int(a), min(int(b), size - 1)
                for px in range(i0, i1 + 1):
                    ov = min(b, px + 1) - max(a, px)
                    if ov > 0:
                        row[px] += ov / SUB
    return cov


def scale(pts, k, ox, oy):
    return [(ox + x * k, oy + y * k) for x, y in pts]


def write_png(path, size, px):
    raw = b''.join(b'\x00' + bytes(v for p in row for v in p) for row in px)
    chunk = lambda t, d: struct.pack('>I', len(d)) + t + d + struct.pack('>I', zlib.crc32(t + d) & 0xffffffff)
    data = b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', struct.pack('>IIBBBBB', size, size, 8, 6, 0, 0, 0)) + chunk(b'IDAT', zlib.compress(raw, 9)) + chunk(b'IEND', b'')
    with open(path, 'wb') as f:
        f.write(data)


def over(dst, rgb, a):
    if a <= 0:
        return dst
    r, g, b, da = dst
    da /= 255
    oa = a + da * (1 - a)
    mix = lambda c, d: round((c * a + d * da * (1 - a)) / oa) if oa else 0
    return (mix(rgb[0], r), mix(rgb[1], g), mix(rgb[2], b), round(oa * 255))


def app_icon(size=1024):
    pad, rad = size * 0.1, size * 0.18  # macOS-Raster: Inhalt 824 von 1024
    k = size * 0.58 / 40
    ox = oy = (size - 40 * k) / 2
    bg = layer(size, lambda y: rrect_span(pad, pad, size - 2 * pad, size - 2 * pad, rad, y))
    hx = layer(size, lambda y: poly_span(scale(HEX, k, ox, oy), y))
    ey = layer(size, lambda y: sum((rrect_span(ox + x * k, oy + y0 * k, w * k, h * k, r * k, y) for x, y0, w, h, r in EYES), []))
    px = []
    for j in range(size):
        row = []
        for i in range(size):
            t = j / size
            base = (round(0x24 - 10 * t), round(0x21 - 9 * t), round(0x1e - 8 * t))  # leichter Verlauf wie die Karten der App
            p = over((0, 0, 0, 0), base, min(bg[j][i], 1))
            p = over(p, (0xec, 0x5b, 0x2c), min(hx[j][i], 1) * min(bg[j][i], 1))
            p = over(p, (0x17, 0x13, 0x0f), min(ey[j][i], 1))
            row.append(p)
        px.append(row)
    return px


def ellipse_span(cx, cy, rx, ry, y, y_max=None):
    if y_max is not None and y >= y_max:
        return []
    d = 1 - ((y - cy) / ry) ** 2
    if d <= 0:
        return []
    w = rx * d ** 0.5
    return [(cx - w, cx + w)]


def tray_icon(size):
    """Kuppel wie die Figur in der Kachel (oberer Teil der Fell-Ellipse), unten gerade abgeschnitten, Augen etwas größer als in der App."""
    k = size / 40
    dome = layer(size, lambda y: ellipse_span(20 * k, 31 * k, 19 * k, 26 * k, y, 37 * k))
    ey = layer(size, lambda y: ellipse_span(14.6 * k, 20.5 * k, 3.1 * k, 4.6 * k, y) + ellipse_span(25.4 * k, 20.5 * k, 3.1 * k, 4.6 * k, y))
    return [[(0, 0, 0, round(max(min(dome[j][i], 1) - min(ey[j][i], 1), 0) * 255)) for i in range(size)] for j in range(size)]


if __name__ == '__main__':
    out = os.path.join(os.path.dirname(__file__), '..', 'src-tauri', 'icons')
    os.makedirs(out, exist_ok=True)
    write_png(os.path.join(out, 'tray.png'), 22, tray_icon(22))
    write_png(os.path.join(out, 'tray@2x.png'), 44, tray_icon(44))
    print('Icons geschrieben nach', os.path.normpath(out))
