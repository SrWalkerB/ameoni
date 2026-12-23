"""Escombros: blocos, placas de fachada, lajes de asfalto e detritos. As quebras são cortes por superfícies ruidosas.

Peças: bloco0..3 (cabem em 1,45 m de raio, base em z = -0,61), placa0..2 (deitadas, base em z = -0,24),
laje0..2 (asfalto, ~1,3 m de raio, topo em z = 0,14) e det{família}_{variante} (~1 de meia extensão).
"""
import os, sys, random
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import *
from mathutils import noise, Euler

CONC, FRAT, TILE, RUST, METAL, GLASS, FRAME, ASPH, ASFR, BRITA, SOIL, LINE, PLAST, DARK, BRICK, WALL = range(16)
reset({CONC: (.42, .41, .39, 0, .85, 0), FRAT: (.60, .57, .52, 0, .95, 0), TILE: (.50, .33, .24, 0, .4, 0), RUST: (.24, .10, .05, .4, .7, 0), METAL: (.45, .47, .48, .8, .45, 0), GLASS: (.25, .42, .40, 0, .05, 0),
       FRAME: (.10, .10, .11, .7, .4, 0), ASPH: (.06, .06, .065, 0, .8, 0), ASFR: (.09, .088, .085, 0, .95, 0), BRITA: (.34, .31, .27, 0, .95, 0), SOIL: (.17, .11, .07, 0, 1, 0), LINE: (.8, .8, .76, 0, .7, 0),
       PLAST: (.72, .71, .66, 0, .5, 0), DARK: (.03, .03, .03, 0, .8, 0), BRICK: (.45, .18, .11, 0, .9, 0), WALL: (.66, .62, .54, 0, .8, 0)})
R = random.Random(7); V = Vector; OUT_ = []; rnd = R.uniform


def nz(p, s, k=0.): return noise.fractal(V(p) * s + V((k * 3.7, k * 1.9, -k * 2.3)), .9, 2.1, 4, noise_basis='PERLIN_ORIGINAL')
def ridge(p, s, k=0.): d = noise.voronoi(V(p) * s + V((k, k * 2.1, -k)))[0]; return min(1., d[1] - d[0]) - .35                         # degraus de quebra


def cutter(p, n, w, h=.35, amp=.10, res=.055, mat=FRAT, up=(0, 0, 1), depth=3.):
    """Sólido que remove tudo além do plano (p, n); a face de corte é uma superfície quebrada."""
    k = rnd(0, 50); n = V(n).normalized(); up = V(up); u = up.cross(n).normalized() if abs(up.dot(n)) < .97 else V((1, 0, 0)).cross(n).normalized(); q = n.cross(u); p = V(p)
    a, b = max(4, int(2 * w / res)), max(3, int(2 * h / res)); v = []; f = []
    for i in range(a + 1):
        for j in range(b + 1):
            c = p + u * (w * (2 * i / a - 1)) + q * (h * (2 * j / b - 1)); v.append(c + n * (amp * (1.5 * nz(c, 1.6, k) + .55 * ridge(c, 5., k) + .22 * nz(c, 14, k))))
    m = len(v); v += [p + n * depth + u * (w * s) + q * (h * t) for s, t in ((-1, -1), (1, -1), (1, 1), (-1, 1))]; g = lambda i, j: i * (b + 1) + j
    for i in range(a):
        for j in range(b): f += [(g(i, j), g(i + 1, j), g(i + 1, j + 1)), (g(i, j), g(i + 1, j + 1), g(i, j + 1))] if (i + j) % 2 else [(g(i, j), g(i + 1, j), g(i, j + 1)), (g(i + 1, j), g(i + 1, j + 1), g(i, j + 1))]
    f += [(m, m + 1, *[g(i, 0) for i in range(a, -1, -1)]), (m + 1, m + 2, *[g(a, j) for j in range(b, -1, -1)]), (m + 2, m + 3, *[g(i, b) for i in range(a + 1)]), (m + 3, m, *[g(0, j) for j in range(b + 1)]), (m + 3, m + 2, m + 1, m)]
    return obj('corte', v, f, mat)


def chip(p, r, mat=FRAT, sq=(1, 1, 1)):
    """Lasca: esfera irregular para comer uma aresta."""
    k = rnd(0, 50); bm = bmesh.new(); bmesh.ops.create_icosphere(bm, subdivisions=2, radius=1); v = []
    for q in bm.verts: v.append([p[i] + q.co[i] * r * sq[i] * (1 + .9 * nz(q.co, 1.1, k)) for i in range(3)])
    f = [[x.index for x in q.verts] for q in bm.faces]; bm.free(); return obj('lasca', v, f, mat)


def chips(ob, pts, r=(.04, .11), mat=FRAT): return cut(ob, [chip(p, rnd(*r), mat) for p in pts])
def along(a, b, n): return [tuple(V(a).lerp(V(b), rnd(.02, .98))) for _ in range(n)]


