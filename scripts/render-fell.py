"""Rendert die Plüsch-Figuren als echtes 3D-Fell (Blender Cycles, Haar-Kurven).

Aufruf:  blender -b -P scripts/render-fell.py -- [--out scripts/fell-roh] [--size 384] [--samples 128] [--fur fluffy] [--ganz]
        danach: python scripts/faerbe-fell.py (färbt die Graustufen-Renders pro Agentenfarbe ein)

Ergebnis: scripts/fell-roh/grau-<fell>.png, transparent, 40×40-Rahmen der SVG-Figur
(Kopf-Ellipse cx 20, cy 30.5, rx 21, ry 19.5 → unten angeschnitten). Augen, Mund und Extras
bleiben SVG darüber, damit sich alles frei kombinieren lässt.
"""
import bpy, sys, math, os
import numpy as np

argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
def arg(name, default):
    return argv[argv.index(name) + 1] if name in argv else default

OUT = arg('--out', 'scripts/fell-roh')
SIZE = int(arg('--size', '384'))
SAMPLES = int(arg('--samples', '96'))
ONLY_FUR = arg('--fur', None)
GANZ = '--ganz' in argv  # ganze Kugel statt unten angeschnitten: Rahmen 52 breit, viewBox-x -6..46, y 4.5..56.5 (Mitte = Kopfmitte cy 30.5)


# Fellarten: Länge, Dichte (Strähnen auf der Vorderseite), Büschel, Hängen, Wellen, Dicke
FURS = {
    'fluffy': dict(length=0.30, count=130000, clumps=1800, clump=0.28, droop=0.25, wave=0.06, frizz=0.05, r_root=0.0075, r_tip=0.0012),
    'smooth': dict(length=0.13, count=140000, clumps=2600, clump=0.15, droop=0.12, wave=0.0, frizz=0.015, r_root=0.006, r_tip=0.0012),
    'shaggy': dict(length=0.55, count=110000, clumps=1300, clump=0.45, droop=0.45, wave=0.10, frizz=0.07, r_root=0.009, r_tip=0.0015),
}

# Welt: viewBox x 0..40 → X -2..2, viewBox y 0..40 → Z 2..-2. Kamera schaut entlang +Y.
CX, CZ, RX, RZ, RY = 0.0, 2 - 3.05, 2.1 * 0.93, 1.95 * 0.93, 1.75
# Haut etwas kleiner als die SVG-Ellipse, das Fell legt sich darüber und ergibt denselben Umriss.

def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    s = bpy.context.scene
    s.render.engine = 'CYCLES'
    prefs = bpy.context.preferences.addons['cycles'].preferences
    try:
        prefs.compute_device_type = 'METAL'
        prefs.get_devices()
        for d in prefs.devices: d.use = True
        s.cycles.device = 'GPU'
    except Exception as e:
        print('GPU nicht verfügbar, rendere auf CPU:', e)
    s.cycles.samples = SAMPLES
    s.cycles.use_denoising = True
    s.cycles.max_bounces = 8
    s.cycles.transparent_max_bounces = 16
    s.render.film_transparent = True
    s.render.resolution_x = s.render.resolution_y = SIZE
    s.render.resolution_percentage = 100
    s.render.image_settings.file_format = 'WEBP'
    s.render.image_settings.color_mode = 'RGBA'
    s.render.image_settings.quality = 88
    s.view_settings.view_transform = 'Standard'
    s.view_settings.look = 'None'
    try:
        s.cycles_curves.shape = 'THICK'
        s.cycles_curves.subdivisions = 2
    except Exception:
        pass
    w = bpy.data.worlds.new('w'); s.world = w
    w.use_nodes = True
    w.node_tree.nodes['Background'].inputs[0].default_value = (0.02, 0.018, 0.016, 1)
    w.node_tree.nodes['Background'].inputs[1].default_value = 1.0
    return s

def camera(s):
    cd = bpy.data.cameras.new('cam'); cd.type = 'ORTHO'; cd.ortho_scale = 5.2 if GANZ else 4.0
    cam = bpy.data.objects.new('cam', cd); s.collection.objects.link(cam)
    cam.location = (0, -10, CZ if GANZ else 0); cam.rotation_euler = (math.radians(90), 0, 0)
    s.camera = cam

