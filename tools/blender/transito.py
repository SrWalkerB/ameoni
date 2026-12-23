"""Trânsito: sedã, táxi, kei van, furgão, caminhão e ônibus dos anos 80/90. Frente em +Y, centro na origem.

Cada veículo sai em três peças: `nome` (opaca), `nome_v` (vidros) e `nome_l` (versão leve para longe).
As rodas são peças à parte (`roda_*`, face externa em +X) e giram no jogo; as posições vão em `info`.
"""
import os, sys, random
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import *

PAINT, PAINT2, DARK, CHROME, RUBBER, RIM, GLASS, HEAD, TAIL, AMBER, PLATE, INTER, FIG, SIGN, ALU, LUZ = range(16)
reset({PAINT: (.62, .10, .09, 0, .3, 0), PAINT2: (.80, .80, .78, 0, .35, 0), DARK: (.02, .02, .022, 0, .6, 0), CHROME: (.7, .7, .72, 1, .15, 0), RUBBER: (.02, .02, .02, 0, .85, 0),
       RIM: (.5, .5, .52, 1, .3, 0), GLASS: (.02, .03, .035, 0, .05, 0), HEAD: (1, .95, .8, 0, .3, 3), TAIL: (.8, .02, .02, 0, .3, 1.5), AMBER: (1, .35, .02, 0, .3, 1), PLATE: (.8, .82, .78, 0, .5, 0),
       INTER: (.10, .09, .09, 0, .9, 0), FIG: (.16, .13, .12, 0, .9, 0), SIGN: (1, .8, .3, 0, .4, 2), ALU: (.62, .64, .66, .5, .4, 0), LUZ: (1, .96, .85, 0, .3, 3)})
R = random.Random(23)
OUT_, INFO = [], {}