def rock(r, planes=9, sub=1, amp=.10, mat=FRAT, flat=CONC, nflat=1, sq=(1, 1, 1), c=(0, 0, 0), rot=None):
    """Pedaço quebrado: poliedro por planos aleatórios, subdividido e com ruído; `nflat` faces continuam lisas (a face original)."""
    bm = bmesh.new(); bmesh.ops.create_cube(bm, size=2.6); k = rnd(0, 50)
    for f in bm.faces: f.material_index = mat
    for i in range(planes):
        n = V((R.gauss(0, 1), R.gauss(0, 1), R.gauss(0, 1))).normalized(); d = rnd(.62, .95)
        g = bmesh.ops.bisect_plane(bm, geom=bm.verts[:] + bm.edges[:] + bm.faces[:], plane_co=n * d, plane_no=n, clear_outer=True); e = [x for x in g['geom_cut'] if isinstance(x, bmesh.types.BMEdge)]
        if len(e) > 2:
            for x in bmesh.ops.contextual_create(bm, geom=e)['faces']: x.material_index = flat if i < nflat else mat; x.tag = i < nflat
    bmesh.ops.triangulate(bm, faces=bm.faces[:])
    for _ in range(sub): bmesh.ops.subdivide_edges(bm, edges=[e for e in bm.edges if e.calc_length() > .42], cuts=1, use_grid_fill=True); bmesh.ops.triangulate(bm, faces=bm.faces[:])
    for q in bm.verts:
        if not all(x.material_index == flat for x in q.link_faces) or not nflat: q.co += q.normal * amp * (1.3 * nz(q.co, 1.3, k) + .5 * ridge(q.co, 2.4, k)) if not any(x.material_index == flat for x in q.link_faces) or not nflat else V((0, 0, 0))
    E_ = rot if rot is not None else Euler((rnd(0, 6), rnd(0, 6), rnd(0, 6))); S = max(max(abs(x) for x in q.co) for q in bm.verts)
    for q in bm.verts: q.co = V((q.co.x / S * sq[0], q.co.y / S * sq[1], q.co.z / S * sq[2])) * r; q.co.rotate(E_); q.co += V(c)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:]); bm.verts.index_update(); f = [[x.index for x in q.verts] for q in bm.faces]; m = [q.material_index for q in bm.faces]; v = [tuple(q.co) for q in bm.verts]; bm.free()
    return obj('pedra', v, f, mat, m)


def rebar(p, d, L, bend=.5, r=.014, n=7, hook=False):
    """Vergalhão torto saindo da quebra."""
    p, d = V(p), V(d).normalized(); w = V((rnd(-1, 1), rnd(-1, 1), rnd(-1.2, .3))).normalized(); pts = [p]
    for i in range(n): d = (d + w * bend / n * (.4 + 1.6 * i / n)).normalized(); pts.append(pts[-1] + d * (L / n))
    if hook: e = d.cross(V((0, 0, 1))).normalized(); pts += [pts[-1] + d * .04 + e * .05, pts[-1] + e * .11, pts[-1] - d * .06 + e * .13]
    return tube([tuple(q) for q in pts], r, RUST, 6)


def solo(ob):
    """Fica só com o maior pedaço: os cortes às vezes deixam lascas soltas no ar."""
    bm = bmesh.new(); bm.from_mesh(ob.data); left = set(bm.verts); best = set()
    while left:
        st = [left.pop()]; isl = set(st)
        while st:
            for e in st.pop().link_edges:
                for q in e.verts:
                    if q in left: left.discard(q); isl.add(q); st.append(q)
        if len(isl) > len(best): best = isl
    bmesh.ops.delete(bm, geom=[q for q in bm.verts if q not in best], context='VERTS'); bm.to_mesh(ob.data); bm.free(); return ob


def remat(ob, fn):
    for q in ob.data.polygons:
        m = fn(q)
        if m is not None: q.material_index = m
    return ob


def warp(ob, fn):
    for q in ob.data.vertices: q.co = fn(q.co)
    return ob


def move(obs, rot=(0, 0, 0), loc=(0, 0, 0)):
    M = Matrix.Translation(loc) @ Euler(rot).to_matrix().to_4x4()
    for o in obs: o.data.transform(M)
    return obs


def shards(P, x0, x1, y0, y1, z, keep_=.75, mx=.55, t=.007):
    """Cacos presos no caixilho: triângulos irregulares nas quatro bordas."""
    W, H = x1 - x0, y1 - y0
    for (ax, ay), (bx, by), n in (((x0, y0), (x1, y0), (0, 1)), ((x1, y0), (x1, y1), (-1, 0)), ((x1, y1), (x0, y1), (0, -1)), ((x0, y1), (x0, y0), (1, 0))):
        t0 = 0; L = math.hypot(bx - ax, by - ay); D = (H if n[1] else W) * mx
        while t0 < 1:
            t1 = min(1, t0 + rnd(.10, .32) / L * 1.1); h = rnd(.12, 1) ** 1.6 * D
            if R.random() < keep_ and t1 - t0 > .02:
                q = lambda f, g: (ax + (bx - ax) * f + n[0] * g, ay + (by - ay) * f + n[1] * g); P.append(prism([q(t0, 0), q(t1, 0), q(t0 + (t1 - t0) * rnd(.6, 1.1), h * rnd(.3, .8)), q(t0 + (t1 - t0) * rnd(-.1, .7), h)], 'Z', z - t / 2, z + t / 2, GLASS))
            t0 = t1