def light(s, name, kind, loc, energy, size, color=(1, 1, 1)):
    ld = bpy.data.lights.new(name, kind); ld.energy = energy; ld.color = color
    if kind == 'AREA': ld.size = size
    o = bpy.data.objects.new(name, ld); s.collection.objects.link(o)
    o.location = loc
    d = -np.array(loc); d /= np.linalg.norm(d)
    o.rotation_euler = vec_to_euler(d)
    return o

def vec_to_euler(d):
    from mathutils import Vector
    return Vector(tuple(d)).to_track_quat('-Z', 'Y').to_euler()

def lights(s):
    light(s, 'key', 'AREA', (-3.2, -6.0, 5.0), 1500, 6.0, (1.0, 0.97, 0.92))   # oben links vorn, wie der Verlauf
    light(s, 'fill', 'AREA', (4.0, -7.0, -1.0), 450, 8.0, (0.92, 0.95, 1.0))
    light(s, 'rim', 'AREA', (1.5, 5.0, 4.5), 800, 4.0)                         # Gegenlicht: heller Flausch-Saum
    light(s, 'rim2', 'AREA', (-4.5, 4.0, 1.0), 450, 4.0)

def surface_points(n, rng, front_only=True):
    """Gleichmäßig verteilte Punkte auf dem Ellipsoid (über Kugel + Flächenkorrektur per Verwerfen)."""
    pts, nrm = [], []
    need = n
    while need > 0:
        v = rng.normal(size=(need * 3, 3)); v /= np.linalg.norm(v, axis=1)[:, None]
        p = v * np.array([RX, RY, RZ])
        g = v / np.array([RX, RY, RZ]); g /= np.linalg.norm(g, axis=1)[:, None]
        # Flächenelement relativ zur Kugel
        w = np.linalg.norm(v * np.array([RY * RZ, RX * RZ, RX * RY]), axis=1)
        keep = rng.random(len(v)) < w / w.max()
        if front_only:
            keep &= (g[:, 1] < 0.55)        # Rückseite sieht man nicht
            if not GANZ: keep &= (p[:, 2] + CZ > -2.6)   # unter dem Bildrand nichts
        pts.append(p[keep]); nrm.append(g[keep]); need -= int(keep.sum())
    p = np.concatenate(pts)[:n]; g = np.concatenate(nrm)[:n]
    p[:, 0] += CX; p[:, 2] += CZ
    return p, g

def make_fur(s, kind, mat, rng):
    f = FURS[kind]
    n, seg = f['count'], 7
    root, nrm = surface_points(n, rng)
    croot, cnrm = surface_points(f['clumps'], rng)
    # jeder Strähne das nächste Büschel zuordnen (grob über Gitter-freie Brute-Force in Blöcken)
    idx = np.empty(n, dtype=np.int64)
    for a in range(0, n, 8000):
        d = ((root[a:a + 8000, None, :] - croot[None, :, :]) ** 2).sum(-1)
        idx[a:a + 8000] = d.argmin(1)
    L = f['length'] * (0.65 + 0.7 * rng.random(n))
    down = np.array([0, 0, -1.0])
    # Richtung: Normale, etwas nach unten gekämmt, mit Zufall
    def dir_for(nr, m):
        d = nr + f['droop'] * down + rng.normal(scale=f['frizz'] * 4, size=(m, 3))
        return d / np.linalg.norm(d, axis=1)[:, None]
    dirs = dir_for(nrm, n)
    cdir = dir_for(cnrm, len(croot))
    ctip = croot + cdir * f['length'] * 1.05
    t = np.linspace(0, 1, seg)
    P = np.empty((n, seg, 3))
    phase = rng.random(n) * 6.28
    side = np.cross(dirs, np.array([0, 1.0, 0])); side /= (np.linalg.norm(side, axis=1)[:, None] + 1e-6)
    for i, ti in enumerate(t):
        base = root + dirs * (L * ti)[:, None]
        # Schwerkraft biegt Spitzen nach unten
        base += down * (f['droop'] * 0.6 * (L * ti) ** 2 / max(f['length'], 1e-3))[:, None]
        # Büschel: Spitzen zur Büschelspitze ziehen
        tip_target = ctip[idx] + (root - croot[idx]) * 0.25
        base = base + (tip_target - (root + dirs * L[:, None])) * (f['clump'] * ti ** 1.6)
        base += side * (f['wave'] * L * np.sin(phase + ti * 7) * ti)[:, None]
        base += rng.normal(scale=f['frizz'] * 0.08, size=(n, 3)) * ti
        P[:, i] = base
    cd = bpy.data.hair_curves.new('fur-' + kind)
    cd.add_curves([seg] * n)
    cd.position_data.foreach_set('vector', P.reshape(-1).astype(np.float32))
    rad = f['r_root'] + (f['r_tip'] - f['r_root']) * t
    ra = cd.attributes.get('radius') or cd.attributes.new('radius', 'FLOAT', 'POINT')
    ra.data.foreach_set('value', np.tile(rad, n).astype(np.float32))
    rnd = cd.attributes.new('rnd', 'FLOAT', 'CURVE')
    rnd.data.foreach_set('value', rng.random(n).astype(np.float32))
    cd.materials.append(mat)
    o = bpy.data.objects.new('fur-' + kind, cd); s.collection.objects.link(o)
    return o

