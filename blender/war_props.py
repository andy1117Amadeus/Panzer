"""Panzerfront war props — built procedurally in Blender 5.2, exported as one GLB (one node per prop).

Run:  blender -b --factory-startup --python-exit-code 1 --python war_props.py -- --out ../assets/props.glb [--preview sheet.png]
Conventions: metres, origin at footprint centre on the ground, front = -Y (three.js +Z after export_yup).
Materials are named by surface ('plaster', 'brick', 'concrete', 'wood', 'roof', 'rubble', 'metal', 'rust', 'burnt',
'paint', 'sandbag', 'glass', 'bark', 'splinter'); the game replaces them by name with its own triplanar shaders.
"""
import bpy, bmesh, sys, os, math, random
from mathutils import Vector, Matrix, Euler, noise

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.expanduser(r"~\.claude\skills\blender-to-web-assets"))
from web_export import export_glb

args = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
def arg(name, default=None):
    return args[args.index(name) + 1] if name in args else default

OUT = os.path.abspath(os.path.join(HERE, arg("--out", "../assets/props.glb")))
PREVIEW = arg("--preview")
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene

PALETTE = {
    'plaster': (0.62, 0.57, 0.48), 'brick': (0.45, 0.22, 0.15), 'concrete': (0.5, 0.49, 0.46), 'wood': (0.33, 0.24, 0.16),
    'roof': (0.42, 0.18, 0.12), 'rubble': (0.5, 0.44, 0.38), 'metal': (0.22, 0.22, 0.21), 'rust': (0.34, 0.18, 0.1),
    'burnt': (0.05, 0.045, 0.04), 'paint': (0.36, 0.38, 0.33), 'sandbag': (0.56, 0.5, 0.36), 'glass': (0.05, 0.07, 0.08),
    'bark': (0.2, 0.15, 0.11), 'splinter': (0.55, 0.45, 0.32),
}
MATS = {}
def mat(name):
    if name not in MATS:
        m = bpy.data.materials.new(name)
        c = PALETTE[name]
        m.diffuse_color = (*c, 1)
        m.node_tree.nodes["Principled BSDF"].inputs["Base Color"].default_value = (*c, 1)
        MATS[name] = m
    return MATS[name]

def link(ob):
    scene.collection.objects.link(ob)
    return ob

def mesh_obj(name, bm, material):
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me); bm.free()
    me.materials.append(mat(material))
    return link(bpy.data.objects.new(name, me))

def box(name, size, loc=(0, 0, 0), rot=(0, 0, 0), material='plaster'):
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    bmesh.ops.scale(bm, vec=Vector(size), verts=bm.verts)
    bmesh.ops.rotate(bm, cent=Vector((0, 0, 0)), matrix=Euler(rot).to_matrix(), verts=bm.verts)
    bmesh.ops.translate(bm, vec=Vector(loc), verts=bm.verts)
    return mesh_obj(name, bm, material)

def cyl(name, r1, r2, h, loc=(0, 0, 0), rot=(0, 0, 0), seg=12, material='metal'):
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, segments=seg, radius1=r1, radius2=r2, depth=h)
    bmesh.ops.rotate(bm, cent=Vector((0, 0, 0)), matrix=Euler(rot).to_matrix(), verts=bm.verts)
    bmesh.ops.translate(bm, vec=Vector(loc), verts=bm.verts)
    return mesh_obj(name, bm, material)

def blob(name, r, loc, squash=(1, 1, 1), seed=0, sub=2, amp=0.35, material='brick'):
    """Displaced icosphere: blast cutters and rubble."""
    bm = bmesh.new()
    bmesh.ops.create_icosphere(bm, subdivisions=sub, radius=r)
    off = Vector((seed * 3.1, seed * 1.7, seed * 2.3))
    for v in bm.verts:
        n = noise.noise(v.co * (1.6 / r) + off)
        v.co *= 1 + amp * n
        v.co = Vector((v.co.x * squash[0], v.co.y * squash[1], v.co.z * squash[2]))
    bmesh.ops.translate(bm, vec=Vector(loc), verts=bm.verts)
    return mesh_obj(name, bm, material)

