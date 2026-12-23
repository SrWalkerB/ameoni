# blender -b --factory-startup --python faz.py -- oni.json <peça>
# Lê a malha gerada, põe no referencial do esqueleto, separa nas juntas, reduz e assa cor/normal/ORM num atlas novo.
import bpy, sys, os, json, math, time, numpy as np
from mathutils import Matrix
A = sys.argv[sys.argv.index('--') + 1:]; CFG = json.load(open(A[0])); NAME = A[1]; C = CFG[NAME]; ROOT = os.path.dirname(os.path.abspath(A[0])); OUT = os.path.join(ROOT, 'saida'); os.makedirs(OUT, exist_ok=True)
T0 = time.time(); log = lambda *a: print('FAZ', NAME, f'{time.time() - T0:5.1f}s', *a, flush=True)
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__))); import cortes
bpy.ops.wm.read_factory_settings(use_empty=True); glb = os.path.join(ROOT, 'malhas', NAME + '.glb')
if os.path.exists(glb): bpy.ops.import_scene.gltf(filepath=glb)
else: __import__(NAME + '_malha').faz()       # peça desenhada por código
obs = [o for o in bpy.data.objects if o.type == 'MESH']; bpy.context.view_layer.objects.active = obs[0]
for o in obs: o.select_set(True)
if len(obs) > 1: bpy.ops.object.join()
hi = bpy.context.view_layer.objects.active; hi.data.transform(hi.matrix_world); hi.parent = None; hi.matrix_world = Matrix(); hi.name = 'alta'
me = hi.data; me.calc_loop_triangles(); log('alta', len(me.polygons))
def co(m): a = np.empty(len(m.vertices) * 3, np.float32); m.vertices.foreach_get('co', a); return a.reshape(-1, 3)
def centers(m): a = np.empty(len(m.polygons) * 3, np.float32); m.polygons.foreach_get('center', a); return a.reshape(-1, 3)
P = co(me); log('caixa', P.min(0).round(2).tolist(), P.max(0).round(2).tolist())
masks = cortes.F[NAME](*centers(me).T)             # {parte: (máscara de faces, referencial)}
def sub(name, mask):
    o = hi.copy(); o.data = me.copy(); o.name = name; bpy.context.collection.objects.link(o); sel = np.zeros(len(me.polygons), bool); sel[~mask] = True
    bpy.ops.object.select_all(action='DESELECT'); o.select_set(True); bpy.context.view_layer.objects.active = o
    o.data.polygons.foreach_set('select', sel); bpy.ops.object.mode_set(mode='EDIT'); bpy.context.tool_settings.mesh_select_mode = (False, False, True); bpy.ops.object.mode_set(mode='OBJECT'); o.data.polygons.foreach_set('select', sel)
    bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.delete(type='FACE'); bpy.ops.object.mode_set(mode='OBJECT'); return o
low = []; highs = []
for part, (mask, M) in masks.items():
    h = sub('alta_' + part, mask); h.data.transform(Matrix(M)); h.data.update();
    if C.get('tampa'): bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT'); bpy.ops.mesh.fill_holes(sides=0); bpy.ops.object.mode_set(mode='OBJECT'); log('tampou', part)
    highs.append(h); o = h.copy(); o.data = h.data.copy(); o.name = part; bpy.context.collection.objects.link(o); bpy.ops.object.select_all(action='DESELECT'); o.select_set(True); bpy.context.view_layer.objects.active = o
    bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT'); bpy.ops.mesh.remove_doubles(threshold=C.get('solda', .002)); bpy.ops.object.mode_set(mode='OBJECT')
    want = C['tri'][part]; o.data.calc_loop_triangles(); n = len(o.data.loop_triangles); d = o.modifiers.new('d', 'DECIMATE'); d.ratio = min(1, want / max(n, 1)); d.use_collapse_triangulate = True; bpy.ops.object.modifier_apply(modifier='d'); o.data.materials.clear()
    while o.data.uv_layers: o.data.uv_layers.remove(o.data.uv_layers[0])
    bpy.ops.object.shade_smooth(); low.append(o); log(part, n, '->', len(o.data.polygons), 'caixa', co(o.data).min(0).round(2).tolist(), co(o.data).max(0).round(2).tolist())