# --- utilidades -------------------------------------------------------------------------------
def B(x0, x1, y0, y1, z0, z1, m, bv=0, seg=1):
    o = box(((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2), (abs(x1 - x0), abs(y1 - y0), abs(z1 - z0)), m)
    return bevel(o, bv, seg) if bv else o


def sweep(path, prof, mat=0, z=0., mats=None):
    """Varre um perfil fechado [(para fora, z)] por um caminho aberto [(x, y)] na horizontal."""
    P = [Vector((p[0], p[1])) for p in path]; v = []; f = []; fm = []; n = len(prof)
    for i, p in enumerate(P):
        a = (P[i] - P[i - 1]).normalized() if i else (P[1] - P[0]).normalized(); b = (P[i + 1] - P[i]).normalized() if i < len(P) - 1 else a
        na, nb = Vector((a.y, -a.x)), Vector((b.y, -b.x)); m = (na + nb).normalized(); m = m / max(.45, m.dot(na))
        v += [(p.x + m.x * d, p.y + m.y * d, z + h) for d, h in prof]
    for i in range(len(P) - 1):
        for k in range(n): f.append((i * n + k, i * n + (k + 1) % n, (i + 1) * n + (k + 1) % n, (i + 1) * n + k)); fm.append(mats[k] if mats else mat)
    f += [tuple(range(n)), tuple(range(len(v) - n, len(v)))]; fm += [mat, mat]
    return obj('varrido', v, f, mat, fm)


def fillet(p, r, n=5):
    P = [Vector(q) for q in p]; out = []
    for i, q in enumerate(P):
        a, b = (P[i - 1] - q), (P[(i + 1) % len(P)] - q); la, lb = a.length, b.length; a, b = a / la, b / lb; ang = math.acos(max(-1, min(1, a.dot(b)))); t = min(r / math.tan(ang / 2), la * .45, lb * .45); e = t * math.tan(ang / 2)
        c = q + (a + b).normalized() * (e / math.sin(ang / 2)); u, v = q + a * t - c, q + b * t - c; w = u.angle(v)
        for k in range(n + 1): f = k / n; d = (u * math.sin(w * (1 - f)) + v * math.sin(w * f)) / max(1e-6, math.sin(w)); out.append(tuple(c + d))
    return out


def arch(x, y, z, r, w=.02, m=DARK, a0=-.18, n=22, d=.03):
    """Friso do arco da roda."""
    return tube([(x, y + r * math.cos(a), z + r * math.sin(a)) for a in np.linspace(a0, math.pi - a0, n)], w, m, 6)


def person(P, x, y, z, k=1., drive=False, m=FIG):
    """Pessoa sentada, com o quadril em z."""
    P.append(revolve((x, y - .04, z), (0, -.16, 1), [(.10, 0), (.16 * k, .08), (.17 * k, .24), (.20 * k, .40), (.15 * k, .50), (.06, .55), (.055, .60)], 10, m))
    P.append(revolve((x, y - .135, z + .66), (0, 0, 1), [(0, -.12), (.07, -.09), (.095, -.01), (.09, .07), (.055, .125), (0, .14)], 10, m))
    if drive:
        for s in (-1, 1): P.append(tube([(x + s * .19 * k, y - .11, z + .42), (x + s * .25, y + .08, z + .24), (x + s * .13, y + .32, z + .30)], .042, m, 6))


def seat(P, x, y, z, w=.24, h=.62):
    P.append(prism(chaikin([(.24, z - .02), (.24, z + .11), (-.20, z + .09), (-.36, z + h), (-.46, z + h), (-.34, z - .02)], (.18,), True), 'X', x - w, x + w, INTER)); o = P[-1]
    for q in o.data.vertices: q.co.y += y
    bevel(o, .025, 1); P.append(B(x - w * .45, x + w * .45, y - .46, y - .37, z + h + .02, z + h + .17, INTER, .02))


class Car:
    """Carroceria: parte baixa por seções interpoladas e cabine por anéis horizontais, ambas ocas e com vãos reais."""
    def __init__(s, name, st, cab, round_=(.14, .25)):
        s.name, s.P, s.G, s.cuts, s.extra, s.st, s.c = name, [], [], [], lambda: [], st, cab; s.wheels = []; s.round = round_

    def col(s, i, y): return pchip([q[0] for q in s.st], [q[i] for q in s.st], y)

    def section(s, y):
        zb, xb, xs, zs, xw, zw, xh, zh, xf, zf, zc = [s.col(i, y) for i in range(1, 12)]
        return chaikin([(0, zb), (xb, zb), (xs, zs), (xw, zw), (xh, zh), (xf, zf), (0, zc)], s.round)

    def lower(s, n=26, m=PAINT):
        a, b = s.st[0][0], s.st[-1][0]; ys = sorted({round(float(y), 4) for y in [*[q[0] for q in s.st], *np.linspace(a, b, n)]}, reverse=True)
        o = loft([(y, s.section(y)) for y in ys], None, m, 'baixo'); zb = min(q[1] for q in s.st)
        for q in o.data.polygons:
            if q.normal.z < -.75: q.material_index = DARK
        return o

    def ring(s, t, off=0., k=1.):
        c = s.c; e = min(max(t, 0), 1); bow = math.sin(math.pi * e) * c.get('bow', .02); L = lambda a, b: a + (b - a) * t
        yf, yr, w = L(c['yf'][0], c['yf'][1]) + bow - off, L(c['yr'][0], c['yr'][1]) - bow * .7 + off, L(c['w'][0], c['w'][1]) + bow * .5 - off; r, q = c.get('rf', .22), c.get('rr', .16); pf = c.get('pf', .04)
        H = chaikin([(0, yf + pf), (w * .60, yf + pf * .6), (w - .02, yf - .02), (w, yf - r - .1), (w * 1.004, (yf + yr) / 2), (w, yr + q + .05), (w - .02, yr + .01), (w * .6, yr - .012), (0, yr - .015)], (.22, .25))
        ym = (yf + yr) / 2; return [(x * k, ym + (y - ym) * (1 - (1 - k) * min(1, w / ((yf - yr) / 2)))) for x, y in H]

    def dome(s, off, z0, mat, crown=True):
        a, b = s.c['z']; rc = s.c.get('crown', .035); lv = [(z, s.ring((z - a) / (b - a), off)) for z in [z0, *np.linspace(a, b, s.c.get('nz', 7))] if z == z0 or z > z0 + .01]
        for dz, k in ((.35, .985), (.62, .95), (.82, .88), (.95, .72), (1., .45)): lv.append((b + dz * rc, s.ring(1, off, k)))
        v = []; f = []; h = len(lv[0][1]); m = 2 * h - 2
        for z, r in lv: zz = z - (off if z > b - .01 else 0); v += [(x, y, zz) for x, y in r] + [(-x, y, zz) for x, y in r[-2:0:-1]]
        for i in range(len(lv) - 1): f += [(i * m + k, i * m + (k + 1) % m, (i + 1) * m + (k + 1) % m, (i + 1) * m + k) for k in range(m)]
        return obj('cabine', v, f + [tuple(range(m)), tuple(range(len(v) - m, len(v)))], mat)

    def line(s, key, z): a, b = s.c['z']; t = (z - a) / (b - a); return s.c[key][0] + (s.c[key][1] - s.c[key][0]) * t

    def windows(s, d=0.):
        """Aberturas: para-brisa, vidro traseiro e laterais. `side`: lista de (y da frente ou None, y de trás ou None)."""
        c = s.c; z0, z1 = c['win']; z0 += d; z1 -= d; out = []; wt = lambda z: s.line('w', z)
        def P_(p): return fillet(p, c.get('rad', .055) + (0 if d == 0 else -d * .6))
        for a, b in c['side']:
            A = (lambda z: s.line('yf', z) - c.get('ap', .13)) if a is None else (lambda z: a); B_ = (lambda z: s.line('yr', z) + c.get('cp', .16)) if b is None else (lambda z: b)
            q = P_([(A(z0) - d, z0), (A(z1) - d, z1), (B_(z1) + d, z1), (B_(z0) + d, z0)])
            for sx in (-1, 1): out.append(prism(q, 'X', sx * c['w'][1] * .55, sx * (c['w'][0] + .3), DARK))
        m, rz = c.get('wm', .10), c.get('rwin', (z0, z1)); ym = (c['yf'][1] + c['yr'][1]) / 2
        out.append(prism(P_([(-wt(z0) + m + d, z0), (wt(z0) - m - d, z0), (wt(z1) - m - d, z1), (-wt(z1) + m + d, z1)]), 'Y', min(c['yf']) - .28, max(c['yf']) + .4, DARK))
        if rz: a, b = rz[0] + d, rz[1] - d; out.append(prism(P_([(-wt(a) + m + .03 + d, a), (wt(a) - m - .03 - d, a), (wt(b) - m - .03 - d, b), (-wt(b) + m + .03 + d, b)]), 'Y', max(c['yr']) + .28, min(c['yr']) - .4, DARK))
        return out

    def build(s, wells, floor, gaps, bv=.008):
        """wells: [(y, raio da caixa, raio da roda, meia bitola)]."""
        P, c = s.P, s.c; low = s.lower(); zc = c['z'][0]
        cs = [cyl((sx * (tr - .30), y, wr), (sx * (tr + .5), y, wr), r, DARK, 40) for sx in (-1, 1) for y, r, wr, tr in wells]; H = s.ring(.02, .055)
        cs.append(prism(H + [(-x, y) for x, y in H[-2:0:-1]], 'Z', floor, zc + .3, INTER)); cut(low, cs + s.cuts); cut(low, gaps); P.append(bevel(low, bv, 2, 33))
        cab = s.dome(0, zc - .03, c.get('mat', PAINT)); cut(cab, s.dome(.035, zc - .08, INTER)); cut(cab, s.windows() + s.extra()); P.append(bevel(cab, .006, 1, 33))
        bor = s.dome(.008, zc - .02, DARK); cut(bor, s.dome(.026, zc - .08, DARK)); cut(bor, s.windows(.022) + s.extra()); P.append(bor)            # borracha dos vidros
        g = s.dome(.016, zc, GLASS); z1 = c['z'][1]; s.G.append(keep(g, lambda q: zc + .005 < q.calc_center_median().z < z1 - .002))
        for y, r, wr, tr in wells: s.wheels.append([tr, y, wr])

    def finish(s, wheel, lod=2200):
        body = join(s.P, s.name, 32); OUT_.append(body); g = join(s.G, s.name + '_v', 40); OUT_.append(g)
        def dup(o, n):
            q = o.data.copy(); c = bpy.data.objects.new('l', q); bpy.context.collection.objects.link(c); m = c.modifiers.new('d', 'DECIMATE'); c.data.calc_loop_triangles(); m.ratio = min(1, n / max(1, len(c.data.loop_triangles))); m.use_collapse_triangulate = True; return apply(c)
        L = [dup(body, lod), dup(g, 260)]
        for tr, y, r in s.wheels:
            for sx in (-1, 1): L.append(revolve((sx * tr, y, r), (sx, 0, 0), [(r, -.20), (r, .0), (r * .64, .005), (0, -.02)], 12, RUBBER, [RUBBER, RUBBER, RIM]))
        OUT_.append(join(L, s.name + '_l', 40)); INFO[s.name] = dict(wheel=wheel, wheels=s.wheels)


def plate(P, y, z, s, w=.33, h=.165): P.append(B(-w / 2, w / 2, y, y + s * .012, z - h / 2, z + h / 2, PLATE)); P.append(B(-w / 2 - .02, w / 2 + .02, y - s * .02, y, z - h / 2 - .02, z + h / 2 + .02, DARK))


def lamp(P, C, x0, x1, y, z0, z1, m, s=1, depth=.05, rim=CHROME, div=0):
    """Farol ou lanterna: rebaixo no corpo, moldura e bloco com relevo."""
    C.append(B(x0 - .012, x1 + .012, y - s * depth, y + s * .3, z0 - .012, z1 + .012, DARK))
    if rim is not None: P.append(cut(B(x0 - .014, x1 + .014, y - s * depth, y + s * .004, z0 - .014, z1 + .014, rim), B(x0 + .006, x1 - .006, y - s * .3, y + s * .3, z0 + .006, z1 - .006, rim)))
    P.append(B(x0 + .004, x1 - .004, y - s * depth, y - s * .006, z0 + .004, z1 - .004, m, .006))
    for k in range(1, div + 1): x = x0 + (x1 - x0) * k / (div + 1); P.append(B(x - .005, x + .005, y - s * depth, y - s * .001, z0, z1, DARK))


def mir(P, *obs): P.extend(obs); P.extend(mirror_x(list(obs)))


def wiper(P, c, x, y, L, side=1):
    z = c.c['win'][0] - .02; yf = c.line('yf', z); P.append(tube([(x, yf + .03, z), (x - side * L * .35, c.line('yf', z + .06) + .035, z + .06), (x - side * L, c.line('yf', z + .10) + .035, z + .10)], .008, DARK, 5)); P.append(cyl((x, yf + .02, z - .03), (x, yf + .035, z + .01), .018, DARK, 8))


# --- rodas --------------------------------------------------------------------------------------
def tire(r, w, ri, n=36):
    h = w / 2; g = .010; pr = [(ri, -h * .86), (ri + (r - ri) * .55, -h - .004), (r - .03, -h + .004), (r - .006, -h * .80)]
    for k in (-.46, 0, .46): pr += [(r, h * k - h * .16), (r - g, h * k - h * .13), (r - g, h * k + h * .13), (r, h * k + h * .16)] if k == 0 else [(r, h * k - h * .10), (r - g, h * k - h * .07), (r - g, h * k + h * .07), (r, h * k + h * .10)]
    return revolve((0, 0, 0), (1, 0, 0), pr + [(r - .006, h * .80), (r - .03, h - .004), (ri + (r - ri) * .62, h + .005), (ri + (r - ri) * .55, h + .005), (ri + .008, h * .92), (ri, h * .86)], n, RUBBER, caps=False)


def wheel(name, r, w, ri, kind):
    P = [tire(r, w, ri, 44 if kind == 'cam' else 36)]; h = w / 2
    P.append(revolve((0, 0, 0), (1, 0, 0), [(ri + .004, -h * .8), (ri - .02, -h * .7), (ri - .03, h * .55), (ri - .012, h * .80), (ri + .010, h * .90), (ri + .002, h * .93)], 36, RIM, caps=False)); disc = h * .20
    if kind == 'liga':
        P.append(revolve((-.02, 0, 0), (1, 0, 0), [(ri * .78, -.012), (ri * .78, .012), (.06, .012), (.06, .03), (0, .03)], 30, CHROME)); P.append(revolve((disc, 0, 0), (1, 0, 0), [(.075, -.04), (.078, .012), (.050, .034), (.030, .040), (0, .041)], 20, RIM, [RIM, RIM, DARK, CHROME]))
        for k in range(8):
            a = 2 * math.pi * k / 8; o = prism([(.05, -.030), (ri * .60, -.022), (ri - .012, -.036), (ri - .012, .036), (ri * .60, .022), (.05, .030)], 'Z', 0, .035, RIM, .86, (ri * .5, 0)); o.data.transform(Matrix.Translation((disc - .012, 0, 0)) @ Matrix.Rotation(a, 4, 'X') @ Matrix.Rotation(math.pi / 2, 4, 'Y') @ Matrix.Scale(-1, 4, (1, 0, 0))); P.append(bevel(o, .005, 1))
        for k in range(5): a = 2 * math.pi * (k + .5) / 5; P.append(cyl((disc, .055 * math.cos(a), .055 * math.sin(a)), (disc + .026, .055 * math.cos(a), .055 * math.sin(a)), .009, CHROME, 6))
    elif kind == 'aco':                                                   # roda de ferro com calota cromada
        P.append(revolve((0, 0, 0), (1, 0, 0), [(ri - .02, h * .25), (ri * .86, h * .10), (ri * .70, h * .42), (ri * .46, h * .52), (ri * .42, h * .34), (0, h * .34)], 32, RIM)); P.append(revolve((0, 0, 0), (1, 0, 0), [(ri * .42, h * .34), (ri * .40, h * .58), (ri * .28, h * .74), (0, h * .80)], 24, CHROME))
        for k in range(10): a = 2 * math.pi * k / 10; c, q = math.cos(a), math.sin(a); P.append(revolve((h * .29, ri * .775 * c, ri * .775 * q), (1, -.75 * c, -.75 * q), [(.024, -.002), (.024, .008), (0, .008)], 8, DARK))
    else:                                                                 # roda de caminhão: aro fundo, furos e porcas
        P.append(revolve((0, 0, 0), (1, 0, 0), [(ri - .03, -h * .1), (ri * .90, -h * .05), (ri * .74, h * .46), (ri * .52, h * .52), (ri * .50, h * .52), (0, h * .52)], 36, RIM)); P.append(revolve((0, 0, 0), (1, 0, 0), [(ri * .36, h * .5), (ri * .34, h * 1.0), (ri * .24, h * 1.12), (0, h * 1.14)], 20, CHROME))
        for k in range(8): a = 2 * math.pi * k / 8; c, q = math.cos(a), math.sin(a); P.append(revolve((h * .22, ri * .82 * c, ri * .82 * q), (1, -.6 * c, -.6 * q), [(.040, -.004), (.040, .010), (0, .010)], 10, DARK))
        for k in range(10): a = 2 * math.pi * (k + .5) / 10; c, q = math.cos(a), math.sin(a); P.append(revolve((h * .50, ri * .60 * c, ri * .60 * q), (1, 0, 0), [(.019, 0), (.019, .025), (.012, .05), (0, .05)], 6, CHROME))
    o = join(P, name, 32); OUT_.append(o); return o


wheel('roda_liga', .325, .20, .205, 'liga'); wheel('roda_aco', .325, .185, .195, 'aco'); wheel('roda_kei', .275, .15, .165, 'aco'); wheel('roda_cam', .50, .27, .30, 'cam')


# --- sedã e táxi ----------------------------------------------------------------------------------
#      y      zb   xb   xs   zs    xw    zw   xh    zh    xf    zf    zc
SEDA = [(2.235, .40, .70, .79, .44, .835, .58, .815, .745, .75, .785, .795), (2.17, .33, .74, .83, .38, .875, .58, .855, .785, .78, .828, .842), (1.92, .26, .78, .865, .32, .900, .58, .880, .835, .80, .876, .894), (1.38, .23, .80, .88, .29, .912, .58, .892, .865, .815, .905, .926),
        (.86, .22, .80, .885, .28, .916, .58, .897, .880, .82, .918, .944), (-1.25, .22, .80, .885, .28, .916, .58, .897, .900, .82, .936, .950), (-1.90, .28, .78, .87, .34, .905, .58, .885, .902, .80, .938, .950), (-2.17, .34, .74, .835, .40, .875, .58, .855, .880, .775, .918, .930), (-2.235, .40, .70, .80, .44, .845, .58, .825, .845, .75, .885, .895)]


def sedan(name, taxi):
    c = Car(name, SEDA, dict(yf=(.93, .20), yr=(-1.56, -1.02), w=(.795, .635), z=(.915, 1.365), win=(.955, 1.325), side=[(None, -.27), (-.35, None)], ap=.12, cp=.20, crown=.045, bow=.018)); P, C = c.P, c.cuts
    for a, b in ((.40, .575), (.60, .775)): lamp(P, C, a, b, 2.235, .585, .725, HEAD); lamp(P, C, -b, -a, 2.235, .585, .725, HEAD)
    for s in (-1, 1):                                                     # pisca no canto e lanternas em bloco
        P.append(B(s * .800, s * .858, 2.09, 2.218, .59, .72, AMBER, .008)); C.append(B(s * .79, s * .95, 2.075, 2.4, .578, .732, DARK))
        lamp(P, C, min(s * .38, s * .60), max(s * .38, s * .60), -2.235, .655, .835, TAIL, -1, .045, DARK, 1); lamp(P, C, min(s * .62, s * .785), max(s * .62, s * .785), -2.235, .655, .835, AMBER if not taxi else TAIL, -1, .045, DARK); P.append(B(s * .40, s * .58, -2.236, -2.20, .60, .645, LUZ, .004))
    C.append(B(-.375, .375, 2.17, 2.5, .575, .735, DARK)); P.append(B(-.37, .37, 2.165, 2.18, .58, .73, DARK))      # grade
    for k in range(7): z = .592 + k * .0215; P.append(B(-.37, .37, 2.185, 2.232, z, z + .008, CHROME))
    for k in range(-3, 4): P.append(B(k * .105 - .003, k * .105 + .003, 2.18, 2.224, .58, .73, CHROME))
    P.append(cut(B(-.392, .392, 2.19, 2.245, .562, .750, CHROME, .006), B(-.372, .372, 2.0, 2.4, .578, .734, CHROME))); P.append(revolve((0, 2.236, .656), (0, 1, 0), [(.030, 0), (.030, .008), (.022, .012), (0, .012)], 16, CHROME))
    C.append(B(-.36, .36, -2.6, -2.215, .655, .835, DARK)); plate(P, -2.222, .745, -1); P.append(B(-.12, .12, -2.236, -2.205, .838, .850, CHROME)); plate(P, 2.318, .455, 1)
    bp = [(-.905, 1.80), (-.925, 2.02), (-.885, 2.19), (-.76, 2.262), (-.40, 2.292), (0, 2.300), (.40, 2.292), (.76, 2.262), (.885, 2.19), (.925, 2.02), (.905, 1.80)]; pr = [(-.09, .355), (-.03, .345), (-.004, .37), (.0, .425), (.013, .432), (.013, .462), (.0, .470), (-.006, .530), (-.03, .548), (-.09, .550)]
    mt = [DARK] * 4 + [CHROME] * 2 + [DARK] * 4; bpr = chaikin(bp, (.2, .25))
    for sg in (1, -1):
        path = [(x * sg, y * sg) for x, y in bpr]; P.append(sweep(path[::-1], pr, DARK, 0, mt))
    for s in (-1, 1): P.append(sweep([(s * .902, .95), (s * .912, 0), (s * .908, -.86)][::-s], [(-.012, .555), (.012, .560), (.012, .600), (-.012, .605)], DARK)); P.append(sweep([(s * .904, .95), (s * .914, 0), (s * .910, -.86)][::-s], [(0, .574), (.013, .576), (.013, .586), (0, .588)], CHROME))
    g = .011; L = []
    for s in (-1, 1):
        for y in (.80, -.31, -1.28): L.append(box((s * .90, y, .60), (.10, g, .72 if y > -1 else .44), DARK, rot=(.04 if y > 0 else 0, 0, 0)))
        L += [box((s * .90, .245, .305), (.10, 1.12, g), DARK), box((s * .90, -.62, .305), (.10, .62, g), DARK), box((s * .755, 1.50, .90), (g, 1.25, .16), DARK), box((s * .74, -1.92, .94), (g, .50, .10), DARK)]
        for y in (-.17, -1.08): C.append(B(s * .87, s * 1., y - .075, y + .075, .765, .815, DARK))
    L += [box((0, .905, .93), (1.52, g, .10), DARK), box((0, 2.12, .84), (1.52, g, .06), DARK), box((0, -1.69, .95), (1.48, g, .08), DARK), box((-.90, -1.55, .76), (.08, .17, g), DARK), box((-.90, -1.55, .62), (.08, .17, g), DARK), box((-.90, -1.465, .69), (.08, g, .14), DARK), box((-.90, -1.635, .69), (.08, g, .14), DARK)]
    C += [box((s * .22, 1.02, .955), (.34, .10, .05), DARK) for s in (-1, 1)]
    c.build([(1.36, .375, .325, .80), (-1.30, .370, .325, .80)], .34, L)
    for s in (-1, 1):
        for y in (-.17, -1.08): P.append(B(s * .886, s * .905, y - .070, y + .070, .782, .806, CHROME, .006))
        for y in (1.36, -1.30): P.append(arch(s * .902, y, .325, .378, .011, CHROME if taxi else PAINT, -.10))
        for k in range(6): P.append(B(s * (.10 + k * .045), s * (.125 + k * .045), .975, 1.065, .935, .948, DARK))
        if taxi: P += [tube([(s * .70, 1.52, .87), (s * .73, 1.55, .98), (s * .76, 1.56, 1.02)], .011, CHROME, 6), B(s * .66, s * .84, 1.53, 1.60, .985, 1.085, DARK, .02, 2), B(s * .675, s * .825, 1.524, 1.532, 1.0, 1.07, CHROME)]
        else: P += [B(s * .80, s * .90, .60, .69, .945, .975, DARK, .01), B(s * .86, s * 1.02, .575, .665, .95, 1.065, PAINT, .022, 2), B(s * .872, s * 1.008, .570, .578, .962, 1.052, CHROME)]
        P.append(sweep([(s * .800, .86), (s * .805, -.2), (s * .800, -1.36)][::-s], [(-.01, .930), (.014, .932), (.014, .950), (-.01, .952)], CHROME))
        P.append(tube([(s * .30, 1.05, .28), (s * .30, -.2, .25), (s * .30, -1.4, .27)], .05, DARK, 6)); P.append(B(s * .10, s * .70, 1.32, 1.40, .26, .36, DARK)); P.append(B(s * .10, s * .70, -1.36, -1.24, .24, .38, DARK))
        P.append(B(s * .66, s * .88, 1.36 - .43, 1.36 - .41, .16, .36, RUBBER)); P.append(B(s * .66, s * .88, -1.30 - .50, -1.30 - .485, .14, .40, RUBBER))
    P.append(tube([(.48, -.9, .27), (.48, -1.9, .27), (.50, -2.32, .29)], .028, CHROME, 10)); P.append(B(-.30, .30, -2.05, -1.55, .24, .40, DARK, .03))
    wiper(P, c, .10, 0, .42); wiper(P, c, .62, 0, .46); P.append(tube([(-.78, .80, .90), (-.72, .52, 1.28), (-.70, .30, 1.62)], .005, CHROME, 5))
    seat(P, .36, -.02, .42); seat(P, -.36, -.02, .42); P.append(B(-.68, .68, -1.10, -.62, .40, .58, INTER, .03)); P.append(B(-.68, .68, -1.26, -1.02, .55, 1.02, INTER, .05)); P.append(B(-.72, .72, .50, .88, .66, .945, INTER, .05, 2)); P.append(B(-.70, .70, -1.55, -1.20, .88, .925, INTER)); P.append(B(-.10, .10, .52, .50, .74, .84, LUZ))
    person(P, .36, .0, .47, 1, True); P.append(tube([(.36 + .17 * math.cos(a), .36 + .05 * math.sin(a), .84 + .16 * math.sin(a)) for a in np.linspace(0, 2 * math.pi, 17)], .013, DARK, 6))
    if taxi:
        person(P, -.34, -.90, .45); P.append(bevel(prism([(-.30, 1.405), (.30, 1.405), (.22, 1.555), (-.22, 1.555)], 'Y', -.42, -.24, SIGN), .025, 2)); P.append(B(-.32, .32, -.46, -.20, 1.395, 1.42, DARK, .008)); P.append(B(-.36, -.16, .60, .63, .955, 1.02, SIGN)); P.append(B(-.12, .12, .52, .60, .945, 1.0, DARK, .01)); P.append(B(-.06, .06, .515, .522, .955, .99, TAIL))
        for s in (-1, 1): P.append(B(s * .55, s * .16, -.12, -.40, 1.03, 1.17, PAINT2, .02))
    else:
        person(P, -.34, .0, .45, .92)
        for s in (-1, 1): P.append(prism([(-1.95, .945), (-2.12, .925), (-2.16, 1.04), (-2.03, 1.045)], 'X', s * .62, s * .67, PAINT))
        P.append(bevel(B(-.76, .76, -2.17, -2.02, 1.035, 1.06, PAINT), .010, 1)); P.append(B(-.16, .16, -2.176, -2.168, 1.040, 1.056, TAIL))
    P.append(tube([(-.40, -1.62, .93), (-.40, -1.75, 1.42)], .004, CHROME, 5)); c.finish('roda_aco' if taxi else 'roda_liga')


# --- veículos em caixa ----------------------------------------------------------------------------
def boxy(yf, yr, w, zb, zt, nose=.05, zn=None):
    """Seções de um corpo quase reto, com as pontas arredondadas. zn: altura do capô curto na frente."""
    r = lambda y, k, dz, top=zt: (y, zb + dz, w - .16 - k, w - .05 - k, zb + .06 + dz, w - k, (zb + top) / 2, w - .006 - k, top - .10, w - .03 - k, top - .012, top)
    f = [(yf, .10, .08), (yf - .05, .045, .03), (yf - .16, .012, .0), (yf - .5, 0, 0)]; b = [(yr + .4, 0, 0), (yr + .12, .012, .0), (yr + .04, .04, .03), (yr, .09, .08)]; return [r(*q) for q in f + b]


def kei():
    c = Car('kei', boxy(1.685, -1.68, .735, .24, .99), dict(yf=(1.56, 1.06), yr=(-1.665, -1.56), w=(.725, .640), z=(.965, 1.655), win=(1.03, 1.57), side=[(None, .30), (.22, -.62), (-.70, None)], ap=.12, cp=.13, wm=.085, rwin=(1.06, 1.52), crown=.045, rf=.10, bow=.022, pf=.05)); P, C = c.P, c.cuts
    for s in (-1, 1):                                                     # faróis redondos
        C.append(cyl((s * .52, 1.55, .73), (s * .52, 1.9, .73), .108, DARK, 28)); P.append(revolve((s * .52, 1.60, .73), (0, 1, 0), [(.107, .0), (.107, .09), (.092, .097), (.088, .08)], 28, CHROME, caps=False)); P.append(revolve((s * .52, 1.60, .73), (0, 1, 0), [(.090, .03), (.090, .062), (.06, .084), (0, .092)], 24, HEAD))
        C.append(B(s * .665, s * .8, 1.52, 1.72, .66, .80, DARK)); P.append(B(s * .672, s * .715, 1.53, 1.655, .672, .788, AMBER, .008)); lamp(P, C, min(s * .46, s * .60), max(s * .46, s * .60), -1.68, .66, .90, TAIL, -1, .04, CHROME, 0); P.append(B(s * .465, s * .595, -1.684, -1.65, .66, .72, AMBER, .004))
        for y in (1.06, -1.05): P.append(arch(s * .728, y, .275, .325, .012, PAINT, -.05))
        P += [B(s * .72, s * .80, 1.24, 1.28, 1.10, 1.13, DARK, .008), B(s * .755, s * .885, 1.20, 1.275, 1.06, 1.25, DARK, .02, 2), B(s * .77, s * .872, 1.194, 1.202, 1.075, 1.235, CHROME), B(s * .722, s * .742, .33, .45, .885, .912, DARK, .005), B(s * .722, s * .742, .06, .18, .885, .912, DARK, .005)]
        P.append(sweep([(s * .732, .20), (s * .735, -1.52)][::-s], [(-.01, .930), (.010, .932), (.010, .952), (-.01, .955)], DARK)); P.append(B(s * .55, s * .72, 1.06 - .37, 1.06 - .35, .13, .30, RUBBER)); P.append(B(s * .55, s * .72, -1.52, -1.505, .13, .34, RUBBER))
    C.append(B(-.36, .36, 1.62, 1.8, .60, .70, DARK)); [P.append(B(-.35, .35, 1.625, 1.672, .608 + k * .023, .620 + k * .023, DARK if k % 2 else CHROME)) for k in range(4)]; P.append(revolve((0, 1.683, .80), (0, 1, 0), [(.035, 0), (.035, .006), (0, .010)], 14, CHROME))
    for sg in (1, -1): path = chaikin([(-.745, 1.45), (-.745, 1.62), (-.66, 1.705), (0, 1.73), (.66, 1.705), (.745, 1.62), (.745, 1.45)], (.2, .25)); P.append(sweep([(x * sg, y * sg) for x, y in path][::-1], [(-.06, .345), (-.02, .335), (0, .36), (.008, .40), (.008, .43), (0, .46), (-.02, .480), (-.06, .485)], PAINT2))
    plate(P, 1.738, .42, 1); plate(P, -1.690, .80, -1); g = .010; L = [box((0, -1.68, .56), (1.3, .08, g), DARK), box((0, 1.66, .90), (1.2, .1, g), DARK)]
    for s in (-1, 1): L += [box((s * .73, y, .66), (.08, g, .72), DARK) for y in (1.36, .26, -.66)] + [box((s * .73, .35, .315), (.08, 2.0, g), DARK), box((s * .43, -1.67, .75), (g, .1, .60), DARK)]
    c.build([(1.06, .320, .275, .655), (-1.05, .320, .275, .655)], .42, L)
    P += [B(-.30, .30, .9, 1.3, .22, .34, DARK), B(-.6, .6, -1.10, -1.0, .22, .32, DARK), tube([(-.3, -.6, .24), (-.35, -1.70, .26)], .024, CHROME, 8), B(-.66, .66, 1.12, 1.50, .80, 1.02, INTER, .04, 2), B(-.14, .14, 1.13, 1.12, .88, .97, LUZ)]
    seat(P, .32, .55, .62, .22); seat(P, -.32, .55, .62, .22); person(P, .32, .58, .70, .95, True); P.append(tube([(.32 + .16 * math.cos(a), .97 + .10 * math.sin(a), .98 + .11 * math.sin(a)) for a in np.linspace(0, 2 * math.pi, 17)], .012, DARK, 6))
    for k in range(7): x, y = R.uniform(-.5, .5), R.uniform(-1.3, -.2); q = R.uniform(.14, .24); P.append(B(x - q, x + q, y - q, y + q, .42, .42 + R.uniform(.3, .85), R.choice((INTER, FIG, PAINT2)), .01))
    wiper(P, c, .02, 0, .36); wiper(P, c, .50, 0, .40); P.append(tube([(.40, -1.69, .98), (.05, -1.70, 1.12)], .007, DARK, 5))
    for y in (-.2, -1.0): P.append(tube([(-.60, y, 1.70), (-.58, y, 1.76), (.58, y, 1.76), (.60, y, 1.70)], .012, CHROME, 6))
    for x in (-.46, .46): P.append(tube([(x, .1, 1.765), (x, -1.35, 1.765)], .011, CHROME, 6))
    P.append(bevel(B(-.40, .36, -1.20, -.10, 1.77, 1.99, FIG), .03, 2)); [P.append(B(-.41, .37, y, y + .03, 1.765, 1.997, DARK)) for y in (-.35, -.95)]; c.finish('roda_kei')


def van():
    c = Car('furgao', boxy(2.475, -2.46, .955, .30, 1.13), dict(yf=(2.33, 1.66), yr=(-2.45, -2.36), w=(.945, .815), z=(1.10, 1.94), win=(1.17, 1.80), side=[(None, 1.05), (.96, -.30)], ap=.14, cp=.2, wm=.10, rwin=(1.20, 1.74), crown=.055, rf=.14, bow=.025, pf=.06)); P, C = c.P, c.cuts
    for s in (-1, 1):
        lamp(P, C, min(s * .56, s * .80), max(s * .56, s * .80), 2.455, .72, .89, HEAD); C.append(B(s * .82, s * 1.0, 2.26, 2.6, .705, .905, DARK)); P.append(B(s * .825, s * .925, 2.27, 2.435, .72, .89, AMBER, .01))
        lamp(P, C, min(s * .69, s * .85), max(s * .69, s * .85), -2.46, .82, 1.10, TAIL, -1, .04, DARK, 0); P.append(B(s * .695, s * .845, -2.464, -2.43, 1.02, 1.095, AMBER, .004)); P.append(B(s * .695, s * .845, -2.464, -2.43, .825, .875, LUZ, .004))
        for y in (1.56, -1.52): P.append(arch(s * .952, y, .35, .405, .016, DARK, -.05))
        P += [B(s * .93, s * 1.03, 1.93, 1.98, 1.24, 1.28, DARK, .01), B(s * .975, s * 1.135, 1.88, 1.97, 1.17, 1.43, DARK, .025, 2), B(s * .99, s * 1.12, 1.872, 1.882, 1.19, 1.41, CHROME)] + [B(s * .945, s * .972, y - .08, y + .08, .985, 1.015, DARK, .006) for y in (1.18, .84)]
        P.append(sweep([(s * .953, .80), (s * .955, -2.25)][::-s], [(-.01, 1.085), (.016, 1.087), (.016, 1.110), (-.01, 1.115)], DARK)); P.append(sweep([(s * .953, 1.02), (s * .955, -.98)][::-s], [(-.01, .60), (.014, .605), (.014, .68), (-.01, .685)], DARK)); P.append(sweep([(s * .953, 2.2), (s * .955, 2.06)][::-s], [(-.01, .60), (.014, .605), (.014, .68), (-.01, .685)], DARK))
        for y in (1.56 - .47, -1.52 - .56): P.append(B(s * .70, s * .93, y, y + .015, .16, .42, RUBBER))
        for k in range(5): xw = c.line('w', 1.5 + k * .045) + .012; P.append(B(s * (xw - .02), s * (xw + .008), -1.95, -1.55, 1.50 + k * .045, 1.52 + k * .045, DARK, .004))
    C.append(B(-.52, .52, 2.39, 2.6, .725, .885, DARK)); [P.append(B(-.51, .51, 2.40, 2.452, .735 + k * .030, .746 + k * .030, CHROME if k in (0, 4) else DARK)) for k in range(5)]; P.append(revolve((0, 2.45, .805), (0, 1, 0), [(.05, 0), (.05, .01), (0, .016)], 18, CHROME))
    for sg in (1, -1):
        path = chaikin([(-.965, 2.10), (-.970, 2.36), (-.86, 2.50), (0, 2.535), (.86, 2.50), (.970, 2.36), (.965, 2.10)], (.2, .25)); P.append(sweep([(x * sg, y * sg) for x, y in path][::-1], [(-.12, .37), (-.04, .35), (-.005, .385), (0, .44), (.014, .450), (.014, .485), (0, .495), (-.012, .555), (-.04, .575), (-.12, .58)], DARK, 0, [DARK] * 4 + [CHROME] + [DARK] * 5))
    plate(P, 2.552, .455, 1); plate(P, -2.472, .96, -1); g = .012; L = [box((0, -2.46, .62), (1.7, .08, g), DARK), box((0, 2.45, 1.0), (1.6, .12, g), DARK)]
    for s in (-1, 1): L += [box((s * .95, y, .76), (.08, g, .80), DARK) for y in (2.02, 1.01, -.36)] + [box((s * .95, 1.4, .385), (.08, 1.3, g), DARK), box((s * .95, .33, .385), (.08, 1.36, g), DARK), box((s * .65, -2.45, .86), (g, .1, .50), DARK)]
    c.build([(1.56, .400, .35, .825), (-1.52, .400, .35, .825)], .52, L)
    for s in (-1, 1): P.append(B(s * .800, s * .785, -2.25, -.45, 1.10, 1.80, INTER))                                                  # laterais fechadas por dentro
    P += [B(-.35, .35, 1.4, 1.9, .28, .45, DARK), B(-.8, .8, -1.58, -1.46, .28, .42, DARK), tube([(.5, .5, .30), (.52, -1.0, .30), (.58, -2.52, .33)], .03, CHROME, 8), B(-.85, .85, 1.74, 2.26, .90, 1.16, INTER, .05, 2), B(-.16, .16, 1.745, 1.73, .98, 1.09, LUZ)]
    seat(P, .42, 1.08, .74); seat(P, -.42, 1.08, .74, .30); person(P, .42, 1.12, .82, 1, True); person(P, -.42, 1.10, .82, .95); P.append(tube([(.42 + .18 * math.cos(a), 1.52 + .11 * math.sin(a), 1.10 + .13 * math.sin(a)) for a in np.linspace(0, 2 * math.pi, 17)], .013, DARK, 6))
    for k in range(12): x, y = R.uniform(-.55, .55), R.uniform(-2.0, .2); q = R.uniform(.16, .28); P.append(B(x - q, x + q, y - q, y + q, .52, .6 + R.uniform(.3, 1.0), R.choice((INTER, FIG, PAINT2)), .012))
    wiper(P, c, .02, 0, .48); wiper(P, c, .66, 0, .52); P.append(tube([(.50, -2.47, 1.12), (.10, -2.47, 1.28)], .008, DARK, 5)); P.append(B(-.10, .10, -2.49, -2.45, 1.115, 1.145, CHROME, .008))
    for y in (1.0, .1, -.9, -1.9): P.append(tube([(-.78, y, 1.96), (-.76, y, 2.08), (.76, y, 2.08), (.78, y, 1.96)], .016, CHROME, 6))
    for x in (-.70, .70, -.25, .25): P.append(tube([(x, 1.15, 2.09), (x, -2.1, 2.09)], .014, CHROME, 6))
    for x in (.30, .62): P.append(tube([(x, 1.35, 2.14), (x, -2.25, 2.14)], .020, ALU, 6))                                              # escada e tubos
    for k in range(12): P.append(cyl((.30, 1.2 - k * .29, 2.14), (.62, 1.2 - k * .29, 2.14), .013, ALU, 6))
    for k in range(4): P.append(cyl((-.62 + k * .10, 1.2, 2.145), (-.62 + k * .10, -2.0, 2.145), .042, PAINT2 if k % 2 else CHROME, 10))
    c.finish('roda_van')


def truck():
    c = Car('caminhao', [(q[0], *q[1:]) for q in boxy(5.36, 3.52, 1.20, .62, 1.66)], dict(yf=(5.30, 5.02), yr=(3.55, 3.56), w=(1.185, 1.09), z=(1.63, 2.74), win=(1.74, 2.56), side=[(None, 4.02)], ap=.17, cp=.3, wm=.12, rwin=None, crown=.07, rf=.16, bow=.03, pf=.09, nz=6)); P, C = c.P, c.cuts; Y0, Y1, W = -5.32, 3.38, 1.215
    for s in (-1, 1):
        for a, b in ((.62, .84), (.86, 1.08)): lamp(P, C, min(s * a, s * b), max(s * a, s * b), 5.34, .98, 1.14, HEAD)
        P.append(B(s * 1.07, s * 1.17, 5.12, 5.30, 1.20, 1.36, AMBER, .012)); P += [tube([(s * 1.14, 5.20, 2.30), (s * 1.34, 5.34, 2.36), (s * 1.36, 5.34, 1.74), (s * 1.16, 5.22, 1.70)], .018, CHROME, 8), B(s * 1.25, s * 1.45, 5.30, 5.38, 1.86, 2.26, DARK, .03, 2), B(s * 1.265, s * 1.435, 5.292, 5.302, 1.88, 2.24, CHROME), B(s * 1.27, s * 1.43, 5.30, 5.38, 1.58, 1.80, DARK, .03, 2)]
        P += [B(s * 1.20, s * 1.235, 4.00, 4.16, 1.50, 1.54, CHROME, .008), tube([(s * 1.21, 3.86, 1.60), (s * 1.25, 3.86, 1.64), (s * 1.25, 3.80, 2.4), (s * 1.18, 3.80, 2.44)], .016, CHROME, 8)]
        for k in range(2): P.append(B(s * .98, s * 1.21, 4.74, 5.04, .50 + k * .30, .55 + k * .30, ALU, .01))
        P.append(arch(s * 1.20, 4.10 - .0, .50, .60, .030, CHROME, .22))
    C.append(B(-.56, .56, 5.27, 5.6, .96, 1.42, DARK))
    for k in range(9): P.append(B(-.55, .55, 5.28, 5.345, .975 + k * .049, .995 + k * .049, CHROME))
    P.append(cut(B(-.585, .585, 5.27, 5.365, .935, 1.445, CHROME, .012), B(-.545, .545, 5.0, 5.6, .965, 1.415, CHROME)))
    P.append(sweep(chaikin([(-1.215, 4.98), (-1.225, 5.18), (-1.05, 5.40), (0, 5.43), (1.05, 5.40), (1.225, 5.18), (1.215, 4.98)], (.2, .25))[::-1], [(-.16, .42), (-.04, .40), (0, .45), (0, .60), (.016, .62), (.016, .68), (0, .70), (0, .84), (-.04, .885), (-.16, .89)], CHROME))
    for x in np.linspace(-.98, .98, 9): P.append(revolve((x, 5.418 - .03 * abs(x), .56), (0, 1, 0), [(.052, -.01), (.052, .012), (.040, .020), (0, .024)], 14, AMBER if abs(x) > .5 else LUZ, [CHROME, CHROME, AMBER if abs(x) > .5 else LUZ]))
    plate(P, 5.442, .72, 1, .42, .21)
    v = [(-1.06, 5.10, 2.62), (1.06, 5.10, 2.62), (1.06, 5.36, 2.50), (-1.06, 5.36, 2.50)]; v += [(x, y, z + .035) for x, y, z in v]; P.append(obj('viseira', v, [(3, 2, 1, 0), (4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)], CHROME))
    P.append(bevel(prism([(-.92, 2.84), (.92, 2.84), (.84, 3.10), (-.84, 3.10)], 'Y', 4.62, 4.78, SIGN), .02, 1)); P.append(B(-.98, .98, 4.56, 4.755, 2.80, 3.14, DARK, .02))
    for x in np.linspace(-.9, .9, 5): P.append(revolve((x, 5.0, 2.80), (0, .6, .8), [(.035, -.02), (.035, .02), (.02, .035), (0, .038)], 10, AMBER))
    P.append(cyl((-.45, 4.3, 2.86), (-.45, 4.92, 2.86), .035, CHROME, 10, .075)); P.append(cyl((-.60, 4.3, 2.86), (-.60, 4.80, 2.86), .03, CHROME, 10, .065))
    g = .014; L = [box((s * 1.19, y, 1.15), (.1, g, 1.1), DARK) for s in (-1, 1) for y in (5.02, 3.92)] + [box((0, 5.32, 1.52), (2.2, .16, g), DARK)]
    c.build([(4.10, .60, .50, 1.04)], .95, L); c.wheels.append([1.04, -3.05, .50]); c.wheels.append([1.04, -4.22, .50])
    seat(P, .60, 4.28, 1.16, .27, .75); seat(P, -.55, 4.28, 1.16, .32, .75); person(P, .60, 4.34, 1.28, 1.05, True); P.append(B(-1.08, 1.08, 4.86, 5.20, 1.30, 1.72, INTER, .05, 2)); P.append(tube([(.60 + .22 * math.cos(a), 4.74 + .15 * math.sin(a), 1.64 + .14 * math.sin(a)) for a in np.linspace(0, 2 * math.pi, 19)], .016, DARK, 6)); P.append(B(-1.05, 1.05, 3.62, 3.70, 1.2, 2.6, INTER))
    for x in (-.3, .1): P.append(B(x, x + .22, 4.86, 4.85, 1.45, 1.6, LUZ))
    for k in range(9): P.append(revolve((-.88 + k * .22, 5.12, 2.52), (0, 0, -1), [(.004, 0), (.03, .05), (.03, .09), (0, .10)], 6, TAIL if k % 2 else AMBER))      # enfeites no para-brisa
    wiper(P, c, .02, 0, .62); wiper(P, c, .92, 0, .62)
    # chassi, tanque, cardã, para-choque traseiro e proteções laterais
    for s in (-1, 1):
        P += [B(s * .36, s * .48, -5.25, 4.9, .74, .98, DARK), B(s * 1.16, s * 1.20, -2.35, 3.1, .46, .56, ALU, .01), B(s * 1.16, s * 1.20, -2.35, 3.1, .70, .80, ALU, .01)] + [B(s * 1.10, s * 1.17, y - .03, y + .03, .44, 1.02, DARK) for y in (-2.2, -.7, .9, 2.6)]
        for y in (-3.05, -4.22): P.append(B(s * .80, s * 1.20, y - .62, y - .60, .34, .95, RUBBER))
        P.append(revolve((s * .80, 1.9 if s > 0 else 1.2, .66), (0, 1, 0), [(0, -.62), (.24, -.62), (.27, -.58), (.27, .58), (.24, .62), (0, .62)], 20, CHROME if s > 0 else DARK)); [P.append(B(s * .52, s * 1.08, (1.9 if s > 0 else 1.2) + d, (1.9 if s > 0 else 1.2) + d + .05, .38, .94, DARK)) for d in (-.35, .30)]
        for k in range(9): y = Y1 - .35 - k * (Y1 - Y0 - .7) / 8; P.append(B(s * W, s * (W + .028), y - .05, y + .05, 1.045, 1.095, AMBER, .008))
    for y in (-3.05, -4.22): P.append(cyl((-1, y, .5), (1, y, .5), .085, DARK, 10)); P.append(revolve((0, y, .5), (1, 0, 0), [(0, -.26), (.18, -.16), (.24, 0), (.18, .16), (0, .26)], 14, DARK))
    P.append(tube([(0, 3.4, .78), (0, 0, .66), (0, -2.8, .55)], .06, DARK, 8)); P.append(B(-1.18, 1.18, -5.38, -5.26, .46, .62, DARK, .02)); P.append(tube([(.62, 3.2, .60), (.9, 2.9, .5), (1.05, 2.7, .5)], .05, CHROME, 8))
    # baú de alumínio: painéis corrugados, longarinas, cantoneiras e portas traseiras
    P.append(B(-W + .03, W - .03, Y0 + .04, Y1 - .03, 1.02, 3.66, ALU))
    for s in (-1, 1):
        n = 40
        for k in range(n): y = Y0 + .16 + (Y1 - Y0 - .32) * (k + .5) / n; P.append(prism([(y - .055, 1.20), (y + .055, 1.20), (y + .055, 3.50), (y - .055, 3.50)], 'X', s * (W - .035), s * (W - .010), ALU)) if abs(y + .95) > 2.62 else None
        P += [B(s * (W - .06), s * W, Y0, Y1, 1.0, 1.15, CHROME, .008), B(s * (W - .06), s * W, Y0, Y1, 3.54, 3.70, CHROME, .008), B(s * (W - .008), s * (W - .03), -3.55, 1.65, 1.22, 3.48, PAINT2)] + [B(s * (W - .09), s * (W + .006), y, y + .08, 1.0, 3.70, CHROME, .008) for y in (Y0 - .01, Y1 - .07)]
        P.append(B(s * (W - .002), s * (W + .010), -3.58, 1.68, 1.200, 1.222, CHROME)); P.append(B(s * (W - .002), s * (W + .010), -3.58, 1.68, 3.478, 3.50, CHROME))
        P.append(B(s * .04, s * 1.10, Y0 - .03, Y0 + .02, 1.16, 3.52, ALU, .012)); [P.append(tube([(s * x, Y0 - .055, 1.10), (s * x, Y0 - .055, 3.58)], .017, CHROME, 8)) for x in (.22, .80)]; [P.append(B(s * x - .05, s * x + .05, Y0 - .08, Y0 - .02, z, z + .06, CHROME, .008)) for x in (.22, .80) for z in (1.14, 1.72, 2.9, 3.46)]
        P += [tube([(s * .22, Y0 - .07, 1.75), (s * .34, Y0 - .10, 1.78), (s * .52, Y0 - .10, 1.72)], .013, CHROME, 6)] + [B(s * 1.08, s * 1.16, Y0 - .05, Y0 + .01, z, z + .10, CHROME, .008) for z in (1.35, 2.0, 2.65, 3.25)]
        P.append(B(s * .62, s * 1.12, -5.42, -5.36, .68, .86, DARK, .012)); [P.append(B(s * a, s * b, -5.436, -5.41, .695, .845, m, .008)) for a, b, m in ((.64, .78, LUZ), (.80, .94, AMBER), (.96, 1.10, TAIL))]; P.append(B(s * .98, s * 1.10, Y0 - .03, Y0 + .0, 3.58, 3.65, TAIL, .008))
    for x in (-.45, 0, .45): P.append(B(x - .06, x + .06, Y0 - .03, Y0, 3.59, 3.65, TAIL, .008))
    plate(P, -5.40, .77, -1, .42, .21)
    for y in np.linspace(Y0 + .5, Y1 - .5, 9): P.append(B(-W + .04, W - .04, y - .03, y + .03, 3.655, 3.69, CHROME))
    P.append(B(-.85, .85, Y1 - .04, Y1 + .52, 2.86, 3.64, PAINT2, .05, 2)); [P.append(B(-.72, .72, Y1 + .515, Y1 + .535, 2.98 + k * .075, 3.02 + k * .075, DARK)) for k in range(8)]
    c.finish('roda_cam', 3400)


def bus():
    c = Car('onibus', boxy(5.57, -5.57, 1.245, .30, 1.30), dict(yf=(5.555, 5.36), yr=(-5.555, -5.47), w=(1.240, 1.165), z=(1.27, 2.96), win=(1.42, 2.44), side=[(None, 4.42), (4.30, 2.92), (2.80, 1.42), (1.30, -.08), (-.20, -1.58), (-1.70, -3.08), (-3.20, -4.58), (-4.70, None)], ap=.16, cp=.22, wm=.10, rwin=(1.62, 2.40), crown=.10, rf=.14, rr=.12, bow=.03, pf=.07, nz=8)); P, C = c.P, c.cuts
    for s in (-1, 1):
        for a, b in ((.66, .84), (.87, 1.05)): lamp(P, C, min(s * a, s * b), max(s * a, s * b), 5.55, .72, .90, HEAD)
        P.append(B(s * 1.09, s * 1.20, 5.36, 5.50, .74, .88, AMBER, .01)); [lamp(P, C, min(s * .92, s * 1.10), max(s * .92, s * 1.10), -5.555, z, z + .17, m, -1, .04, CHROME) for z, m in ((.72, LUZ), (.92, AMBER), (1.12, TAIL))]
        for y in (3.55, -2.75): P.append(arch(s * 1.242, y, .50, .60, .018, DARK, .30))
        P += [tube([(s * 1.05, 5.45, 2.70), (s * 1.28, 5.62, 2.74), (s * 1.34, 5.72, 2.60), (s * 1.34, 5.72, 2.2)], .018, DARK, 8), B(s * 1.24, s * 1.44, 5.68, 5.76, 1.86, 2.28, DARK, .03, 2), B(s * 1.255, s * 1.425, 5.672, 5.682, 1.88, 2.26, CHROME)]
        for z in (.98, 1.16): P.append(sweep([(s * 1.243, 5.1), (s * 1.247, 0), (s * 1.243, -5.1)][::-s], [(-.01, z), (.012, z + .002), (.012, z + .020), (-.01, z + .022)], CHROME))
        for y in (4.7, 2.0, -.6, -4.6): P.append(B(s * 1.24, s * 1.262, y - .05, y + .05, .66, .70, AMBER, .006))
        P.append(tube([(s * 1.21, 4.9, 2.90), (s * 1.215, 0, 2.92), (s * 1.21, -4.9, 2.90)], .022, CHROME, 6))
    C.append(B(-.50, .50, 5.48, 5.8, .74, .86, DARK)); [P.append(B(-.49, .49, 5.50, 5.548, .75 + k * .024, .762 + k * .024, CHROME)) for k in range(4)]; P.append(revolve((0, 5.565, 1.10), (0, 1, 0), [(.09, 0), (.09, .012), (.07, .02), (0, .02)], 20, CHROME)); P.append(revolve((0, -5.565, 1.10), (0, -1, 0), [(.07, 0), (.07, .012), (0, .02)], 18, CHROME))
    for sg in (1, -1): P.append(sweep([(x * sg, y * sg) for x, y in chaikin([(-1.25, 5.1), (-1.255, 5.40), (-1.08, 5.60), (0, 5.64), (1.08, 5.60), (1.255, 5.40), (1.25, 5.1)], (.2, .25))][::-1], [(-.12, .33), (-.04, .31), (0, .35), (0, .43), (.014, .44), (.014, .485), (0, .495), (-.006, .565), (-.04, .60), (-.12, .60)], PAINT2, 0, [PAINT2] * 3 + [DARK] * 3 + [PAINT2] * 4))
    plate(P, 5.655, .46, 1, .42, .21); plate(P, -5.655, .46, -1, .42, .21); g = .014
    L = [box((s * 1.24, y, .80), (.08, g, .90), DARK) for s in (-1, 1) for y in (4.36, 1.36, -.14, -1.64, -4.64)] + [box((s * 1.24, 0, .62), (.08, 9.2, g), DARK) for s in (-1, 1)] + [box((0, -5.55, .70), (1.7, .12, g), DARK)]
    for y0, y1 in ((4.40, 5.22), (-.10, 1.36)): C.append(B(-1.6, -1.20, y0, y1, .36, 1.34, DARK))                                        # portas dobráveis do lado esquerdo
    c.extra = lambda: [prism(fillet([(-.88, 2.52), (.88, 2.52), (.88, 2.87), (-.88, 2.87)], .05), 'Y', 5.1, 6., DARK)]
    c.build([(3.55, .60, .50, 1.05), (-2.75, .60, .50, 1.05)], .62, L)
    for y0, y1 in ((4.40, 5.22), (-.10, 1.36)):
        ym = (y0 + y1) / 2
        for a, b in ((y0, ym), (ym, y1)):
            P.append(cut(B(-1.232, -1.205, a + .015, b - .015, .38, 2.42 if y0 < 1 else 1.40, ALU, .006), B(-1.4, -1.0, a + .09, b - .09, .62, 2.32 if y0 < 1 else 1.55, ALU))); c.G.append(B(-1.222, -1.216, a + .09, b - .09, .62, 1.42, GLASS)); P.append(cyl((-1.245, b - .06, .75), (-1.245, b - .06, 1.30), .012, CHROME, 6))
        P.append(B(-1.21, -.75, y0, y1, .34, .40, DARK)); P.append(B(-1.21, -.98, y0, y1, .60, .64, ALU))
    for y0, y1 in zip(np.linspace(-3.2, -5.2, 8)[:-1], np.linspace(-3.2, -5.2, 8)[1:]): P.append(B(1.236, 1.250, y1 + .06, y0 - .04, .74, .95, DARK)); P.append(B(-1.236, -1.250, y1 + .06, y0 - .04, .74, .95, DARK))
    for k in range(9): P.append(B(-.72, .72, -5.572, -5.545, .74 + k * .036, .755 + k * .036, DARK))
    # letreiros: frente, lateral e traseira
    c_ = lambda z: c.line('yf', z)
    P += [prism([(c_(2.50) - .10, 2.50), (c_(2.50) - .045, 2.50), (c_(2.90) - .045, 2.90), (c_(2.90) - .10, 2.90)], 'X', -.92, .92, DARK), prism([(c_(2.55) - .06, 2.55), (c_(2.55) - .036, 2.55), (c_(2.84) - .036, 2.84), (c_(2.84) - .06, 2.84)], 'X', -.82, .82, SIGN), B(-1.232, -1.20, 1.52, 2.75, 2.50, 2.76, DARK), B(-1.240, -1.225, 1.56, 2.71, 2.53, 2.73, SIGN), B(-.52, .52, -5.52, -5.46, 2.50, 2.80, DARK), B(-.48, .48, -5.545, -5.51, 2.53, 2.77, SIGN)]
    # interior: piso, bancos, barras, luz de teto e passageiros
    P += [B(-1.17, 1.17, -5.4, 5.35, .60, .66, INTER), B(-.95, .95, 4.95, 5.34, .9, 1.36, INTER, .05, 2), B(.30, .90, 5.0, 4.94, 1.2, 1.34, LUZ), B(-1.0, 1.0, -5.40, -4.75, .66, 1.45, INTER)]
    seat(P, .66, 4.42, 1.0, .26, .72); person(P, .66, 4.46, 1.12, 1.05, True); P.append(tube([(.66 + .23 * math.cos(a), 4.86 + .16 * math.sin(a), 1.46 + .13 * math.sin(a)) for a in np.linspace(0, 2 * math.pi, 19)], .016, DARK, 6)); P.append(tube([(.25, 4.1, .66), (.25, 4.1, 2.3)], .018, CHROME, 6)); P.append(B(.25, 1.1, 4.02, 4.06, .66, 1.5, INTER))
    for k in range(10):
        y = 3.05 - k * .82
        for x in (.72, -.72):
            if x < 0 and (-.35 < y < 1.6): continue
            P.append(B(x - .42, x + .42, y - .22, y + .22, 1.02, 1.12, INTER, .02)); P.append(prism([(y - .22, 1.08), (y - .32, 1.74), (y - .26, 1.76), (y - .14, 1.10)], 'X', x - .42, x + .42, INTER)); P.append(tube([(x - .40, y - .30, 1.74), (x - .36, y - .31, 1.80), (x + .36, y - .31, 1.80), (x + .40, y - .30, 1.74)], .014, CHROME, 5)); P.append(B(x - .34, x + .34, y - .16, y + .1, .66, 1.02, INTER))
            for q in (-.21, .21):
                if R.random() < .52: person(P, x + q, y, 1.12, R.uniform(.85, 1.05))
    for x, y in ((-.25, .9), (.15, .2), (-.45, .1), (.2, 1.3)):                                                                       # em pé, segurando nas alças
        P.append(revolve((x, y, .68), (0, 0, 1), [(.13, 0), (.14, .5), (.17, .82), (.20, 1.28), (.15, 1.42), (.06, 1.47), (.055, 1.52)], 10, FIG)); P.append(revolve((x, y, 2.27), (0, 0, 1), [(0, -.12), (.08, -.08), (.10, 0), (.06, .11), (0, .13)], 10, FIG)); P.append(tube([(x + .18, y, 2.02), (x + .26, y + .1, 2.22), (x + .20, y + .1, 2.50)], .04, FIG, 5))
    for s in (-1, 1): P += [tube([(s * .40, 4.0, 2.58), (s * .40, -4.7, 2.58)], .016, CHROME, 6), B(s * .34, s * .56, -4.9, 4.7, 2.84, 2.88, LUZ)]
    for k in range(18): y = 3.6 - k * .45; P.append(tube([(.40, y, 2.57), (.40, y, 2.38)], .008, CHROME, 4)); P.append(tube([(.40 + .05 * math.cos(a), y, 2.33 + .05 * math.sin(a)) for a in np.linspace(0, 2 * math.pi, 9)], .009, PAINT2, 4))
    for y in (3.6, 1.5, -.3, -2.2): P.append(tube([(-.38, y, .66), (-.38, y, 2.6)], .017, CHROME, 6))
    for y, w in ((2.6, .7), (-1.8, .8)): P.append(bevel(prism([(y - 1.1, 3.02), (y + 1.1, 3.02), (y + .9, 3.26), (y - .95, 3.26)], 'X', -w, w, PAINT2), .04, 2)); [P.append(B(-w + .1, w - .1, y - .7 + k * .2, y - .62 + k * .2, 3.255, 3.275, DARK)) for k in range(7)]
    wiper(P, c, -.10, 0, .72); wiper(P, c, .98, 0, .74); P += [B(-.85, .85, 3.1, 4.0, .28, .5, DARK), cyl((-1, 3.55, .5), (1, 3.55, .5), .08, DARK, 8), cyl((-1, -2.75, .5), (1, -2.75, .5), .10, DARK, 8), tube([(.7, -4.2, .34), (.75, -5.66, .34)], .045, CHROME, 8)]
    c.finish('roda_cam', 3600)


only = [a for a in sys.argv if a in ('seda', 'taxi', 'kei', 'furgao', 'caminhao', 'onibus')]
wheel('roda_van', .35, .205, .205, 'aco')
for n, f in (('seda', lambda: sedan('seda', False)), ('taxi', lambda: sedan('taxi', True)), ('kei', kei), ('furgao', van), ('caminhao', truck), ('onibus', bus)):
    if not only or n in only: f()
for o in OUT_: o.data.calc_loop_triangles(); print(f'[export] {o.name}: {len(o.data.loop_triangles)}')
if '--sem-ao' not in sys.argv: bake_ao([o for o in OUT_ if not o.name.endswith('_v')], .9, 20)
bake_edge([o for o in OUT_ if not o.name.endswith('_v')])
if not only: export(OUT_, 'transito.bin', INFO)
D = {o.name: o for o in OUT_}; x = 0
for o in OUT_: o.hide_render = o.name.startswith('roda') or o.name.endswith('_l')
VIS = []
for n, i in INFO.items():
    for q in (n, n + '_v'): D[q].location = (x, 0, 0)
    for tr, y, r in i['wheels']:
        for s in (1, -1): o = bpy.data.objects.new('r', D[i['wheel']].data); o.location = (x + s * tr, y, r); o.rotation_euler = (0, 0, 0 if s > 0 else math.pi); bpy.context.collection.objects.link(o)
    VIS.append((n, x)); x += 6
gm = bpy.data.materials['m06']; b = gm.node_tree.nodes['Principled BSDF']; b.inputs['Alpha'].default_value = .25
box((x / 2, 0, -.05), (400, 400, .1), DARK)
for n, x in VIS:
    k = {'caminhao': 1.9, 'onibus': 1.9, 'kei': .82}.get(n, 1); h = 1.0 if k < 1.5 else 1.8
    for o in bpy.data.objects:
        if o.type == 'MESH' and o.name[:3] != 'box' and not o.name.startswith('roda') and not o.name.endswith('_l'): o.hide_render = abs(o.location.x - x) > 2.5
    preview('transito_' + n, [((x + 4.0 * k, 5.2 * k, 1.5 * k), (x, .2, h * .72), 38), ((x - 3.8 * k, -5.4 * k, 1.7 * k), (x, -.2, h * .72), 38)], res=(1100, 700), samples=14)