def join(objs, name):
    objs = [o for o in objs if o]
    with bpy.context.temp_override(active_object=objs[0], selected_editable_objects=objs, selected_objects=objs):
        bpy.ops.object.join()
    o = objs[0]; o.name = name; o.data.name = name
    return o

def boolean(target, cutters, op='DIFFERENCE'):
    """Exact boolean; faces created by a cutter take the cutter's material (exposed brick in blast holes)."""
    if not isinstance(cutters, list):
        cutters = [cutters]
    cut = join(cutters, target.name + "_cut") if len(cutters) > 1 else cutters[0]
    mod = target.modifiers.new("b", "BOOLEAN")
    mod.operation = op; mod.solver = 'EXACT'; mod.object = cut
    mod.material_mode = 'TRANSFER'
    # joined cutters overlap each other and targets carry overlapping parts (gables, cornices):
    # the exact solver must be told operands self-intersect, or it deletes whole walls
    mod.use_self = True
    mod.use_hole_tolerant = True
    dg = bpy.context.evaluated_depsgraph_get()
    me = bpy.data.meshes.new_from_object(target.evaluated_get(dg))
    target.modifiers.clear()
    old = target.data
    target.data = me
    bpy.data.meshes.remove(old)
    bpy.data.objects.remove(cut, do_unlink=True)
    return target

def shade(o, smooth=False):
    for p in o.data.polygons:
        p.use_smooth = smooth

def place_at_origin(o):
    """Move mesh so footprint centre is at (0,0) and min z = 0."""
    vs = [v.co for v in o.data.vertices]
    mn = Vector((min(v.x for v in vs), min(v.y for v in vs), min(v.z for v in vs)))
    mx = Vector((max(v.x for v in vs), max(v.y for v in vs), max(v.z for v in vs)))
    o.data.transform(Matrix.Translation(Vector((-(mn.x + mx.x) / 2, -(mn.y + mx.y) / 2, -mn.z))))
    return mx - mn

PROPS = []
def prop(o):
    shade(o)
    dims = place_at_origin(o)
    o.location = (0, 0, 0)
    PROPS.append(o)
    print(f"V| prop {o.name:16s} {len(o.data.polygons):6d} faces  {dims.x:.1f} x {dims.y:.1f} x {dims.z:.1f} m", flush=True)
    return o

# ------------------------------------------------------------------ building shells
def shell(name, w, d, h, t=0.38, material='plaster'):
    outer = box(name, (w, d, h), (0, 0, h / 2), material=material)
    inner = box(name + "_in", (w - 2 * t, d - 2 * t, h + 2), (0, 0, h / 2 + 0.3), material='plaster')
    return boolean(outer, inner)

def window_cutters(name, w, d, floors, fh, cols_w, cols_d, ww=1.2, wh=1.7, sill=0.9, door=True):
    cs = []
    for f in range(floors):
        z = f * fh + sill + wh / 2
        for i in range(cols_w):
            x = -w / 2 + (i + 0.5) * w / cols_w
            if door and f == 0 and i == cols_w // 2:
                cs.append(box(f"{name}_door", (1.3, 2, 2.4), (x, -d / 2, 1.2), material='plaster')); continue
            for y in (-d / 2, d / 2):
                cs.append(box(f"{name}_w{f}{i}", (ww, 2, wh), (x, y, z), material='plaster'))
        for j in range(cols_d):
            y = -d / 2 + (j + 0.5) * d / cols_d
            for x in (-w / 2, w / 2):
                cs.append(box(f"{name}_s{f}{j}", (2, ww, wh), (x, y, z), material='plaster'))
    return cs

