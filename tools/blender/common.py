"""Utilidades de modelagem por script: primitivas, booleanos, AO por vértice, preview e exportação.

Convenção: Blender X = direita, Y = frente, Z = cima. Na exportação vira X, Y = cima, -Z = frente.
Cada vértice exportado leva (material, oclusão, borda, reservado) em 4 bytes; não há texturas.
"""
import bpy, bmesh, json, math, os, struct, sys
import numpy as np
from mathutils import Matrix, Vector

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.normpath(os.path.join(HERE, '../../public/models'))
PREVIEW = os.path.join(HERE, 'preview')
NMAT = 16
_mats = []


def reset(colors):
    """Limpa a cena e cria os materiais m00..m15. `colors`: id -> (r, g, b, metal, rough, emissivo)."""
    bpy.ops.wm.read_factory_settings(use_empty=True)
    _mats.clear()
    for i in range(NMAT):
        m = bpy.data.materials.new(f'm{i:02d}')
        m.use_nodes = True
        b = m.node_tree.nodes['Principled BSDF']
        r, g, bl, metal, rough, em = colors.get(i, (.5, .5, .5, 0, .5, 0))
        b.inputs['Base Color'].default_value = (r, g, bl, 1)
        b.inputs['Metallic'].default_value = metal
        b.inputs['Roughness'].default_value = rough
        if em:
            b.inputs['Emission Color'].default_value = (r, g, bl, 1)
            b.inputs['Emission Strength'].default_value = em
        _mats.append(m)


def obj(name, verts, faces, mat=0, face_mats=None):
    me = bpy.data.meshes.new(name)
    me.from_pydata([tuple(v) for v in verts], [], faces)
    for m in _mats:
        me.materials.append(m)
    for i, p in enumerate(me.polygons):
        p.material_index = face_mats[i] if face_mats else mat
    me.update()
    bm = bmesh.new(); bm.from_mesh(me)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(me); bm.free()
    ob = bpy.data.objects.new(name, me)
    bpy.context.collection.objects.link(ob)
    return ob


def box(c, s, mat=0, rot=None, taper=None, name='box'):
    """Caixa de centro c e tamanho s. taper=(tx, ty) escala a face de cima."""
    tx, ty = taper or (1, 1)
    v = []
    for z in (-.5, .5):
        k = (tx, ty) if z > 0 else (1, 1)
        for x, y in ((-.5, -.5), (.5, -.5), (.5, .5), (-.5, .5)):
            v.append(Vector((x * s[0] * k[0], y * s[1] * k[1], z * s[2])))
    if rot:
        R = Matrix.Rotation(rot[0], 3, 'X') @ Matrix.Rotation(rot[1], 3, 'Y') @ Matrix.Rotation(rot[2], 3, 'Z')
        v = [R @ p for p in v]
    v = [p + Vector(c) for p in v]
    f = [(0, 3, 2, 1), (4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)]
    return obj(name, v, f, mat)


def _basis(axis):
    a = Vector(axis).normalized()
    u = a.cross(Vector((0, 0, 1)) if abs(a.z) < .9 else Vector((1, 0, 0))).normalized()
    return a, u, a.cross(u)


def revolve(c, axis, prof, n=32, mat=0, mats=None, name='rev', phase=0, caps=True):
    """Superfície de revolução. prof: [(raio, altura no eixo), ...]; raio 0 fecha a ponta."""
    a, u, w = _basis(axis)
    c = Vector(c); v = []; rings = []
    for r, h in prof:
        if r <= 1e-6:
            rings.append([len(v)]); v.append(c + a * h)
        else:
            rings.append(list(range(len(v), len(v) + n)))
            for k in range(n):
                t = 2 * math.pi * k / n + phase
                v.append(c + a * h + (u * math.cos(t) + w * math.sin(t)) * r)
    f = []; fm = []
    for i in range(len(rings) - 1):
        A, B = rings[i], rings[i + 1]
        m = mats[i] if mats else mat
        for k in range(n):
            j = (k + 1) % n
            if len(A) == 1 and len(B) == 1: break
            if len(A) == 1: f.append((A[0], B[j], B[k]))
            elif len(B) == 1: f.append((A[k], A[j], B[0]))
            else: f.append((A[k], A[j], B[j], B[k]))
            fm.append(m)
    for R, i in ((rings[0], 0), (rings[-1], len(rings) - 2)):
        if len(R) > 1 and caps:
            f.append(tuple(R)); fm.append(mats[i] if mats else mat)
    return obj(name, v, f, mat, fm)