def crumbs(P, n, r0, r1, z, r=(.05, .15), mat=FRAT, ex=1.):
    for _ in range(n): a, d, q = rnd(0, 6.283), rnd(r0, r1), rnd(*r); P.append(rock(q, 8, 0, .10, mat, R.choice((CONC, mat)), 1, (1, rnd(.6, 1), rnd(.45, .9)), (math.cos(a) * d * ex, math.sin(a) * d, z + q * .35)))


def done(P, name, rmax=None, smooth=24):
    o = join(P, name, smooth)
    if rmax: k = max(q.co.length for q in o.data.vertices); [setattr(q, 'co', q.co * (rmax / k)) for q in o.data.vertices] if k > rmax else None
    OUT_.append(o); return o


# --- blocos --------------------------------------------------------------------------------------
def edges_of(x0, x1, y0, y1, z0, z1): return [((x0, y0, z), (x1, y0, z)) for z in (z0, z1)] + [((x0, y1, z), (x1, y1, z)) for z in (z0, z1)] + [((x0, y0, z), (x0, y1, z)) for z in (z0, z1)] + [((x1, y0, z), (x1, y1, z)) for z in (z0, z1)]


def bloco0():                                                            # laje com viga e um toco de pilar
    s = box((0, 0, 0), (2.9, 2.7, .24), CONC); cut(s, box((-.35, 0, -.22), (.34, 2.6, .40), CONC), 'UNION'); cut(s, box((-.35, .25, -.62), (.46, .46, 1.10), CONC), 'UNION')
    P = []; sides = [((1.02, .1, 0), (1, .18, .1)), ((.55, .92, 0), (.45, 1, -.15)), ((-.55, 1.02, 0), (-.25, 1, .2)), ((-1.12, .1, 0), (-1, .1, .1)), ((-.6, -.92, 0), (-.35, -1, 0)), ((.65, -.86, 0), (.5, -1, .1))]
    cut(s, [cutter(p, n, 1.9, .62, .085, .05) for p, n in sides] + [cutter((-.35, .25, -1.02), (.25, .1, -1), .6, .6, .10, .05, up=(1, 0, 0))])
    chips(s, [(rnd(-1, 1), rnd(-.8, .9), R.choice((.12, -.12))) for _ in range(7)] + along((-.12, .02, -.4), (-.12, .02, -1.), 3) + along((-.58, .48, -.4), (-.58, .48, -1.), 3), (.05, .12)); P.append(solo(s))
    for p, n in sides:
        n = V(n).normalized(); t = V((-n.y, n.x, 0))
        for k in range(5): q = V(p) + t * rnd(-.62, .62) - n * .12; P.append(rebar((q.x, q.y, R.choice((-.06, .055))), (n.x, n.y, rnd(-.2, .3)), rnd(.22, .46), rnd(.2, 1.3))) if math.hypot(q.x, q.y) < 1.12 else None
    for x in (-.17, .17):
        for y in (-.17, .17): P.append(rebar((-.35 + x, .25 + y, -.90), (rnd(-.1, .1), rnd(-.1, .1), -1), rnd(.25, .4), .6, .017))
    move(P, (.62, .12, .4), (.10, -.10, .34)); z = min(q.co.z for q in s.data.vertices); move(P, loc=(0, 0, -.63 - z)); crumbs(P, 13, .55, 1.3, -.61)
    for c in ((-.62, .70, -.30), (.70, -.72, -.36)): P.append(rock(.40, 10, 2, .10, c=c, sq=(1, .8, .75)))
    done(P, 'bloco0', 1.45)


def bloco1():                                                            # canto de fachada com azulejo e janela
    a, t = .82, .19; s = prism([(-1.3, -a), (a, -a), (a, 1.3), (a - t, 1.3), (a - t, -a + t), (-1.3, -a + t)], 'Z', -.75, 1.2, WALL); cut(s, box((a - .75, -a + .75, -.02), (1.5, 1.5, .17), CONC), 'UNION')
    w = (-.42, .30, .20, .98); cut(s, box(((w[0] + w[1]) / 2, -a, (w[2] + w[3]) / 2), (w[1] - w[0], .9, w[3] - w[2]), WALL))
    cut(s, [cutter((-.92, -a, .1), (-1, 0, .25), .6, 1.4, .10, .05), cutter((a, .72, .2), (.05, 1, .35), .6, 1.4, .10, .05), cutter((.2, -.2, .98), (-.30, .45, 1), 1.9, 1.9, .13, .06, up=(1, 0, 0)), cutter((-.25, .25, -.1), (-1, 1.1, 0), 1.6, .5, .12, .05), cutter((0, 0, -.60), (.1, -.05, -1), 1.8, 1.8, .05, .08, up=(1, 0, 0))])
    chips(s, along((a, -a, -.6), (a, -a, .9), 5) + along((-.9, -a, -.55), (.7, -a, -.55), 4) + along((w[0], -a, w[2]), (w[1], -a, w[2]), 2) + along((w[0], -a, w[2]), (w[0], -a, w[3]), 2), (.04, .10))
    remat(s, lambda q: TILE if q.material_index == WALL and (q.normal.y < -.95 and q.center.y < -a + .01 or q.normal.x > .95 and q.center.x > a - .01) else None); P = [solo(s)]; F = []
    for x in (w[0] + .02, (w[0] + w[1]) / 2, w[1] - .02): F.append(box((x, 0, (w[2] + w[3]) / 2), (.035, .05, w[3] - w[2]), FRAME))
    F += [box(((w[0] + w[1]) / 2, 0, w[2] + .02), (w[1] - w[0], .06, .04), FRAME)]
    for o in F: bevel(o, .004, 1)
    G = []; shards(G, w[0] + .04, (w[0] + w[1]) / 2 - .02, w[2] + .04, w[3] - .15, 0, .8, .7); shards(G, (w[0] + w[1]) / 2 + .02, w[1] - .04, w[2] + .04, w[3] - .15, 0, .55, .5); move(G, (math.pi / 2, 0, 0))
    move(F + G, loc=(0, -a + .07, 0)); P += F + G; P.append(box((-.06, -a - .035, w[2] - .03), (.84, .10, .05), CONC))
    for x in np.linspace(-.7, .6, 6): P.append(rebar((x, -a + .1, .78), (rnd(-.2, .2), rnd(-.1, .3), 1), rnd(.25, .5), rnd(.4, 1.3)))
    for y in np.linspace(-.4, .55, 4): P.append(rebar((a - .1, y, .70), (rnd(-.3, .1), rnd(-.2, .2), 1), rnd(.2, .45), rnd(.4, 1.3)))
    for k in range(6): q = -.55 + k * .2; P.append(rebar((q * .6 + .1, q * .6 - .05, -.02), (-1, 1.1, rnd(-.2, .2)), rnd(.25, .5), rnd(.4, 1.4)))
    P.append(tube([(.52, -.45, -.5), (.52, -.45, .55), (.48, -.42, .78)], .035, PLAST, 8)); move(P, (-.10, .07, .0), (0, 0, -.10)); crumbs(P, 12, .5, 1.25, -.61); P.append(rock(.42, 10, 2, .1, c=(-.40, .45, -.38), sq=(1, .8, .6))); done(P, 'bloco1', 1.45)