def floors_slabs(name, w, d, floors, fh, t=0.38, material='concrete'):
    return [box(f"{name}_fl{f}", (w - 2 * t - 0.04, d - 2 * t - 0.04, 0.25), (0, 0, f * fh), material=material) for f in range(1, floors)]

def blast(name, rng, w, d, h, n, rmin, rmax, zmin=0.5):
    cs = []
    for k in range(n):
        side = rng.choice((0, 1, 2, 3))
        if side < 2:
            x, y = rng.uniform(-w / 2, w / 2), (-d / 2 if side == 0 else d / 2)
        else:
            x, y = (-w / 2 if side == 2 else w / 2), rng.uniform(-d / 2, d / 2)
        r = rng.uniform(rmin, rmax)
        cs.append(blob(f"{name}_hole{k}", r, (x, y, rng.uniform(zmin, h - 0.5)), seed=rng.random() * 10, amp=0.45, material='brick'))
    return cs

def broken_top(name, rng, w, d, h, depth):
    """Big irregular cutters that bite the top of the walls away."""
    cs = []
    for k in range(rng.randint(3, 5)):
        x, y = rng.uniform(-w / 2, w / 2), rng.choice((-d / 2, d / 2, rng.uniform(-d / 2, d / 2)))
        r = rng.uniform(depth * 0.6, depth * 1.2)
        cs.append(blob(f"{name}_top{k}", r, (x, y, h + r * 0.35), squash=(1.4, 1.4, 1), seed=rng.random() * 10, amp=0.4, material='brick'))
    return cs

def rubble_pile(name, rng, w, d, hgt, n_bits=26, base='rubble'):
    parts = [blob(name, 1.0, (0, 0, 0), squash=(w / 2, d / 2, hgt), seed=rng.random() * 10, amp=0.3, sub=3, material=base)]
    mats = ('brick', 'plaster', 'concrete', 'wood', 'brick')
    for i in range(n_bits):
        a, r = rng.uniform(0, math.tau), rng.uniform(0, 0.9)
        x, y = math.cos(a) * r * w / 2, math.sin(a) * r * d / 2
        z = hgt * (1 - r * r) * 0.8
        m = rng.choice(mats)
        if m == 'wood':
            parts.append(box(f"{name}_b{i}", (rng.uniform(1.5, 3.5), 0.18, 0.18), (x, y, z + 0.1), (rng.uniform(-0.6, 0.6), rng.uniform(-0.3, 0.3), rng.uniform(0, 3)), material='wood'))
        else:
            parts.append(box(f"{name}_b{i}", (rng.uniform(0.3, 1.4), rng.uniform(0.3, 1.0), rng.uniform(0.15, 0.4)), (x, y, z + 0.1), (rng.uniform(-0.5, 0.5), rng.uniform(-0.5, 0.5), rng.uniform(0, 3)), material=m))
    return join(parts, name)

def gable_roof_remains(name, rng, w, d, h, ridge):
    parts = []
    # charred rafters along the long side, some missing, some fallen
    n = int(w / 0.9)
    for i in range(n):
        if rng.random() < 0.45:
            continue
        x = -w / 2 + 0.3 + i * (w - 0.6) / max(1, n - 1)
        L = math.hypot(d / 2, ridge) + 0.3
        a = math.atan2(ridge, d / 2)
        for s in (-1, 1):
            if rng.random() < 0.3:
                continue
            parts.append(box(f"{name}_r{i}{s}", (0.16, L * rng.uniform(0.5, 1), 0.2), (x, s * d / 4, h + ridge / 2), (s * -a + rng.uniform(-0.08, 0.08), 0, 0), material='burnt'))
    # one surviving patch of tiles
    L = math.hypot(d / 2, ridge) + 0.4
    a = math.atan2(ridge, d / 2)
    patch = box(f"{name}_tiles", (w * rng.uniform(0.35, 0.55), L, 0.12), (rng.uniform(-w / 4, w / 4), d / 4 + 0.1, h + ridge / 2 + 0.05), (-a, 0, 0), material='roof')
    boolean(patch, blob(f"{name}_tcut", 1.4, (patch.location.x, d / 4, h + ridge * 0.8), seed=rng.random() * 9, material='roof'))
    parts.append(patch)
    parts.append(box(f"{name}_ridge", (w * 0.7, 0.2, 0.22), (rng.uniform(-1, 1), 0, h + ridge - 0.1), material='burnt'))
    return parts