def cyl(p, q, r, mat=0, n=16, r2=None, name='cyl'):
    p, q = Vector(p), Vector(q); d = q - p
    return revolve(p, d, [(r, 0), (r if r2 is None else r2, d.length)], n, mat, name=name)


def tube(pts, r, mat=0, n=8, name='tube'):
    pts = [Vector(p) for p in pts]; v = []; f = []; ref = None
    for i, p in enumerate(pts):
        t = (pts[min(i + 1, len(pts) - 1)] - pts[max(i - 1, 0)]).normalized()
        if ref is None: ref = _basis(t)[1]
        ref = (ref - t * ref.dot(t)).normalized(); w = t.cross(ref)
        for k in range(n):
            a = 2 * math.pi * k / n
            v.append(p + (ref * math.cos(a) + w * math.sin(a)) * r)
    for i in range(len(pts) - 1):
        for k in range(n):
            j = (k + 1) % n
            f.append((i * n + k, i * n + j, (i + 1) * n + j, (i + 1) * n + k))
    f += [tuple(range(n)), tuple(range(len(v) - n, len(v)))]
    return obj(name, v, f, mat)


def prism(poly, axis, a, b, mat=0, scale_b=1., center=(0, 0), name='prism'):
    """Extruda um polígono 2D ao longo de 'X' (poly em YZ), 'Y' (XZ) ou 'Z' (XY), de a até b."""
    def P(p, h):
        return {'X': (h, p[0], p[1]), 'Y': (p[0], h, p[1]), 'Z': (p[0], p[1], h)}[axis]
    n = len(poly)
    q = [((p[0] - center[0]) * scale_b + center[0], (p[1] - center[1]) * scale_b + center[1]) for p in poly]
    v = [P(p, a) for p in poly] + [P(p, b) for p in q]
    f = [tuple(range(n)), tuple(range(n, 2 * n))] + [(i, (i + 1) % n, (i + 1) % n + n, i + n) for i in range(n)]
    return obj(name, v, f, mat)


def loft(stations, matf=None, mat=0, name='loft'):
    """stations: [(y, meia-seção [(x, z), ...] do centro de baixo ao centro de cima)]. Espelha em X."""
    n = len(stations[0][1]); m = 2 * n - 2; v = []; f = []; fm = []
    for y, s in stations:
        v += [(x, y, z) for x, z in s] + [(-x, y, z) for x, z in s[-2:0:-1]]
    for i in range(len(stations) - 1):
        for k in range(m):
            j = (k + 1) % m
            f.append((i * m + k, i * m + j, (i + 1) * m + j, (i + 1) * m + k))
            fm.append(matf(i, min(k, m - 1 - k)) if matf else mat)
    f += [tuple(range(m)), tuple(range(len(v) - m, len(v)))]; fm += [mat, mat]
    return obj(name, v, f, mat, fm)


def apply(ob):
    dg = bpy.context.evaluated_depsgraph_get()
    me = bpy.data.meshes.new_from_object(ob.evaluated_get(dg), depsgraph=dg)
    ob.modifiers.clear(); ob.data = me
    return ob


def volume(me):
    bm = bmesh.new(); bm.from_mesh(me); v = abs(bm.calc_volume()); bm.free()
    return v


def cut(ob, cutters, op='DIFFERENCE', keep=False):
    """Booleanos um a um. Se um solver colapsa a malha (volume muda demais), tenta o próximo."""
    cs = cutters if isinstance(cutters, (list, tuple)) else [cutters]
    for c in cs:
        v0, vc, src = volume(ob.data), volume(c.data), ob.data
        for solver in ('MANIFOLD', 'EXACT', 'FLOAT'):
            ob.data = src
            m = ob.modifiers.new('b', 'BOOLEAN'); m.operation = op; m.solver = solver; m.object = c
            bpy.context.view_layer.update(); apply(ob)
            if len(ob.data.polygons) and abs(volume(ob.data) - v0) <= vc * 1.02 + 1e-9: break
        else:
            print(f'[cut] FALHOU em {ob.name}: {c.name} em {tuple(round(x, 2) for x in c.data.vertices[0].co)}'); ob.data = src
    if not keep:
        for c in cs: bpy.data.objects.remove(c)
    return ob


