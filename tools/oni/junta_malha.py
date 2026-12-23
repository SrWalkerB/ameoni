"""Tambor de articulação do cotovelo e do punho: cilindro canelado, discos laterais, coroa de parafusos e cubo. Eixo em X, raio do disco 2,75."""
import bpy, bmesh, math
from mathutils import Matrix, Vector
def faz():
    bm = bmesh.new(); mat = bm.faces.layers.int.new('m')
    def torno(perfil, m, n=192, dentes=0, fundo=0):    # gira o perfil (x, raio) em torno de X; os dentes afundam o raio
        rings = []
        for x, r in perfil: rings.append([bm.verts.new((x, (r - (fundo if dentes and r > 1.9 and (i * dentes * 2 // n) % 2 else 0)) * math.cos(i / n * math.tau), (r - (fundo if dentes and r > 1.9 and (i * dentes * 2 // n) % 2 else 0)) * math.sin(i / n * math.tau))) for i in range(n)])
        for a, b in zip(rings, rings[1:]):
            for i in range(n): f = bm.faces.new((a[i], a[(i + 1) % n], b[(i + 1) % n], b[i])); f[mat] = m; f.smooth = False
    def chanfro(x0, x1, r, c=.09): return [(x0, r - c * 2.2), (x0, r - c), (x0 + c, r), (x1 - c, r), (x1, r - c), (x1, r - c * 2.2)]
    # miolo canelado
    p = [];
    for i in range(7): x = -1.55 + i * .445; p += [(x, 2.08), (x + .05, 2.34), (x + .33, 2.34), (x + .38, 2.08)]
    torno([(-1.7, .2), (-1.7, 2.08)] + p + [(1.7, 2.08), (1.7, .2)], 0)
    for s in (-1, 1):
        k = lambda L: [(s * x, r) for x, r in L][::1 if s > 0 else -1]
        torno(k([(1.62, 1.2)] + chanfro(1.62, 2.12, 2.75) + [(2.12, 1.2)]), 1, 240, 30, .10)      # coroa dentada
        torno(k([(2.1, 1.0)] + chanfro(2.1, 2.62, 2.42, .12) + [(2.62, 1.75), (2.50, 1.68), (2.50, 1.25), (2.62, 1.18), (2.62, .3)]), 2)   # tampa pintada
        torno(k([(2.55, .2)] + chanfro(2.55, 3.05, 1.05, .10) + [(3.05, .62), (2.86, .56), (2.86, .02)]), 0)     # cubo do eixo
        for i in range(10):       # parafusos sextavados
            a = (i + .5) / 10 * math.tau; M = Matrix.Translation((s * 2.70, 2.08 * math.cos(a), 2.08 * math.sin(a))) @ Matrix.Rotation(a, 4, 'X') @ Matrix.Rotation(math.pi / 2, 4, 'Y'); r = bmesh.ops.create_cone(bm, cap_ends=True, segments=6, radius1=.15, radius2=.13, depth=.2, matrix=M)
            for f in {f for v in r['verts'] for f in v.link_faces}: f[mat] = 0
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces); bmesh.ops.triangulate(bm, faces=bm.faces); me = bpy.data.meshes.new('junta')
    ids = [f[mat] for f in bm.faces]; bm.to_mesh(me); bm.free(); o = bpy.data.objects.new('junta', me); bpy.context.collection.objects.link(o)
    for nome, cor, gasto, rug in (('aco', (.030, .030, .033), (.12, .116, .11), .46), ('dentes', (.055, .053, .052), (.19, .183, .17), .40), ('tinta', (.095, .012, .013), (.11, .107, .10), .50)):
        m = bpy.data.materials.new(nome); m.use_nodes = True; nt = m.node_tree; N = nt.nodes; L = nt.links; b = next(n for n in N if n.type == 'BSDF_PRINCIPLED')
        co = N.new('ShaderNodeTexCoord'); g = N.new('ShaderNodeTexNoise'); g.inputs['Scale'].default_value = 1.7; g.inputs['Detail'].default_value = 9; g.inputs['Roughness'].default_value = .68; L.new(co.outputs['Object'], g.inputs['Vector'])
        r = N.new('ShaderNodeValToRGB'); r.color_ramp.elements[0].position = .60; r.color_ramp.elements[1].position = .66; L.new(g.outputs['Fac'], r.inputs[0])
        h = N.new('ShaderNodeTexNoise'); h.inputs['Scale'].default_value = .8; h.inputs['Detail'].default_value = 6; L.new(co.outputs['Object'], h.inputs['Vector'])
        mx = N.new('ShaderNodeMix'); mx.data_type = 'RGBA'; mx.inputs[6].default_value = (*cor, 1); mx.inputs[7].default_value = (*gasto, 1); L.new(r.outputs[0], mx.inputs[0])
        su = N.new('ShaderNodeMix'); su.data_type = 'RGBA'; su.blend_type = 'MULTIPLY'; su.inputs[0].default_value = .8; L.new(mx.outputs[2], su.inputs[6]); r2 = N.new('ShaderNodeValToRGB'); r2.color_ramp.elements[0].position = .3; r2.color_ramp.elements[1].position = .62; r2.color_ramp.elements[0].color = (.32, .27, .23, 1); L.new(h.outputs['Fac'], r2.inputs[0]); L.new(r2.outputs[0], su.inputs[7]); L.new(su.outputs[2], b.inputs['Base Color'])
        ro = N.new('ShaderNodeMapRange'); ro.inputs['To Min'].default_value = rug - .12; ro.inputs['To Max'].default_value = rug + .2; L.new(h.outputs['Fac'], ro.inputs[0]); L.new(ro.outputs[0], b.inputs['Roughness']); b.inputs['Metallic'].default_value = .35 if nome == 'tinta' else .85; me.materials.append(m)
    me.polygons.foreach_set('material_index', ids); me.update()