def ruin_house(name, seed, w=10, d=8, floors=2):
    rng = random.Random(seed)
    fh = 3.0
    h = floors * fh + 0.4
    gable = 3.0
    s = shell(name, w, d, h)
    # gable walls on the short sides (triangular, built as prisms)
    for x in (-w / 2 + 0.19, w / 2 - 0.19):
        bm = bmesh.new()
        vs = [bm.verts.new(v) for v in ((x - 0.19, -d / 2, h), (x - 0.19, d / 2, h), (x - 0.19, 0, h + gable), (x + 0.19, -d / 2, h), (x + 0.19, d / 2, h), (x + 0.19, 0, h + gable))]
        bm.faces.new((vs[0], vs[1], vs[2])); bm.faces.new((vs[5], vs[4], vs[3]))
        bm.faces.new((vs[0], vs[3], vs[4], vs[1])); bm.faces.new((vs[1], vs[4], vs[5], vs[2])); bm.faces.new((vs[2], vs[5], vs[3], vs[0]))
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        g = mesh_obj(f"{name}_gab", bm, 'plaster')
        s = join([s, g], name)
    boolean(s, window_cutters(name, w, d, floors, fh, max(2, int(w / 3)), max(1, int(d / 3.5))))
    for f in floors_slabs(name, w, d, floors, fh, material='wood'):
        s = join([s, f], name)
    boolean(s, blast(name, rng, w, d, h, rng.randint(2, 4), 1.0, 2.1) + broken_top(name, rng, w, d, h + gable, 2.6))
    parts = [s] + gable_roof_remains(name, rng, w, d, h, gable)
    pile = rubble_pile(f"{name}_pile", rng, w * 0.6, d * 0.55, 1.4)
    pile.location = (rng.uniform(-w / 4, w / 4), -d / 2 - 0.6, 0)
    pile.data.transform(pile.matrix_world); pile.matrix_world = Matrix()
    parts.append(pile)
    return prop(join(parts, name))

def apartment(name, seed, w=18, d=12, floors=4, ruined=True, material='plaster'):
    rng = random.Random(seed)
    fh = 3.4
    h = floors * fh + 0.6
    s = shell(name, w, d, h, t=0.5, material=material)
    boolean(s, window_cutters(name, w, d, floors, fh, int(w / 3), int(d / 3.4), ww=1.3, wh=2.0, sill=0.95))
    # cornice + string course
    parts = [s, box(f"{name}_cor", (w + 0.5, d + 0.5, 0.45), (0, 0, h), material='concrete'), box(f"{name}_base", (w + 0.15, d + 0.15, 0.9), (0, 0, 0.45), material='concrete')]
    if not ruined:
        parts.append(box(f"{name}_roof", (w - 0.6, d - 0.6, 0.3), (0, 0, h - 0.1), material='concrete'))
        for k in range(rng.randint(2, 3)):
            parts.append(box(f"{name}_ch{k}", (0.8, 0.8, 1.6), (rng.uniform(-w / 3, w / 3), rng.uniform(-d / 4, d / 4), h + 0.8), material='brick'))
        # dark window panes so intact blocks read as glazed
        for f in range(floors):
            parts.append(box(f"{name}_glz{f}", (w - 1.2, d - 1.2, 2.0), (0, 0, f * fh + 0.95 + 1.0), material='glass'))
        o = join(parts, name)
        return prop(o)
    for f in floors_slabs(name, w, d, floors, fh):
        parts.append(f)
    s = join(parts, name)
    # collapsed corner + blast holes + bitten top
    cx, cy = rng.choice((-1, 1)) * w / 2, rng.choice((-1, 1)) * d / 2
    cut = [blob(f"{name}_corner", rng.uniform(5.5, 7.5), (cx, cy, h * rng.uniform(0.55, 0.85)), squash=(1, 1, 1.4), seed=rng.random() * 9, amp=0.35, material='brick')]
    cut += blast(name, rng, w, d, h, rng.randint(3, 6), 1.2, 2.4, zmin=1.5) + broken_top(name, rng, w, d, h, 3.5)
    boolean(s, cut)
    pile = rubble_pile(f"{name}_pile", rng, 9, 7, 2.6, n_bits=40)
    pile.location = (cx * 0.85, cy * 0.85, 0)
    pile.data.transform(pile.matrix_world); pile.matrix_world = Matrix()
    return prop(join([s, pile], name))