def bevel(ob, w=.01, seg=2, angle=30):
    m = ob.modifiers.new('bv', 'BEVEL'); m.width = w; m.segments = seg
    m.limit_method = 'ANGLE'; m.angle_limit = math.radians(angle); m.use_clamp_overlap = True
    m.harden_normals = False
    return apply(ob)


def inset(ob, pick, thickness, depth, mat):
    """Recua para dentro as faces escolhidas por pick(face) e troca o material (vidros, painéis)."""
    bm = bmesh.new(); bm.from_mesh(ob.data); bm.faces.ensure_lookup_table()
    fs = [f for f in bm.faces if pick(f)]
    bmesh.ops.inset_individual(bm, faces=fs, thickness=thickness, depth=depth)
    for f in fs: f.material_index = mat
    bm.to_mesh(ob.data); bm.free(); ob.data.update()
    return ob


def pchip(xs, ys, x):
    """Interpolação cúbica monótona: curva suave, sem ondular entre os pontos."""
    xs, ys = np.asarray(xs, float), np.asarray(ys, float)
    if xs[0] > xs[-1]: xs, ys = xs[::-1], ys[::-1]
    h = np.diff(xs); d = np.diff(ys) / h; m = np.zeros(len(xs)); m[0], m[-1] = d[0], d[-1]
    for i in range(1, len(xs) - 1):
        if d[i - 1] * d[i] > 0: a, b = 2 * h[i] + h[i - 1], h[i] + 2 * h[i - 1]; m[i] = (a + b) / (a / d[i - 1] + b / d[i])
    i = int(np.clip(np.searchsorted(xs, x) - 1, 0, len(h) - 1)); t = float(np.clip((x - xs[i]) / h[i], 0, 1))
    return float((2*t**3 - 3*t*t + 1) * ys[i] + (t**3 - 2*t*t + t) * h[i] * m[i] + (3*t*t - 2*t**3) * ys[i + 1] + (t**3 - t*t) * h[i] * m[i + 1])


def chaikin(pts, rs=(.2, .25), closed=False):
    """Arredonda os cantos de uma poligonal cortando-os em cada passo."""
    P = [np.array(p, float) for p in pts]
    for r in rs:
        n = len(P); Q = []
        for i in range(n):
            if not closed and i in (0, n - 1): Q.append(P[i]); continue
            a, b, c = P[i - 1], P[i], P[(i + 1) % n]; Q += [b + (a - b) * r, b + (c - b) * r]
        P = Q
    return [tuple(float(k) for k in p) for p in P]


def keep(ob, pick, mat=None):
    """Mantém só as faces aceitas por pick(face)."""
    bm = bmesh.new(); bm.from_mesh(ob.data)
    bmesh.ops.delete(bm, geom=[f for f in bm.faces if not pick(f)], context='FACES')
    if mat is not None:
        for f in bm.faces: f.material_index = mat
    bm.to_mesh(ob.data); bm.free(); ob.data.update()
    return ob


def mirror_x(obs):
    out = []
    for o in obs if isinstance(obs, (list, tuple)) else [obs]:
        me = o.data.copy(); me.transform(Matrix.Scale(-1, 4, (1, 0, 0))); me.flip_normals()
        c = bpy.data.objects.new(o.name + '_m', me); bpy.context.collection.objects.link(c); out.append(c)
    return out


