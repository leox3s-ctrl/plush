"""Rendert einen Fellrahmen (Fellwurst um ein abgerundetes Rechteck) passend zu einer Karte, z. B. der Preiskarte.

Aufruf:  blender -b -P scripts/render-fell-rahmen.py -- --w 760 --h 300 [--name breit] [--out scripts/fell-roh] [--samples 96]
        --w/--h/--r = Kartengröße und Eckradius in CSS-px. 1 Welteinheit = 100 CSS-px, gerendert in doppelter Auflösung.
        Das Bild ist um PAD px pro Seite größer als die Karte (im CSS: inset -PAD px, background-size 100% 100%).
        Danach einfärben wie bei render-fell.py (load('fluffy-rahmen-<name>') in faerbe-fell.py).

Nutzt Licht, Material und Haar-Erzeugung aus render-fell.py; nur Form, Fell-Länge und Kamera sind anders.
"""
import bpy, sys, os, math
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
src = open(os.path.join(HERE, 'render-fell.py')).read().replace('\nmain()\n', '\n')
exec(compile(src, 'render-fell.py', 'exec'))  # holt reset, lights, materials, make_fur, set_grey, FURS, arg …

OUT = arg('--out', 'scripts/fell-roh')
NAME = arg('--name', 'breit')
W, H, RAD = float(arg('--w', '760')) / 100, float(arg('--h', '300')) / 100, float(arg('--r', '16')) / 100
OUT_OF = 0.12                       # Wurst-Mitte liegt 12 px außerhalb der Kartenkante, das Fell streift nur den Rand
PAD = 0.45                          # Rand ums Rechteck im Bild (Welt), = 45 CSS-px
R = 0.06                            # Wurst-Radius
AX, AZ = W / 2 + OUT_OF, H / 2 + OUT_OF
C = RAD + OUT_OF                    # Eckradius der Wurst-Mittellinie
SX, SZ = 2 * (AX - C), 2 * (AZ - C) # Länge der geraden Stücke
PER = 2 * SX + 2 * SZ + 2 * math.pi * C

def path(s):
    """Punkt und Außennormale (in X/Z) auf dem abgerundeten Rechteck, s in [0, PER)."""
    s = np.asarray(s, dtype=np.float64) % PER
    p = np.zeros((len(s), 2)); n = np.zeros((len(s), 2))
    # Stücke gegen den Uhrzeigersinn: rechts, Ecke oben rechts, oben, Ecke oben links, links, …
    segs = []
    for k in range(4):
        ang = k * math.pi / 2
        half_len = (SZ if k % 2 == 0 else SX) / 2
        dist = AX if k % 2 == 0 else AZ
        segs.append(('line', ang, half_len, dist))
        segs.append(('arc', ang, None, None))
    start = 0.0
    for kind, ang, half_len, dist in segs:
        L = 2 * half_len if kind == 'line' else math.pi * C / 2
        m = (s >= start) & (s < start + L); u = s[m] - start
        if kind == 'line':
            nn = np.array([math.cos(ang), math.sin(ang)]); d = np.array([-math.sin(ang), math.cos(ang)])
            p[m] = nn * dist + d * (u - half_len)[:, None]; n[m] = nn
        else:
            cx = (AX - C) * (1 if math.cos(ang + math.pi / 4) > 0 else -1)
            cz = (AZ - C) * (1 if math.sin(ang + math.pi / 4) > 0 else -1)
            phi = ang + u / C
            nn = np.stack([np.cos(phi), np.sin(phi)], -1)
            p[m] = np.array([cx, cz]) + nn * C; n[m] = nn
        start += L
    return p, n

def surface_points(n, rng, front_only=True):
    s = rng.random(n * 2) * PER
    th = rng.random(n * 2) * 2 * math.pi
    p2, n2 = path(s)
    g = np.stack([np.cos(th) * n2[:, 0], np.sin(th), np.cos(th) * n2[:, 1]], -1)  # Y = zur Kamera hin negativ
    keep = g[:, 1] < 0.55
    g = g[keep][:n]; p2 = p2[keep][:n]
    p = np.stack([p2[:, 0], np.zeros(len(p2)), p2[:, 1]], -1) + g * R
    return p, g

def skin_tube(s, mat):
    m, k = 900, 20
    ss = np.linspace(0, PER, m, endpoint=False); th = np.linspace(0, 2 * math.pi, k, endpoint=False)
    p2, n2 = path(ss)
    verts = []
    for i in range(m):
        for j in range(k):
            g = (math.cos(th[j]) * n2[i, 0], math.sin(th[j]), math.cos(th[j]) * n2[i, 1])
            verts.append((p2[i, 0] + g[0] * R * 0.985, g[1] * R * 0.985, p2[i, 1] + g[2] * R * 0.985))
    faces = [(i * k + j, i * k + (j + 1) % k, ((i + 1) % m) * k + (j + 1) % k, ((i + 1) % m) * k + j) for i in range(m) for j in range(k)]
    me = bpy.data.meshes.new('tube'); me.from_pydata(verts, [], faces); me.update()
    for poly in me.polygons: poly.use_smooth = True
    o = bpy.data.objects.new('tube', me); s.collection.objects.link(o)
    me.materials.append(mat)
    return o

def main_rahmen():
    os.makedirs(OUT, exist_ok=True)
    kind = arg('--fur', 'fluffy')
    s = reset()
    VW, VH = W + 2 * PAD, H + 2 * PAD
    s.render.resolution_x, s.render.resolution_y = round(VW * 200), round(VH * 200)
    cd = bpy.data.cameras.new('cam'); cd.type = 'ORTHO'; cd.ortho_scale = max(VW, VH)
    cam = bpy.data.objects.new('cam', cd); s.collection.objects.link(cam)
    cam.location = (0, -10, 0); cam.rotation_euler = (math.radians(90), 0, 0); s.camera = cam
    lights(s)
    s.render.image_settings.file_format = 'PNG'; s.render.image_settings.color_depth = '16'
    hair, ramp, sk, skp = materials()
    skin_tube(s, sk)
    f = dict(FURS[kind]); f['length'] *= 0.38
    area = PER * 2 * math.pi * R
    f['count'] = int(260000 * area / 6.0); f['clumps'] = 3000  # mehr Büschel sprengt den Speicher der Zuordnung
    FURS[kind] = f
    make_fur(s, kind, hair, np.random.default_rng(11))
    set_grey(ramp, skp)
    s.render.filepath = os.path.abspath(os.path.join(OUT, f'grau-{kind}-rahmen-{NAME}.png'))
    bpy.ops.render.render(write_still=True)
    print('fertig rahmen', kind)

main_rahmen()