def factory_hall(name, seed, w=32, d=18, h=9):
    rng = random.Random(seed)
    s = shell(name, w, d, h, t=0.5, material='brick')
    cs = []
    for i in range(7):
        x = -w / 2 + (i + 0.5) * w / 7
        for y in (-d / 2, d / 2):
            cs.append(box(f"{name}_w{i}", (2.6, 2, 4.2), (x, y, 4.2), material='brick'))
    cs.append(box(f"{name}_gate", (7, 3, 6), (0, -d / 2, 3), material='brick'))
    boolean(s, cs)
    parts = [s]
    # sawtooth roof trusses: some bays intact (glazed north light), some collapsed
    bays = 4
    for i in range(bays):
        y0 = -d / 2 + i * d / bays
        if rng.random() < 0.4:
            continue
        a = math.radians(30)
        L = (d / bays) / math.cos(a)
        parts.append(box(f"{name}_saw{i}", (w - 0.6, L, 0.18), (0, y0 + d / bays / 2, h + (d / bays / 2) * math.tan(a)), (a, 0, 0), material='roof'))
        parts.append(box(f"{name}_gl{i}", (w - 0.6, 0.1, (d / bays) * math.tan(a)), (0, y0 + d / bays - 0.05, h + (d / bays / 2) * math.tan(a)), material='glass'))
    for i in range(9):
        x = -w / 2 + (i + 0.5) * w / 9
        parts.append(box(f"{name}_tr{i}", (0.3, d - 1, 0.4), (x, 0, h + 0.2), material='metal'))
    o = join(parts, name)
    boolean(o, blast(name, rng, w, d, h, 4, 1.6, 3.0, zmin=1.5) + broken_top(name, rng, w, d, h + 2.5, 3.0))
    pile = rubble_pile(f"{name}_pile", rng, 10, 6, 2.0, n_bits=30)
    pile.location = (rng.uniform(-w / 3, w / 3), d / 2 + 1.5, 0); pile.data.transform(pile.matrix_world); pile.matrix_world = Matrix()
    return prop(join([o, pile], name))

def chimney(name, seed):
    rng = random.Random(seed)
    c = cyl(name, 1.9, 1.1, 34, (0, 0, 17), seg=20, material='brick')
    base = box(f"{name}_base", (5, 5, 3), (0, 0, 1.5), material='brick')
    o = join([c, base], name)
    boolean(o, [blob(f"{name}_bite", 2.2, (1.2, 0, 33), seed=3, amp=0.4, material='brick'), blob(f"{name}_hole", 0.9, (0, -1.6, 22), seed=5, material='brick')])
    for k, z in enumerate((10, 20, 28)):
        o = join([o, cyl(f"{name}_band{k}", 1.9 - z * 0.024 + 0.08, 1.9 - z * 0.024 + 0.08, 0.3, (0, 0, z), seg=20, material='metal')], name)
    return prop(o)