def join(obs, name, smooth=35):
    """Junta malhas, aplicando as transformações, e marca arestas vivas pelo ângulo."""
    bm = bmesh.new()
    for o in obs:
        bpy.context.view_layer.update()
        me = o.data.copy(); me.transform(o.matrix_world)
        if o.matrix_world.determinant() < 0: me.flip_normals()
        bm.from_mesh(me); bpy.data.meshes.remove(me)
    me = bpy.data.meshes.new(name)
    for m in _mats: me.materials.append(m)
    bm.to_mesh(me); bm.free()
    for o in list(obs): bpy.data.objects.remove(o)
    me.polygons.foreach_set('use_smooth', np.ones(len(me.polygons), bool))
    me.set_sharp_from_angle(angle=math.radians(smooth)); me.update()
    ob = bpy.data.objects.new(name, me); bpy.context.collection.objects.link(ob)
    return ob


def bake_ao(obs, dist=.5, samples=48, others=()):
    """Assa a oclusão de ambiente nos vértices (atributo 'ao')."""
    sc = bpy.context.scene; sc.render.engine = 'CYCLES'; sc.cycles.samples = samples; sc.cycles.device = 'CPU'
    if not sc.world: sc.world = bpy.data.worlds.new('w')
    sc.world.light_settings.distance = dist
    for ob in obs:
        a = ob.data.color_attributes.new('ao', 'FLOAT_COLOR', 'POINT'); ob.data.color_attributes.active_color = a
        hidden = [o for o in bpy.data.objects if o is not ob and o not in others and not o.hide_render]
        for o in hidden: o.hide_render = True
        bpy.ops.object.select_all(action='DESELECT'); ob.select_set(True); bpy.context.view_layer.objects.active = ob
        bpy.ops.object.bake(type='AO', target='VERTEX_COLORS')
        for o in hidden: o.hide_render = False


def bake_edge(obs, gain=2.2):
    """Marca nos vértices (atributo 'borda') o quanto cada ponto é uma quina saliente."""
    for ob in obs:
        me = ob.data; n = len(me.vertices); co = np.empty(n * 3, np.float32); me.vertices.foreach_get('co', co); co = co.reshape(-1, 3)
        no = np.empty(n * 3, np.float32); me.vertices.foreach_get('normal', no); no = no.reshape(-1, 3); ed = np.empty(len(me.edges) * 2, np.int32); me.edges.foreach_get('vertices', ed); ed = ed.reshape(-1, 2)
        d = co[ed[:, 0]] - co[ed[:, 1]]; d /= np.maximum(np.linalg.norm(d, axis=1, keepdims=True), 1e-6); c = np.zeros(n); k = np.zeros(n)
        for i, sg in ((0, 1), (1, -1)): np.add.at(c, ed[:, i], sg * (d * no[ed[:, i]]).sum(1)); np.add.at(k, ed[:, i], 1)
        me.attributes.new('borda', 'FLOAT', 'POINT').data.foreach_set('value', np.clip(c / np.maximum(k, 1) * gain, 0, 1).astype(np.float32))