def bloco2():                                                            # trecho de viga com a armadura à mostra
    s = box((0, 0, 0), (3.0, .46, .72), CONC); cut(s, box((0, .10, .30), (3.0, 1.15, .16), CONC), 'UNION')
    cut(s, [cutter((.86, 0, 0), (1, .1, .22), .9, .7, .13, .05), cutter((-.84, 0, 0), (-1, .16, -.25), .9, .7, .13, .05), cutter((0, .58, .3), (.12, 1, .1), 1.6, .3, .09, .05), cutter((.1, -.38, .3), (-.1, -1, .1), 1.6, .13, .05, .05)])
    chips(s, along((-.8, -.23, -.36), (.8, -.23, -.36), 7) + along((-.8, .23, -.36), (.8, .23, -.36), 5) + along((-.8, -.35, .38), (.8, -.3, .38), 4), (.05, .13)); P = [solo(s)]
    for y in (-.17, 0, .17):
        for z in (-.29, .30): P += [rebar((.70, y, z), (1, rnd(-.1, .1), rnd(-.1, .1)), rnd(.42, .62), rnd(.2, .9), .017), rebar((-.70, y, z), (-1, rnd(-.1, .1), rnd(-.1, .1)), rnd(.42, .62), rnd(.2, .9), .017)]
    for x in (1.0, 1.13, -.98, -1.10): q = rnd(-.05, .05); P.append(tube([(x + q, -.19, -.31), (x, .19, -.31), (x - q, .20, .32), (x, -.19, .32), (x + q, -.19, -.29)], .009, RUST, 5))
    for k in range(6): P.append(rebar((rnd(-.7, .7), .5, .30), (rnd(-.2, .2), 1, rnd(-.2, .2)), rnd(.2, .4), rnd(.3, 1.2)))
    move(P, (.16, -.20, .35), (0, 0, .0)); move(P, loc=(0, 0, -.60 - min(q.co.z for q in s.data.vertices)))
    for c, r in (((-.75, -.62, -.36), .36), ((.55, .75, -.36), .38), ((.85, -.55, -.42), .30), ((-.4, .85, -.40), .30), ((.1, -.72, -.42), .28)): P.append(rock(r, 10, 2, .1, c=c, sq=(1, .85, .75)))
    crumbs(P, 14, .5, 1.3, -.61); done(P, 'bloco2', 1.45)


def bloco3():                                                            # monte de pedaços, tijolos e ferros
    P = []
    for c, r, q in (((-.40, -.25, -.12), .62, (1, .8, .62)), ((.46, .12, -.10), .60, (1, .72, .70)), ((-.05, .62, -.25), .48, (1, .8, .7)), ((.05, .05, .42), .52, (1, .85, .5)), ((.40, -.68, -.32), .40, (1, .8, .7)), ((-.85, .35, -.35), .36, (1, .9, .7)), ((.95, .45, -.38), .32, (1, .8, .7)), ((-.5, -.85, -.40), .30, (1, .8, .7))): P.append(rock(r, 11, 3, .12, c=c, sq=q, nflat=2))
    s = box((0, 0, 0), (1.5, 1.2, .13), WALL); cut(s, [cutter((.55, 0, 0), (1, .2, 0), .9, .2, .08, .05), cutter((-.52, 0, 0), (-1, .3, 0), .9, .2, .08, .05), cutter((0, .42, 0), (.2, 1, 0), .9, .2, .08, .05)]); remat(s, lambda q: TILE if q.normal.z > .9 and q.material_index == WALL else None); move([s], (.55, -.35, .6), (-.35, -.35, .36)); P.append(s)
    for _ in range(12): a, d = rnd(0, 6.28), rnd(.3, 1.2); b = box((0, 0, 0), (.21, .10, .06), BRICK); cut(b, chip((.1, .05, .03), rnd(.03, .07), BRICK)); move([b], (rnd(-.5, .5), rnd(-.5, .5), rnd(0, 6)), (math.cos(a) * d, math.sin(a) * d, -.56 + max(0, .75 - d) * .9)); P.append(b)
    for _ in range(9): a = rnd(0, 6.28); P.append(rebar((math.cos(a) * .3, math.sin(a) * .3, rnd(-.2, .4)), (math.cos(a), math.sin(a), rnd(.0, .9)), rnd(.6, .95), rnd(.5, 1.6), .015))
    P.append(tube([(-1.1, -.5, -.45), (-.3, -.62, .1), (.55, -.35, .72)], .03, METAL, 8)); crumbs(P, 18, .5, 1.35, -.61); done(P, 'bloco3', 1.45)