# ------------------------------------------------------------------ battlefield props
def hedgehog(name):
    parts = []
    for i, rot in enumerate([(0, math.radians(55), 0), (math.radians(55), 0, math.radians(90)), (0, math.radians(-55), math.radians(90))]):
        # I-beam: web + two flanges
        L = 2.1
        bm_parts = [box(f"{name}_web{i}", (L, 0.03, 0.18), (0, 0, 0), material='rust'),
                    box(f"{name}_f1{i}", (L, 0.14, 0.03), (0, 0, 0.09), material='rust'),
                    box(f"{name}_f2{i}", (L, 0.14, 0.03), (0, 0, -0.09), material='rust')]
        beam = join(bm_parts, f"{name}_beam{i}")
        beam.data.transform(Euler(rot).to_matrix().to_4x4())
        parts.append(beam)
    o = join(parts, name)
    o.data.transform(Matrix.Translation((0, 0, 0.8)))
    return prop(o)

def dragon_tooth(name):
    bm = bmesh.new()
    vs = [bm.verts.new(v) for v in ((-0.6, -0.6, 0), (0.6, -0.6, 0), (0.6, 0.6, 0), (-0.6, 0.6, 0), (-0.2, -0.2, 1.1), (0.2, -0.2, 1.1), (0.2, 0.2, 1.1), (-0.2, 0.2, 1.1))]
    for f in ((0, 1, 2, 3), (7, 6, 5, 4), (0, 4, 5, 1), (1, 5, 6, 2), (2, 6, 7, 3), (3, 7, 4, 0)):
        bm.faces.new([vs[i] for i in f])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    for v in bm.verts:
        v.co += Vector((random.uniform(-0.04, 0.04), random.uniform(-0.04, 0.04), random.uniform(-0.03, 0.03)))
    return prop(mesh_obj(name, bm, 'concrete'))

def sandbag(name, loc, rot):
    b = blob(name, 1.0, (0, 0, 0), squash=(0.32, 0.18, 0.1), seed=random.random() * 9, amp=0.12, sub=1, material='sandbag')
    b.data.transform(Matrix.Translation(Vector(loc)) @ Euler(rot).to_matrix().to_4x4())
    return b

def sandbag_nest(name):
    parts = []
    for layer in range(4):
        r = 1.9 - layer * 0.06
        n = 18
        for i in range(n):
            a = math.radians(-120 + i * 240 / (n - 1)) + (0.06 if layer % 2 else 0)
            parts.append(sandbag(f"{name}_{layer}_{i}", (math.sin(a) * r, -math.cos(a) * r, 0.1 + layer * 0.2), (0, 0, -a)))
    # MG on bipod
    parts.append(box(f"{name}_mg", (0.12, 1.1, 0.12), (0, -1.9, 0.95), material='metal'))
    return prop(join(parts, name))

def sandbag_wall(name):
    parts = []
    for layer in range(3):
        for i in range(7):
            x = -2.0 + i * 0.64 + (0.32 if layer % 2 else 0)
            parts.append(sandbag(f"{name}_{layer}_{i}", (x, 0, 0.1 + layer * 0.2), (0, 0, random.uniform(-0.08, 0.08))))
    return prop(join(parts, name))

def wire_fence(name):
    parts = []
    for i, x in enumerate((-2.5, 0, 2.5)):
        for s in (-1, 1):
            parts.append(box(f"{name}_p{i}{s}", (0.08, 0.08, 1.6), (x, 0, 0.7), (s * 0.45, 0, 0), material='wood'))
    for k, z in enumerate((0.35, 0.7, 1.05)):
        for s in (-1, 1):
            parts.append(cyl(f"{name}_w{k}{s}", 0.008, 0.008, 5.2, (0, s * z * 0.45, z), (0, math.pi / 2, 0), seg=3, material='rust'))
    # coil along the bottom
    for i in range(40):
        a = i * 0.9
        parts.append(cyl(f"{name}_c{i}", 0.007, 0.007, 0.6, (-2.5 + i * 0.125, math.sin(a) * 0.3, 0.3 + math.cos(a) * 0.3), (a, 0, 0), seg=3, material='rust'))
    return prop(join(parts, name))