def export(obs, fname, info=None):
    """Formato: 'NCM1', tamanho do JSON, JSON, blocos alinhados em 4 bytes (posição u16x4, normal i8x4, atributos u8x4, índices)."""
    os.makedirs(OUT, exist_ok=True)
    blob = bytearray(); parts = []; total = 0
    def put(a):
        while len(blob) % 4: blob.append(0)
        o = len(blob); blob.extend(a.tobytes()); return o
    for ob in obs:
        me = ob.data; me.calc_loop_triangles(); nl = len(me.loops)
        vi = np.empty(nl, np.int32); me.loops.foreach_get('vertex_index', vi)
        co = np.empty(len(me.vertices) * 3, np.float32); me.vertices.foreach_get('co', co); co = co.reshape(-1, 3)
        no = np.empty(nl * 3, np.float32); me.corner_normals.foreach_get('vector', no); no = no.reshape(-1, 3)
        tl = np.empty(len(me.loop_triangles) * 3, np.int32); me.loop_triangles.foreach_get('loops', tl)
        mi = np.empty(len(me.polygons), np.int32); me.polygons.foreach_get('material_index', mi)
        ls = np.empty(len(me.polygons), np.int32); me.polygons.foreach_get('loop_total', ls)
        lm = np.repeat(mi, ls)
        ao = np.ones(nl)
        if 'ao' in me.color_attributes:
            c = np.empty(len(me.vertices) * 4, np.float32); me.color_attributes['ao'].data.foreach_get('color', c)
            ao = c.reshape(-1, 4)[vi, 0]
        P = np.stack([co[vi, 0], co[vi, 2], -co[vi, 1]], 1); N = np.stack([no[:, 0], no[:, 2], -no[:, 1]], 1)
        lo = P.min(0); ext = np.maximum(P.max(0) - lo, 1e-6)
        Q = np.zeros((nl, 4), np.uint16); Q[:, :3] = np.round((P - lo) / ext * 65535)
        K = np.zeros((nl, 4), np.int8); K[:, :3] = np.round(np.clip(N, -1, 1) * 127)
        A = np.zeros((nl, 4), np.uint8); A[:, 0] = lm; A[:, 1] = np.round(np.clip(ao, 0, 1) * 255)
        if 'borda' in me.attributes:                                # convexidade: onde a tinta gasta
            e = np.empty(len(me.vertices), np.float32); me.attributes['borda'].data.foreach_get('value', e); A[:, 2] = np.round(np.clip(e[vi], 0, 1) * 255)
        key = np.concatenate([Q.view(np.uint8).reshape(nl, -1), K.view(np.uint8), A[:, :1]], 1)
        _, first, inv = np.unique(key, axis=0, return_index=True, return_inverse=True)
        inv = inv.reshape(-1); idx = inv[tl]
        # reordena por primeiro uso, para o cache de vértices da GPU
        order = np.full(len(first), -1, np.int64); u, fu = np.unique(idx, return_index=True)
        order[u[np.argsort(fu)]] = np.arange(len(u)); keep = u[np.argsort(fu)]
        idx = order[idx]; f = first[keep]; big = len(f) > 65535
        parts.append(dict(name=ob.name, nv=int(len(f)), ni=int(len(idx)), lo=[float(x) for x in lo], ext=[float(x) for x in ext],
                          p=put(Q[f]), n=put(K[f]), a=put(A[f]), i=put(idx.astype(np.uint32 if big else np.uint16)), w=4 if big else 2))
        total += len(idx) // 3
    head = json.dumps(dict(parts=parts, info=info or {}), separators=(',', ':')).encode()
    head += b' ' * (-len(head) % 4)
    path = os.path.join(OUT, fname)
    with open(path, 'wb') as fh: fh.write(b'NCM1' + struct.pack('<I', len(head)) + head + bytes(blob))
    print(f'[export] {fname}: {len(parts)} peças, {total} triângulos, {os.path.getsize(path) / 1024:.0f} KB')


def preview(name, shots, res=(960, 600), samples=20, sun=3.5, sky=(.30, .34, .42)):
    """shots: [(posição da câmera, alvo, lente)]. Salva em tools/blender/preview."""
    if '--no-preview' in sys.argv: return
    os.makedirs(PREVIEW, exist_ok=True); sc = bpy.context.scene
    sc.world = sc.world or bpy.data.worlds.new('w'); sc.world.use_nodes = True
    sc.world.node_tree.nodes['Background'].inputs[0].default_value = (*sky, 1)
    L = bpy.data.lights.new('s', 'SUN'); L.energy = sun; L.angle = .1
    lo = bpy.data.objects.new('s', L); lo.rotation_euler = (.75, .35, .5); bpy.context.collection.objects.link(lo)
    cd = bpy.data.cameras.new('c'); cd.clip_end = 5000; co = bpy.data.objects.new('c', cd)
    bpy.context.collection.objects.link(co); sc.camera = co
    sc.render.engine = 'CYCLES'; sc.cycles.samples = samples; sc.cycles.use_denoising = False
    sc.render.resolution_x, sc.render.resolution_y = res
    for i, (pos, tgt, lens) in enumerate(shots):
        co.location = pos; cd.lens = lens
        co.rotation_euler = (Vector(tgt) - Vector(pos)).to_track_quat('-Z', 'Y').to_euler()
        sc.render.filepath = os.path.join(PREVIEW, f'{name}_{i}.png'); bpy.ops.render.render(write_still=True)
    for o in (lo, co): bpy.data.objects.remove(o)