# --- placas de fachada ------------------------------------------------------------------------------
def window(P, x0, x1, y0, y1, z, tw=.0, div=2, keep_=.7, mx=.45, seg=7):
    F = [box((x, (y0 + y1) / 2, 0), (.05, y1 - y0, .07), FRAME) for x in np.linspace(x0 + .025, x1 - .025, div + 1)] + [box(((x0 + x1) / 2, y, 0), (x1 - x0, .05, .07), FRAME) for y in (y0 + .025, y1 - .025)] + ([box(((x0 + x1) / 2, y0 + (y1 - y0) * .38, 0), (x1 - x0, .035, .05), FRAME)] if y1 - y0 > 1 else [])
    for i, o in enumerate(F):                                             # subdivide para poder entortar
        bm = bmesh.new(); bm.from_mesh(o.data); bmesh.ops.subdivide_edges(bm, edges=[e for e in bm.edges if e.calc_length() > .5], cuts=seg, use_grid_fill=True); bm.to_mesh(o.data); bm.free()
    G = []
    for a, b in zip(np.linspace(x0, x1, div + 1)[:-1], np.linspace(x0, x1, div + 1)[1:]): shards(G, a + .04, b - .02, y0 + .05, y1 - .05, 0, keep_, mx)
    c = V(((x0 + x1) / 2, (y0 + y1) / 2, 0)); k = rnd(0, 9)
    def f(q): d = q - c; h = tw * (nz((q.x * .6, q.y * .6, k), 1.0) * 1.6 + d.x * d.y * .35); return V((q.x + tw * .25 * nz((q.y, k, 0), 1.2), q.y + tw * .25 * nz((q.x, 0, k), 1.2), z + q.z + max(-.05, h)))
    P += [warp(o, f) for o in F + G]


def panel(poly, t=.21, mat=WALL, zt=.02):
    s = prism([(-3.4, -2.3), (3.4, -2.3), (3.4, 2.3), (-3.4, 2.3)], 'Z', zt - t, zt, mat); n = len(poly); return s, [(V(((poly[i][0] + poly[(i + 1) % n][0]) / 2, (poly[i][1] + poly[(i + 1) % n][1]) / 2, zt - t / 2)), V((poly[(i + 1) % n][1] - poly[i][1], poly[i][0] - poly[(i + 1) % n][0], rnd(-.15, .15) * 2)), math.hypot(poly[(i + 1) % n][0] - poly[i][0], poly[(i + 1) % n][1] - poly[i][1])) for i in range(n)]


def broken(poly, holes, t=.21, zt=.02, res=.075, amp=.09, mat=WALL, face=TILE, bars=True):
    s, sd = panel(poly, t, mat, zt); P = [s]; cut(s, [box(((a + b) / 2, (c + d) / 2, zt - t / 2), (b - a, d - c, 1), mat) for a, b, c, d in holes]); cut(s, [cutter(p, n, 5.5, .28, amp, res) for p, n, L in sd])
    chips(s, [p for a, b, c, d in holes for p in along((a, c, zt), (b, c, zt), 2) + along((a, c, zt), (a, d, zt), 2) + along((b, c, zt), (b, d, zt), 1)] + [(p.x + rnd(-.3, .3), p.y + rnd(-.3, .3), zt) for p, n, L in sd], (.05, .13)); remat(s, lambda q: face if q.material_index == mat and q.normal.z > .9 else None); solo(s)
    if bars:
        for p, n, L in sd:
            n = V((n.x, n.y, 0)).normalized(); e = V((-n.y, n.x, 0))
            for k in range(int(L / .28)): q = p + e * rnd(-.46, .46) * L - n * .1; P.append(rebar((q.x, q.y, zt - t * .5 + rnd(-.03, .03)), (n.x, n.y, rnd(-.05, .5)), rnd(.2, .42), rnd(.2, 1.2), .013)) if R.random() < .75 else None
    return P


def scatter(P, n, ex, ey, z=-.20, r=(.05, .16)):
    for _ in range(n): q = rnd(*r); P.append(rock(q, 8, 0, .1, FRAT, R.choice((CONC, WALL, TILE)), 1, (1, rnd(.6, 1), rnd(.4, .8)), (rnd(-ex, ex), rnd(-ey, ey), z + q * .4)))