def truck_wreck(name, seed):
    rng = random.Random(seed)
    parts = [box(f"{name}_chassis", (1.0, 6.2, 0.25), (0, 0, 0.7), material='rust'),
             box(f"{name}_cab", (2.0, 1.7, 1.5), (0, -1.6, 1.65), material='burnt'),
             box(f"{name}_hood", (1.3, 1.5, 0.9), (0, -3.1, 1.35), (0.05, 0, 0), material='burnt'),
             box(f"{name}_bed", (2.2, 3.6, 0.15), (0, 1.0, 1.2), (0, 0, 0), material='burnt')]
    for s in (-1, 1):
        parts.append(box(f"{name}_side{s}", (0.08, 3.6, 0.6), (s * 1.1, 1.0, 1.55), (0, s * rng.uniform(0, 0.4), 0), material='burnt'))
        parts.append(box(f"{name}_fender{s}", (0.4, 1.0, 0.1), (s * 0.85, -3.2, 1.0), (0.3, 0, 0), material='rust'))
    for y in (-2.9, 1.0, 2.0):
        for s in (-1, 1):
            if rng.random() < 0.2:
                continue
            parts.append(cyl(f"{name}_wh{y}{s}", 0.45, 0.45, 0.28, (s * 0.95, y, 0.45), (0, math.pi / 2, 0), seg=14, material='metal'))
    o = join(parts, name)
    o.data.transform(Euler((0, rng.uniform(-0.12, 0.12), 0)).to_matrix().to_4x4())
    for v in o.data.vertices:
        v.co += Vector((rng.uniform(-0.03, 0.03), rng.uniform(-0.03, 0.03), rng.uniform(-0.03, 0.03)))
    return prop(o)

def at_gun(name):
    parts = []
    for s in (-1, 1):
        parts.append(box(f"{name}_shield{s}", (1.0, 0.03, 1.2), (s * 0.55, -0.2, 0.95), (math.radians(-12), s * math.radians(14), 0), material='paint'))
        parts.append(cyl(f"{name}_wheel{s}", 0.42, 0.42, 0.18, (s * 1.0, 0.2, 0.42), (0, math.pi / 2, 0), seg=16, material='metal'))
        parts.append(box(f"{name}_trail{s}", (0.14, 2.8, 0.16), (s * 0.55, 1.8, 0.32), (math.radians(-6), 0, s * math.radians(-12)), material='paint'))
    parts.append(box(f"{name}_cradle", (0.4, 1.4, 0.35), (0, 0.2, 0.85), material='paint'))
    parts.append(cyl(f"{name}_barrel", 0.06, 0.05, 3.2, (0, -1.8, 0.95), (math.pi / 2, 0, 0), seg=12, material='paint'))
    parts.append(cyl(f"{name}_brake", 0.1, 0.1, 0.3, (0, -3.45, 0.95), (math.pi / 2, 0, 0), seg=12, material='paint'))
    parts.append(cyl(f"{name}_axle", 0.05, 0.05, 2.0, (0, 0.2, 0.42), (0, math.pi / 2, 0), seg=8, material='metal'))
    return prop(join(parts, name))

def rubble(name, seed, w, d, h):
    return prop(rubble_pile(name, random.Random(seed), w, d, h, n_bits=34))