bpy.data.objects.remove(hi)
# atlas único para as partes desta malha
bpy.ops.object.select_all(action='DESELECT')
for o in low: o.data.uv_layers.new(name='uv'); o.select_set(True)
bpy.context.view_layer.objects.active = low[0]; bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT')
bpy.ops.uv.smart_project(angle_limit=math.radians(72), island_margin=.0, area_weight=.0, correct_aspect=True, scale_to_bounds=False)
bpy.ops.uv.select_all(action='SELECT'); bpy.ops.uv.average_islands_scale()
bpy.ops.uv.pack_islands(rotate=True, margin_method='FRACTION', margin=1.6 / C['tex'], shape_method='AABB'); bpy.ops.object.mode_set(mode='OBJECT'); log('uv')
# preparação da assadura
sc = bpy.context.scene; sc.render.engine = 'CYCLES'; sc.cycles.device = 'CPU'; sc.cycles.samples = 1; sc.cycles.use_denoising = False; sc.render.threads_mode = 'FIXED'; sc.render.threads = int(os.environ.get('FIOS', '10')); sc.render.bake.use_selected_to_active = True; sc.render.bake.cage_extrusion = C.get('gaiola', .10); sc.render.bake.max_ray_distance = C.get('raio', .30); sc.render.bake.margin = 6; sc.render.bake.margin_type = 'EXTEND'
if not sc.world: sc.world = bpy.data.worlds.new('w')
sc.world.light_settings.distance = C.get('ao', 1.6)
def wire(kind):  # liga a textura pedida direto na emissão da malha alta
    for m in bpy.data.materials:
        if not m.node_tree or m.name.startswith('baixa'): continue
        nt = m.node_tree; b = next((n for n in nt.nodes if n.type == 'BSDF_PRINCIPLED'), None); out = next(n for n in nt.nodes if n.type == 'OUTPUT_MATERIAL'); em = nt.nodes.get('EMI') or nt.nodes.new('ShaderNodeEmission'); em.name = 'EMI'
        for l in list(em.inputs['Color'].links): nt.links.remove(l)
        if kind == 'cor': s = b.inputs['Base Color']; (nt.links.new(s.links[0].from_socket, em.inputs['Color']) if s.links else setattr(em.inputs['Color'], 'default_value', s.default_value))
        else:
            c = nt.nodes.get('JUNTA') or nt.nodes.new('ShaderNodeCombineColor'); c.name = 'JUNTA'; c.inputs[0].default_value = 0
            for i, k in ((1, 'Roughness'), (2, 'Metallic')): s = b.inputs[k]; (nt.links.new(s.links[0].from_socket, c.inputs[i]) if s.links else setattr(c.inputs[i], 'default_value', s.default_value))
            nt.links.new(c.outputs[0], em.inputs['Color'])
        nt.links.new(em.outputs[0], out.inputs['Surface'])
R = C['tex']; bm = bpy.data.materials.new('baixa'); bm.use_nodes = True; nd = bm.node_tree.nodes.new('ShaderNodeTexImage'); bm.node_tree.nodes.active = nd
for o in low: o.data.materials.append(bm)
def bake(k, typ, spp=1, srgb=False, **kw):
    im = bpy.data.images.new(k, R, R, alpha=False, float_buffer=False); im.colorspace_settings.name = 'sRGB' if srgb else 'Non-Color'; nd.image = im; sc.cycles.samples = spp
    for i, (o, h) in enumerate(zip(low, highs)):
        for x in low + highs: x.hide_render = x not in (o, h)
        bpy.ops.object.select_all(action='DESELECT'); h.select_set(True); o.select_set(True); bpy.context.view_layer.objects.active = o; sc.render.bake.use_clear = i == 0; bpy.ops.object.bake(type=typ, **kw)
    im.filepath_raw = os.path.join(OUT, f'{NAME}_{k}.png'); im.file_format = 'PNG'; im.save(); log('assou', k)
wire('cor'); bake('cor', 'EMIT', srgb=True); wire('orm'); bake('orm', 'EMIT'); bake('nor', 'NORMAL', normal_space='OBJECT')
bake('ao', 'AO', spp=C.get('spp', 24))
geo = {}
for o in low:
    m = o.data; m.calc_loop_triangles(); nl = len(m.loops); vi = np.empty(nl, np.int32); m.loops.foreach_get('vertex_index', vi); uv = np.empty(nl * 2, np.float32); m.uv_layers[0].data.foreach_get('uv', uv); tl = np.empty(len(m.loop_triangles) * 3, np.int32); m.loop_triangles.foreach_get('loops', tl); no = np.empty(len(m.vertices) * 3, np.float32); m.vertices.foreach_get('normal', no)
    geo.update({o.name + '.co': co(m)[vi], o.name + '.no': no.reshape(-1, 3)[vi], o.name + '.uv': uv.reshape(-1, 2), o.name + '.tl': tl})
np.savez(os.path.join(OUT, NAME + '.npz'), **geo); log('pronto')