def placa0():                                                            # fachada com duas janelas
    H = [(-1.95, -.55, -.80, .75), (.30, 1.75, -.80, .75)]; P = broken([(-2.55, -1.45), (.6, -1.55), (2.45, -1.25), (2.62, .35), (2.2, 1.42), (-.4, 1.55), (-2.4, 1.28), (-2.68, -.2)], H)
    window(P, *H[0], -.05, .16, 2, .8, .5); window(P, *H[1], -.02, .45, 2, .45, .4)
    for a, b, c, d in H: P.append(bevel(box(((a + b) / 2, c - .06, .05), (b - a + .16, .13, .09), CONC), .01, 1))
    P.append(tube([(-.25, -1.35, .06), (-.24, -.2, .07), (-.10, .6, .12), (.05, 1.3, .30)], .035, PLAST, 8)); scatter(P, 22, 2.6, 1.5); done(P, 'placa0')


def placa1():                                                            # janela, ar-condicionado arrancado e resto de letreiro
    H = [(-.55, 1.15, -.60, .85)]; P = broken([(-2.5, -1.2), (-.9, -1.55), (1.3, -1.4), (2.55, -1.05), (2.3, .7), (1.2, 1.5), (-1.3, 1.45), (-2.35, .75)], H, face=WALL); window(P, *H[0], -.03, .35, 3, .6, .45)
    A = [bevel(box((0, 0, 0), (.80, .56, .30), PLAST), .02, 2)]; cut(A[0], cyl((-.12, 0, .10), (-.12, 0, .3), .215, DARK, 28)); A += [revolve((-.12, 0, .14), (0, 0, 1), [(r, 0), (r + .008, .004), (r + .008, .012), (r, .012)], 24, DARK, caps=False) for r in (.05, .10, .15, .20)] + [box((-.12, 0, .148), (.42, .012, .008), DARK, rot=(0, 0, a)) for a in (.3, 1.35, 2.4)] + [revolve((-.12, 0, .06), (0, 0, 1), [(0, 0), (.05, 0), (.05, .05), (0, .06)], 12, METAL)]
    for k in range(4): a = k * math.pi / 2; A.append(prism([(.04, -.05), (.19, -.08), (.20, .05), (.05, .04)], 'Z', .085, .092, METAL)); A[-1].data.transform(Matrix.Translation((-.12, 0, 0)) @ Matrix.Rotation(a, 4, 'Z') @ Matrix.Rotation(.3, 4, 'X'))
    A += [box((.28, y, .152), (.16, .012, .006), DARK) for y in np.linspace(-.2, .2, 9)]; move(A, (.30, -.38, .5), (-1.45, .25, .24)); P += A
    P += [tube([(-1.15, .1, .2), (-.95, -.15, .12), (-1.0, -.5, .06), (-1.25, -1.0, .05), (-1.2, -1.42, .10)], .022, PLAST, 7), tube([(-1.12, .16, .2), (-.85, -.1, .16), (-.92, -.5, .10), (-1.1, -.95, .06)], .013, DARK, 6)]
    for y in (.05, .48): P.append(tube([(-1.85, y, .05), (-1.05, y + .05, .07), (-1.02, y + .06, .28)], .016, RUST, 5))
    B_ = [box((0, 0, 0), (.62, 1.7, .16), METAL), box((0, 0, .084), (.54, 1.6, .012), PLAST)]; cut(B_[0], cutter((0, .55, 0), (.3, 1, .2), .6, .3, .08, .05, METAL)); cut(B_[1], cutter((0, .42, 0), (-.4, 1, 0), .6, .3, .10, .04, PLAST)); move(B_, (.05, .16, -.30), (1.80, -.05, .16)); P += B_
    scatter(P, 20, 2.5, 1.4); done(P, 'placa1')


def placa2():                                                            # pele de vidro: montantes de alumínio tortos sobre a borda da laje
    P = broken([(-2.6, -.95), (-.5, -1.5), (1.9, -1.45), (2.6, -.6), (2.5, -.15), (.4, .05), (-2.5, .12)], [], face=CONC, mat=CONC, t=.23); k = 3.; M = []
    bend = lambda q: V((q.x + .10 * nz((q.y, k, 0), .8), q.y, q.z + .10 + .16 * max(0, q.y + .3) ** 1.2 * (.6 + nz((q.x * .5, k, 1), 1.0)) + .10 * nz((q.x * .6, q.y * .7, k), 1.0)))
    def bar(c, s): o = box(c, s, FRAME); bm = bmesh.new(); bm.from_mesh(o.data); bmesh.ops.subdivide_edges(bm, edges=[e for e in bm.edges if e.calc_length() > .5], cuts=9, use_grid_fill=True); bm.to_mesh(o.data); bm.free(); return o
    xs = np.linspace(-2.45, 2.45, 5); ys = (-.55, .55, 1.58)
    for x in xs: L = rnd(1.75, 2.25); M.append(bar((x, -.65 + L / 2, .06), (.06, L, .12)))
    for y in ys: M.append(bar((0, y, .08), (4.96, .055, .08)))
    for i in range(4):
        for j in range(2): shards(M, xs[i] + .03, xs[i + 1] - .03, ys[j] + .03, ys[j + 1] - .03, .09, .8, rnd(.25, .75))
        if i in (0, 2): o = box(((xs[i] + xs[i + 1]) / 2, 0.02, .085), (xs[1] - xs[0] - .08, 1.04, .02), METAL); bm = bmesh.new(); bm.from_mesh(o.data); bmesh.ops.subdivide_edges(bm, edges=[e for e in bm.edges if e.calc_length() > .5], cuts=5, use_grid_fill=True); bm.to_mesh(o.data); bm.free(); M.append(o)
    P += [warp(o, bend) for o in M]; scatter(P, 24, 2.5, 1.4); P += [rock(rnd(.2, .34), 10, 2, .1, c=(rnd(-2, 2), rnd(-1.2, -.3), .02), sq=(1, .8, .6)) for _ in range(4)]; done(P, 'placa2')