def shattered_tree(name, seed):
    rng = random.Random(seed)
    h = rng.uniform(3, 6)
    t = cyl(name, 0.32, 0.22, h, (0, 0, h / 2), seg=9, material='bark')
    parts = [t]
    for k in range(6):  # splinters at the top
        a = k / 6 * math.tau
        parts.append(cyl(f"{name}_sp{k}", 0.08, 0.01, rng.uniform(0.6, 1.4), (math.cos(a) * 0.16, math.sin(a) * 0.16, h + 0.3), (math.cos(a) * 0.3, math.sin(a) * 0.3, 0), seg=4, material='splinter'))
    if rng.random() < 0.7:  # broken limb hanging
        parts.append(cyl(f"{name}_limb", 0.1, 0.05, 2.2, (0.7, 0, h * 0.7), (0, math.radians(55), 0), seg=6, material='bark'))
    return prop(join(parts, name))

def stone_wall(name, seed):
    rng = random.Random(seed)
    parts = []
    for i in range(10):
        for layer in range(3):
            if layer == 2 and rng.random() < 0.4:
                continue
            parts.append(box(f"{name}_{i}{layer}", (rng.uniform(0.5, 0.8), 0.6, 0.35), (-2.8 + i * 0.62 + (0.3 if layer % 2 else 0), rng.uniform(-0.05, 0.05), 0.18 + layer * 0.35), (0, 0, rng.uniform(-0.1, 0.1)), material='concrete'))
    return prop(join(parts, name))

# ------------------------------------------------------------------ build all
random.seed(7)
ruin_house("ruin_house_a", 11, 10, 8, 2)
ruin_house("ruin_house_b", 23, 12, 8, 1)
ruin_house("ruin_house_c", 37, 9, 7, 2)
apartment("ruin_block_a", 41, 18, 12, 4)
apartment("ruin_block_b", 53, 24, 12, 5)
apartment("ruin_block_c", 67, 14, 14, 3)
apartment("block_a", 71, 18, 12, 4, ruined=False)
apartment("block_b", 83, 24, 12, 5, ruined=False, material='brick')
apartment("block_c", 97, 14, 12, 3, ruined=False)
factory_hall("factory_hall", 101)
chimney("chimney", 103)
hedgehog("hedgehog")
dragon_tooth("dragon_tooth")
sandbag_nest("sandbag_nest")
sandbag_wall("sandbag_wall")
wire_fence("wire_fence")
truck_wreck("truck_wreck", 107)
at_gun("at_gun")
rubble("rubble_a", 111, 6, 4, 1.4)
rubble("rubble_b", 113, 9, 6, 2.2)
shattered_tree("tree_shattered_a", 117)
shattered_tree("tree_shattered_b", 119)
stone_wall("stone_wall", 121)

export_glb(PROPS, OUT)
print(f"V| BUILD OK {len(PROPS)} props", flush=True)

if PREVIEW:
    # contact sheet: lay props out in a grid and render with Workbench
    cols, sp = 6, 30
    for i, o in enumerate(PROPS):
        o.location = ((i % cols) * sp, -(i // cols) * sp, 0)
    cam = bpy.data.objects.new("cam", bpy.data.cameras.new("cam")); link(cam)
    cam.data.type = 'ORTHO'; cam.data.ortho_scale = cols * sp * 1.05
    cx, cy = (cols - 1) * sp / 2, -((len(PROPS) - 1) // cols) * sp / 2
    cam.location = (cx + 120, cy - 120, 130)
    cam.rotation_euler = (Vector((cx, cy, 4)) - cam.location).to_track_quat('-Z', 'Y').to_euler()
    scene.camera = cam
    scene.render.engine = 'BLENDER_WORKBENCH'
    scene.display.shading.light = 'STUDIO'; scene.display.shading.color_type = 'MATERIAL'
    scene.display.shading.show_cavity = True
    scene.render.resolution_x, scene.render.resolution_y = 2000, 1300
    scene.render.filepath = os.path.abspath(PREVIEW)
    bpy.ops.render.render(write_still=True)
    print("V| preview", PREVIEW, flush=True)