def skin(s, mat):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=96, ring_count=48, location=(CX, 0, CZ))
    o = bpy.context.active_object
    o.scale = (RX * 0.985, RY * 0.985, RZ * 0.985)
    bpy.ops.object.shade_smooth()
    o.data.materials.append(mat)
    return o

def materials():
    hair = bpy.data.materials.new('hair'); hair.use_nodes = True
    nt = hair.node_tree; N = nt.nodes; Lk = nt.links
    for x in list(N): N.remove(x)
    out = N.new('ShaderNodeOutputMaterial')
    bsdf = N.new('ShaderNodeBsdfHairPrincipled')
    bsdf.parametrization = 'COLOR'
    for k, v in (('Roughness', 0.32), ('Radial Roughness', 0.75), ('Coat', 0.12), ('IOR', 1.45)):
        if k in bsdf.inputs: bsdf.inputs[k].default_value = v
    info = N.new('ShaderNodeHairInfo')
    at = N.new('ShaderNodeAttribute'); at.attribute_name = 'rnd'; at.attribute_type = 'GEOMETRY'
    # Grundfarbe pro Strähne zwischen lo und hi streuen, Wurzel dunkler, Spitze heller
    ramp = N.new('ShaderNodeValToRGB')
    mixp = N.new('ShaderNodeMath'); mixp.operation = 'MULTIPLY_ADD'
    mixp.inputs[1].default_value = 0.35
    Lk.new(at.outputs['Fac'], mixp.inputs[0])
    Lk.new(info.outputs['Intercept'], mixp.inputs[2])
    sc = N.new('ShaderNodeMath'); sc.operation = 'MULTIPLY'; sc.inputs[1].default_value = 0.8
    Lk.new(mixp.outputs[0], sc.inputs[0])
    Lk.new(sc.outputs[0], ramp.inputs['Fac'])
    Lk.new(ramp.outputs['Color'], bsdf.inputs['Color'])
    Lk.new(bsdf.outputs[0], out.inputs[0])

    sk = bpy.data.materials.new('skin'); sk.use_nodes = True
    p = sk.node_tree.nodes['Principled BSDF']
    p.inputs['Roughness'].default_value = 0.9
    return hair, ramp, sk, p

def set_grey(ramp, skinp):
    """Neutral grau rendern; eingefärbt wird danach per Verlauf (scripts/faerbe-fell.py), damit die Palette exakt trifft."""
    e = ramp.color_ramp.elements
    e[0].position = 0.0; e[0].color = (0.22, 0.22, 0.22, 1)
    e[1].position = 1.0; e[1].color = (0.80, 0.80, 0.80, 1)
    skinp.inputs['Base Color'].default_value = (0.12, 0.12, 0.12, 1)

def main():
    os.makedirs(OUT, exist_ok=True)
    furs = [ONLY_FUR] if ONLY_FUR else list(FURS)
    for kind in furs:
        s = reset(); camera(s); lights(s)
        s.render.image_settings.file_format = 'PNG'
        s.render.image_settings.color_depth = '16'
        hair, ramp, sk, skp = materials()
        skin(s, sk)
        make_fur(s, kind, hair, np.random.default_rng(7))
        set_grey(ramp, skp)
        s.render.filepath = os.path.abspath(os.path.join(OUT, f'grau-{kind}{"-ganz" if GANZ else ""}.png'))
        bpy.ops.render.render(write_still=True)
        print('fertig', kind)

main()