# --- lajes de asfalto ---------------------------------------------------------------------------------
def laje(name, poly, line=None, split=None, curl=.05):
    T, Z0 = .14, -.24; P = []; n = len(poly); k = rnd(0, 30); s = box((0, 0, (T + Z0) / 2 - .04), (3.6, 3.6, T - Z0 + .08), ASPH)
    cut(s, cutter((0, 0, Z0 + .05), (0, 0, -1), 2.2, 2.2, .10, .085, SOIL, up=(1, 0, 0), depth=.6)); C = []
    for i in range(n): a, b = V((*poly[i], 0)), V((*poly[(i + 1) % n], 0)); d = b - a; C.append(cutter(((a.x + b.x) / 2, (a.y + b.y) / 2, -.05), (d.y, -d.x, rnd(-.30, -.05) * d.length), 2.2, .42, .10, .042, ASFR, depth=2.))
    cut(s, C); pcs = [s]
    if split:                                                             # rachada em duas, com degrau
        q = s.data.copy(); o = bpy.data.objects.new('m', q); bpy.context.collection.objects.link(o); st = R.getstate(); cut(s, cutter((0, 0, -.05), split, 2.4, .45, .10, .042, ASFR)); R.setstate(st); cut(o, cutter((0, 0, -.05), [-x for x in split], 2.4, .45, .10, .042, ASFR)); move([o], (.10, -.13, .03), (split[0] * .09, split[1] * .09, .07)); pcs.append(o)
    for o in pcs:
        solo(o); chips(o, [(x * .97 + rnd(-.1, .1), y * .97 + rnd(-.1, .1), T) for x, y in poly] if not split else [], (.05, .12), ASFR)
        if line:
            bm = bmesh.new(); bm.from_mesh(o.data)
            for x in line: bmesh.ops.bisect_plane(bm, geom=bm.verts[:] + bm.edges[:] + bm.faces[:], plane_co=(x, 0, 0), plane_no=(1, .12, 0))
            bm.to_mesh(o.data); bm.free()
        def mt(q):
            c = q.center; h = c.z + .05 * nz(c, 4., k)
            if q.material_index == ASPH and q.normal.z > .8: return LINE if line and line[0] < c.x + .12 * c.y < line[1] else ASPH
            if q.material_index == SOIL or q.normal.z < -.85: return SOIL
            return ASFR if h > T - .115 else BRITA if h > T - .27 else SOIL
        remat(o, mt); bm = bmesh.new(); bm.from_mesh(o.data); bmesh.ops.triangulate(bm, faces=[f for f in bm.faces if len(f.verts) > 4]); bmesh.ops.subdivide_edges(bm, edges=[e for e in bm.edges if e.calc_length() > .45], cuts=2); bmesh.ops.triangulate(bm, faces=bm.faces[:]); bm.to_mesh(o.data); bm.free()
        warp(o, lambda q: V((q.x, q.y, q.z + curl * ((q.x ** 2 + q.y ** 2) * .5 - .3) + .02 * nz((q.x, q.y, k), 1.2)))); P.append(o)
    for _ in range(16): a, d, q = rnd(0, 6.28), rnd(.7, 1.15), rnd(.035, .10); m = R.choice((ASFR, BRITA, BRITA, SOIL)); P.append(rock(q, 8, 0, .1, m, m, 0, (1, .8, .8), (math.cos(a) * d, math.sin(a) * d, -.24 + q * .5)))
    done(P, name)


# --- detritos (meia extensão ~1, 80 a 250 triângulos) ------------------------------------------------------
def small():
    for i, q in enumerate(((1, .78, .62), (1, .62, .5), (1, .9, .34))): P = [rock(1, 12, 1, .13, nflat=2, sq=q, rot=Euler((0, 0, 0)))]; P += [rebar((.3, .1, 0), (.8, .3, .2), .9, 1.1, .045, 3)] if i == 1 else []; done(P, f'det0_{i}')
    s = prism([(-.16, -.20), (.16, -.20), (.16, -.15), (.03, -.13), (.03, .13), (.16, .15), (.16, .20), (-.16, .20), (-.16, .15), (-.03, .13), (-.03, -.13), (-.16, -.15)], 'X', -1, 1, RUST); bm = bmesh.new(); bm.from_mesh(s.data)
    for x in (-.6, -.25, .1, .45, .75): bmesh.ops.bisect_plane(bm, geom=bm.verts[:] + bm.edges[:] + bm.faces[:], plane_co=(x, 0, 0), plane_no=(1, 0, 0))
    bm.to_mesh(s.data); bm.free()
    def tw(q): a = q.x * .9; c, d = math.cos(a), math.sin(a); return V((q.x, q.y * c - q.z * d + .30 * q.x * q.x - .1, q.y * d + q.z * c + .12 * math.sin(q.x * 3)))
    done([warp(s, tw)], 'det1_0'); done([tube([(x, .35 * math.sin(x * 2.4 + j) + .12 * (j - 1), .28 * math.sin(x * 3.1 + j * 2)) for x in np.linspace(-1 + .15 * j, 1 - .1 * j, 8)], .034, RUST, 5) for j in range(3)], 'det1_1')
    v = []; f = []; nx, ny = 12, 4                                         # telha ondulada amassada, com verso
    for sd in (0, 1):
        for i in range(nx + 1):
            for j in range(ny + 1): x, y = 2 * i / nx - 1, (2 * j / ny - 1) * .72; v.append((x + .08 * nz((y, 0, 3), 2), y + .10 * nz((x, 1, 0), 2) * abs(y), .06 * (i % 2) + .42 * x * x * (y + .3) + .22 * nz((x, y, 5), 1.1) - sd * .02))
    g = lambda s_, i, j: s_ * (nx + 1) * (ny + 1) + i * (ny + 1) + j
    for i in range(nx):
        for j in range(ny): f += [(g(0, i, j), g(0, i + 1, j), g(0, i + 1, j + 1), g(0, i, j + 1)), (g(1, i, j), g(1, i, j + 1), g(1, i + 1, j + 1), g(1, i + 1, j))]
    done([obj('chapa', v, f, METAL)], 'det2_0', smooth=50); P = []; window(P, -.95, .95, -.6, .6, 0, .5, 1, .5, .5, 3); done(P, 'det2_1')
    for i, q in enumerate(([(-.9, -.5), (.2, -.75), (.95, -.1), (.35, .6), (-.3, .45)], [(-.8, -.3), (.95, -.45), (.1, .8)])):
        n = len(q); t = .035; v = [(x, y, z) for z, k in ((-t, .97), (-t * .4, 1), (t * .4, 1), (t, .97)) for x, y in [(a * k, b * k) for a, b in q]]; f = [tuple(range(n))[::-1], tuple(range(3 * n, 4 * n))] + [(l * n + a, l * n + (a + 1) % n, (l + 1) * n + (a + 1) % n, (l + 1) * n + a) for l in range(3) for a in range(n)]; done([obj('caco', v, f, GLASS)], f'det3_{i}')
    P = [rock(1, 11, 1, .13, ASFR, ASPH, 1, (1, .8, .45), rot=Euler((0, 0, 0)))]; remat(P[0], lambda q: BRITA if q.material_index == ASFR and q.center.z < -.12 else None); done(P, 'det4_0'); done([rock(1, 14, 1, .20, SOIL, SOIL, 0, (1, .85, .7))], 'det4_1')


bloco0(); bloco1(); bloco2(); bloco3(); placa0(); placa1(); placa2()
laje('laje0', [(-1.15, -.75), (.1, -1.1), (1.1, -.7), (1.2, .45), (.35, 1.05), (-.85, .85)])
laje('laje1', [(-1.2, -.5), (-.35, -1.05), (.95, -.9), (1.15, .25), (.7, .95), (-.7, 1.05)], (-.16, .16), None, .07)
laje('laje2', [(-1.05, -.9), (.7, -1.05), (1.25, -.05), (.8, .9), (-.45, 1.1), (-1.2, .3)], None, (1, .35, .05), .04)
small()
for o in OUT_:
    o.data.calc_loop_triangles(); c = np.array([q.co for q in o.data.vertices]); print(f'[export] {o.name}: {len(o.data.loop_triangles)} tri, min {c.min(0).round(2)}, max {c.max(0).round(2)}, raio {np.linalg.norm(c, axis=1).max():.2f}')
if '--sem-ao' not in sys.argv: bake_ao([o for o in OUT_ if o.name[:3] != 'det'], .8, 32); bake_ao([o for o in OUT_ if o.name[:3] == 'det'], .8, 24)
bake_edge(OUT_); export(OUT_, 'entulho.bin')
fl = [o for o in OUT_]; x = 0; S = []
for o in OUT_:
    big = o.name.startswith('placa'); det = o.name.startswith('det'); y = 0 if o.name.startswith('bloco') else 6 if big else 12 if o.name.startswith('laje') else 17; k = {0: 3.4, 6: 6.4, 12: 3.2, 17: 2.5}[y]; i = sum(1 for q in S if q == y); S.append(y); o.location = (i * k, y, {0: .61, 6: .24, 12: .24, 17: 1}[y])
box((8, 8, -.05), (300, 300, .1), ASPH)
sel = [a for a in sys.argv if a in ('0', '1', '2', '3')]
for i, sh in enumerate(((((5.1, -6.4, 2.6), (5.1, 0, .5), 38)), ((6.4, -3.6, 5.6), (6.4, 6, 0), 36), ((3.2, 6.8, 3.0), (3.2, 12, .1), 40), ((12, 8.4, 4.6), (12, 17, .7), 26))):
    if not sel or str(i) in sel: preview(f'entulho{i}', [sh], res=(1700, 700), samples=24)
