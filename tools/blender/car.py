"""Cupê de rally retrofuturista, em peças separadas para a suspensão trabalhar de verdade.

Cada peça tem a origem no seu ponto de articulação:
  body    carroceria (massa suspensa)          wheel   roda (gira no eixo X)
  hub     manga de eixo, disco e pinça          arm     braço, do pivô interno em +X, comprimento ARM
  spring  mola, da base em +Z, comprimento 1    damper / rod  corpo (desce do topo) e haste (sobe da base)
  wing    aerofólio (flexiona e se solta)   split  lâmina dianteira (se solta)   glass  vidros (transparentes)
  antenna antena (chicoteia)                flap   para-barro (balança)
As peças de um lado são modeladas para a direita (+X) e espelhadas no jogo.
"""
import os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import *

PAINT, ACCENT, CARBON, GLASS, METAL, DARK, HEAD, TAIL, RUBBER, STRIP, JET, RIM, LENS, FABRIC, MESH, SEAL = range(16)
reset({PAINT: (.82, .84, .86, .0, .3, 0), ACCENT: (.85, .06, .05, 0, .3, 0), CARBON: (.03, .03, .035, 0, .45, 0),
       GLASS: (.01, .012, .02, 0, .05, 0), METAL: (.6, .6, .62, 1, .3, 0), DARK: (.01, .01, .01, 0, .8, 0),
       HEAD: (1, .95, .8, 0, .3, 4), TAIL: (1, .04, .02, 0, .3, 4), RUBBER: (.02, .02, .02, 0, .85, 0),
       STRIP: (.1, .9, 1, 0, .3, 4), JET: (.3, .5, 1, 0, .3, 5), RIM: (.62, .40, .14, .9, .3, 0), LENS: (.9, .7, .2, 0, .1, 1),
       FABRIC: (.05, .06, .10, 0, .9, 0), MESH: (.03, .03, .03, .5, .5, 0), SEAL: (.015, .015, .015, 0, .5, 0)})

FY, RY = 1.30, -1.24        # eixos
WR = .345                   # raio da roda
P = []                      # peças da carroceria
PARTS = {}                  # demais peças: nome -> (lista, origem)


def add(o, bv=0, seg=2, mir=False, ang=30, to=None):
    L = P if to is None else PARTS[to][0]
    if bv: bevel(o, bv, seg, ang)
    L.append(o)
    if mir: L.extend(mirror_x(o))
    return o


def part(name, origin): PARTS[name] = ([], origin)


WX, WZ = .845, WR                                                    # centro da roda em repouso
ARM, IN_LO, IN_UP, OUT_LO, OUT_UP = .30, (.40, .235), (.44, .455), (.70, .225), (.70, .470)   # pivôs (x, z)
TOP, BOT = (.545, .800), (.640, .262)                                 # fixações do amortecedor
TOP_F = (.545, .665)                                                  # na frente o capô é mais baixo
part('wing', (0, -1.80, .94)); part('antenna', (.34, -.78, 1.296)); part('split', (0, 1.75, .20)); part('glass', (0, 0, 0)); part('flap', (.90, 0, .33))
for n in ('hub', 'arm', 'spring', 'damper', 'rod'): part(n, (0, 0, 0))


# --- carroceria inferior: seções interpoladas ao longo do comprimento -----------------------
#     y      zb    xb     xs   zs     xw   zw     xsh  zsh    xf   zf     xi   zi     zc
S = [(2.130, .290, .640, .735, .335, .770, .450, .742, .572, .650, .598, .40, .606, .610),
     (2.095, .265, .685, .785, .310, .818, .450, .790, .603, .695, .630, .42, .637, .642),
     (1.960, .195, .730, .835, .245, .870, .445, .852, .650, .752, .684, .46, .676, .682),
     (1.660, .170, .750, .852, .220, .886, .450, .878, .738, .765, .786, .50, .738, .738),
     (1.300, .170, .760, .860, .220, .896, .460, .888, .805, .768, .853, .53, .792, .788),
     (.950,  .170, .770, .866, .220, .902, .465, .890, .826, .776, .870, .56, .838, .838),
     (.660,  .170, .780, .870, .220, .905, .470, .886, .838, .786, .880, .60, .874, .886),
     (-.300, .170, .780, .870, .220, .910, .475, .890, .862, .790, .900, .60, .906, .910),
     (-1.24, .170, .780, .875, .220, .920, .480, .906, .908, .800, .953, .60, .947, .946),
     (-1.80, .220, .760, .860, .280, .902, .500, .888, .918, .790, .963, .60, .960, .960),
     (-1.96, .310, .725, .825, .365, .874, .520, .862, .903, .776, .948, .60, .948, .950),
     (-2.01, .360, .700, .800, .400, .848, .530, .838, .884, .758, .928, .58, .930, .934)]
col = lambda i, y: pchip([q[0] for q in S], [q[i] for q in S], y)
def section(y):
    q = [col(i, y) for i in range(1, 14)]
    return chaikin([(0, q[0]), (q[1], q[0]), (q[2], q[3]), (q[4], q[5]), (q[6], q[7]), (q[8], q[9]), (q[10], q[11]), (0, q[12])], (.20, .28))
ys = sorted({round(float(y), 4) for y in [*np.linspace(2.13, 1.90, 7), *np.linspace(1.90, -1.80, 34), *np.linspace(-1.80, -2.01, 6)]}, reverse=True)
low = loft([(y, section(y)) for y in ys], None, PAINT, 'low')
for q in low.data.polygons:
    if q.center.z < .232 and abs(q.normal.y) < .8: q.material_index = CARBON
WELL = {FY: .398, RY: .420}
cuts = [cyl((sx * .50, y, WR), (sx * 1.2, y, WR), r, DARK, 48) for sx in (-1, 1) for y, r in WELL.items()]
def ring(t, off=0, s=1.):                                                    # contorno horizontal da cabine na altura t
    k = min(max(t, 0), 1); bow = math.sin(math.pi * k)
    yf, yr = .80 - .70 * t + .025 * bow, -1.62 + .62 * t - .02 * bow
    xa, x1, x2, xr = .705 - .155 * t, .778 - .185 * t, .794 - .194 * t, .748 - .196 * t
    H = chaikin([(0, yf), (xa * .62, yf - .028), (xa, yf - .105), (x1, yf - .33), (x2, -.50), (xr, yr + .085), (xr * .62, yr + .022), (0, yr)], (.2, .25, .25))
    return [(x * (1 - off / .60) * s, -.45 + (y + .45) * (1 - 2 * off / 1.1) * s) for x, y in H]
floor_ = [(min(x, .69), y) for x, y in ring(.05, .022) if y > -.76] + [(.69, -.78)]
cuts += [prism(floor_ + [(-x, y) for x, y in floor_[:0:-1]], 'Z', .30, 1.12, SEAL),   # cabine
         box((0, -1.24, 1.0), (.98, .62, .36), SEAL),                        # cofre sob o vidro traseiro
         box((0, 2.10, .487), (1.28, .17, .150), DARK),                      # moldura dos faróis
         prism([(-.54, .245), (.54, .245), (.62, .375), (-.62, .375)], 'Y', 1.90, 2.3, DARK),
         box((0, -2.02, .735), (1.48, .13, .215), DARK),                     # painel das lanternas
         cyl((0, -2.2, .50), (0, -1.45, .50), .205, DARK, 40)]               # túnel da turbina
cuts += [box((sx * .52, -2.02, .505), (.44, .20, .150), DARK) for sx in (-1, 1)]
cuts += [box((sx * .36, 1.10 - k * .078, .855), (.34, .034, .16), DARK, rot=(-.6, 0, 0)) for sx in (-1, 1) for k in range(5)]
cuts += [prism(chaikin([(-.60, .45), (-.47, .45), (-.56, .82), (-.76, .82)], (.12,), True), 'X', sx * .80, sx * 1.0, DARK) for sx in (-1, 1)]
cuts += [box((sx * .905, .692, .545 + k * .042), (.07, .105, .015), DARK, rot=(sx * 0, sx * .5, 0)) for sx in (-1, 1) for k in range(5)]
cuts += [box((sx * .885, -.285, .775), (.05, .165, .055), DARK) for sx in (-1, 1)]                    # rebaixo da maçaneta
cut(low, cuts)
g = .0085                                                                    # vãos de porta, capô e tampas
lines = []
for sx in (-1, 1):
    lines += [box((sx * .90, .575, .55), (.09, g, .66), DARK, rot=(.05, 0, 0)), box((sx * .90, -.425, .56), (.09, g, .68), DARK, rot=(-.06, 0, 0)),
              box((sx * .90, .075, .245), (.09, 1.02, g), DARK), box((sx * .700, 1.36, .78), (g, 1.12, .34), DARK), box((sx * .66, -1.70, .96), (g, .38, .10), DARK)]
lines += [box((0, 1.90, .70), (1.40, g, .07), DARK), box((0, .82, .87), (1.40, g, .07), DARK), box((0, -1.88, .955), (1.32, g, .06), DARK), box((0, 2.01, .245), (1.7, g, .12), DARK)]
cut(low, lines)
add(low, .006, 2, ang=33)

# --- cabine: domo em seções horizontais, casca fina, janelas recortadas ---------------------
def dome(off, z0, mat, name='dome'):
    lv = [(z0, ring((z0 - .86) / .402, off))] + [(z, ring((z - .86) / .402, off)) for z in np.linspace(.86, 1.262, 9) if z > z0 + .01]
    lv += [(1.262 + dz, ring(1, off, s)) for dz, s in ((.012, .975), (.022, .925), (.030, .83), (.036, .64), (.039, .36))]
    v = []; f = []; h = len(lv[0][1]); m = 2 * h - 2
    for z, r in lv: v += [(x, y, z - (off if z > 1.2 else 0)) for x, y in r] + [(-x, y, z - (off if z > 1.2 else 0)) for x, y in r[-2:0:-1]]
    for i in range(len(lv) - 1): f += [(i * m + k, i * m + (k + 1) % m, (i + 1) * m + (k + 1) % m, (i + 1) * m + k) for k in range(m)]
    return obj(name, v, f + [tuple(range(m)), tuple(range(len(v) - m, len(v)))], mat)
def windows(d):
    def P_(pts):
        c = np.mean(pts, 0); return chaikin([tuple(np.array(p) + (c - p) / np.linalg.norm(c - p) * d) for p in pts], (.09, .25), True)
    door = P_([(.555, .902), (-.015, 1.228), (-.400, 1.236), (-.420, .902)]); quarter = P_([(-.475, .905), (-.452, 1.236), (-.905, 1.224), (-1.345, .940), (-1.30, .915)])
    out = [prism(q, 'X', sx * .35, sx * 1.2, SEAL) for sx in (-1, 1) for q in (door, quarter)]
    return out + [prism(P_([(-.645, .885), (.645, .885), (.505, 1.232), (-.505, 1.232)]), 'Y', -.10, 1.3, SEAL), prism(P_([(-.665, .955), (.665, .955), (.505, 1.226), (-.505, 1.226)]), 'Y', -.92, -1.9, SEAL)]
cab = dome(0, .80, PAINT, 'cab'); cut(cab, dome(.020, .78, SEAL)); cut(cab, windows(0)); add(cab, .005, 2, ang=33)
seal = dome(.007, .80, SEAL, 'seal'); cut(seal, dome(.018, .78, SEAL)); cut(seal, windows(.022)); add(seal)
add(keep(dome(.013, .83, GLASS, 'vidro'), lambda q: q.calc_center_median().z < 1.25 and q.calc_center_median().z > .84), to='glass')
for k in range(6):                                                   # persiana do vidro traseiro
    t = .16 + k * .142; add(box((0, -1.0 - t * .62, 1.292 - t * .337), (1.08 + t * .30, .125, .010), CARBON, rot=(.17, 0, 0)), .003, 1)
add(box((.575, -1.33, 1.128), (.028, .74, .05), CARBON, rot=(.495, 0, 0)), .004, 1, mir=True); add(box((0, -1.33, 1.128), (.022, .72, .04), CARBON, rot=(.495, 0, 0)), .004, 1)
scoop = prism([(-.08, 1.28), (-.54, 1.29), (-.54, 1.315), (-.40, 1.372), (-.13, 1.378), (-.10, 1.362)], 'X', -.18, .18, PAINT, .86, (-.3, 1.28))
cut(scoop, box((0, -.08, 1.335), (.29, .24, .048), DARK)); add(scoop, .008, 2)
add(tube([(.34, -.78, 1.296), (.35, -.86, 1.48), (.37, -.99, 1.70), (.39, -1.13, 1.88)], .0045, DARK, 6), to='antenna')
add(revolve((.34, -.78, 1.294), (0, 0, 1), [(.022, 0), (.018, .02), (.007, .05)], 12, CARBON), to='antenna')
for sx in (1, -1):                                                   # limpadores
    add(tube([(sx * .10 + .22, .800, .885), (sx * .10 + .06, .745, .915), (sx * .10 - .32, .640, .972)], .006, SEAL, 6)); add(cyl((sx * .10 + .22, .800, .875), (sx * .10 + .22, .800, .897), .016, SEAL, 10))

# --- interior: gaiola, bancos, painel e piloto -----------------------------------------------
for sx in (1, -1):
    for q in ([(.665, -.50, .32), (.650, -.50, .88), (.560, -.50, 1.190), (.500, -.50, 1.222)], [(.500, -.50, 1.222), (.485, -.02, 1.222), (.500, .06, 1.200), (.630, .52, .915), (.655, .56, .36)],
              [(.505, -.50, 1.205), (.620, -1.30, .90)], [(.660, -.50, .40), (.665, .54, .72)], [(.660, -.50, .72), (.665, .54, .40)]): add(tube([(sx * a, b, c) for a, b, c in q], .019, METAL, 10))
add(tube([(-.50, -.50, 1.222), (.50, -.50, 1.222)], .019, METAL, 10)); add(tube([(-.485, .02, 1.218), (.485, .02, 1.218)], .019, METAL, 10)); add(tube([(-.655, -.51, .42), (.545, -.51, 1.19)], .019, METAL, 10)); add(tube([(-.65, -.51, .82), (.65, -.51, .82)], .019, METAL, 10))
add(prism(chaikin([(.62, .66), (.64, .868), (.50, .898), (.35, .862), (.33, .70)], (.15,), True), 'X', -.675, .675, SEAL)); add(box((-.34, .345, .905), (.42, .17, .035), SEAL), .012, 2)
for k in range(9): add(box((-.34 + (k - 4) * .034, .330, .842), (.028, .012, .018 + .004 * k), STRIP if k < 6 else LENS))
for i in range(3):
    for j in range(3): add(box((.0 + (i - 1) * .055, .332, .745 + j * .045), (.030, .012, .018), (LENS, TAIL, STRIP)[(i + j) % 3]))
c_, ax = Vector((-.34, .195, .815)), Vector((0, -.90, .42)).normalized(); u_ = Vector((1, 0, 0)); w_ = ax.cross(u_)
add(tube([c_ + (u_ * math.cos(a) + w_ * math.sin(a)) * .150 for a in np.linspace(0, 2 * math.pi, 33)], .014, SEAL, 8)); add(cyl(c_, c_ - ax * .22, .020, METAL, 10)); add(revolve(c_, ax, [(.045, -.012), (.045, .006), (0, .010)], 16, ACCENT))
for a in (0, math.pi, -math.pi / 2): add(tube([c_, c_ + (u_ * math.cos(a) + w_ * math.sin(a)) * .150], .010, METAL, 6))
for sx in (1, -1):
    x = sx * .34
    add(prism(chaikin([(.10, .36), (.10, .50), (-.26, .47), (-.44, 1.04), (-.53, 1.06), (-.44, .36)], (.12, .25), True), 'X', x - .20, x + .20, FABRIC), .03, 2)
    for q in (1, -1): add(prism(chaikin([(.06, .44), (.04, .60), (-.24, .62), (-.30, .90), (-.46, .92), (-.40, .42)], (.15, .25), True), 'X', x + q * .195, x + q * .235, CARBON), .008, 1); add(box((x + q * .16, -.40, 1.05), (.045, .15, .16), CARBON, rot=(-.25, 0, q * .35)), .012, 1)
D_ = Vector((-.34, 0, 0))
add(revolve(D_ + Vector((0, -.255, .47)), (0, -.20, 1), [(.10, 0), (.155, .08), (.172, .22), (.190, .36), (.165, .45), (.080, .50), (.060, .54)], 20, FABRIC))
H_ = D_ + Vector((0, -.295, 1.085)); sph = lambda r, k=1.: [(r * math.sin(a), -r * math.cos(a) * k) for a in np.linspace(.0, math.pi, 15)]
add(revolve(H_, (0, 0, 1), sph(.126, 1.02), 28, ACCENT)); add(keep(revolve(H_, (0, 0, 1), sph(.131, 1.02), 36), lambda q: (q.calc_center_median() - H_).normalized().y > .34 and -.35 < (q.calc_center_median() - H_).z / .131 < .42, GLASS))
add(prism([(-.19, .985), (-.13, .965), (-.13, 1.035), (-.17, 1.05)], 'X', -.40, -.28, ACCENT), .012, 2)
for q in (1, -1):
    add(tube([D_ + Vector((q * .165, -.27, .93)), D_ + Vector((q * .235, -.12, .83)), D_ + Vector((q * .225, .02, .79)), D_ + Vector((q * .150, .170, .845))], .046, FABRIC, 12)); add(revolve(D_ + Vector((q * .150, .185, .850)), (0, 0, 1), sph(.045), 12, ACCENT))
    add(tube([D_ + Vector((q * .10, -.46, .985)), D_ + Vector((q * .085, -.27, 1.00)), D_ + Vector((q * .075, -.115, .87)), D_ + Vector((q * .02, -.085, .66))], .017, ACCENT, 6))
# motor sob a persiana
add(revolve((0, -.95, .90), (0, -1, 0), [(.0, 0), (.13, .02), (.165, .06), (.165, .16), (.150, .18), (.150, .30), (.172, .33), (.172, .42), (.14, .46), (.14, .60)], 28, METAL))
for sx in (1, -1): add(tube([(sx * .16, -1.02, .94), (sx * .33, -1.06, .97), (sx * .38, -1.24, .95), (sx * .30, -1.44, .92)], .038, METAL, 12)); add(tube([(sx * .10, -1.0, 1.02), (sx * .22, -1.16, 1.06), (sx * .12, -1.36, 1.03)], .018, ACCENT, 8)); add(box((sx * .40, -1.42, .90), (.10, .14, .10), CARBON), .01, 1)

# --- para-lamas alargados, com aba e rebites --------------------------------------------------
def blister(yc, R, out):
    prof = [(.172, .835), (.146, .893), (.108, out - .048), (.072, out - .015), (.030, out - .002), (.005, out), (0, out - .006), (.002, out - .030), (.014, out - .034), (.016, .80)]
    a0 = math.asin((.205 - WR) / R); n = 44; G_ = []
    for t in np.linspace(a0, math.pi - a0, n):
        c, s = math.cos(t), math.sin(t); sq = (abs(c) ** 2.8 + abs(s) ** 2.8) ** (-1 / 2.8); row = []
        for i, (dr, x) in enumerate(prof):
            r = (R + dr) * (1 + (sq - 1) * min(1, dr / .09)); y, z = yc + r * c, WR + r * s; crest = col(9, y)
            if i == 0: k = min(max((z - crest + .10) / .10, 0), 1); x = x + (.775 - x) * k * k * (3 - 2 * k); lim = crest - .012
            else: lim = crest - .004 - max(0, x - .80) * .26
            row.append(Vector((x, y, max(min(z, lim), .20))))
        G_.append(row)
    m = len(prof); v = [q for r in G_ for q in r]
    f = [(i * m + k, i * m + (k + 1) % m, (i + 1) * m + (k + 1) % m, (i + 1) * m + k) for i in range(n - 1) for k in range(m)]; fm = [DARK if k >= m - 2 else PAINT for i in range(n - 1) for k in range(m)]
    add(obj('flare', v, f + [tuple(range(m)), tuple(range(len(v) - m, len(v)))], PAINT, fm + [PAINT, PAINT]), mir=True)
    for i in range(3, n - 3, 3):
        q = G_[i][1].lerp(G_[i][2], .45); nn = (G_[i + 1][1] - G_[i - 1][1]).cross(G_[i][2] - G_[i][1]).normalized(); nn = nn if nn.x + nn.z > 0 else -nn; add(revolve(q, nn, [(.0095, -.004), (.0085, .003), (.004, .006), (0, .0065)], 8, METAL), mir=True)
blister(FY, .392, .988); blister(RY, .406, 1.022)

# --- saias, lâmina dianteira, difusor ------------------------------------------------------
add(prism(chaikin([(.80, .155), (-.74, .155), (-.74, .25), (.80, .25)], (.1,), True), 'X', .80, .958, CARBON), .012, 2, mir=True)
add(box((.962, .03, .205), (.012, 1.44, .014), STRIP), mir=True)
for k in range(3): add(box((.955, .55 - k * .55, .175), (.03, .10, .05), METAL), .006, 1, mir=True)
add(prism([(-.93, 1.60), (.93, 1.60), (.93, 2.02), (.74, 2.26), (-.74, 2.26), (-.93, 2.02)], 'Z', .148, .168, CARBON), .005, 1, to='split')
add(prism([(-.93, 2.02), (-.74, 2.26), (.74, 2.26), (.93, 2.02), (.90, 2.01), (.72, 2.235), (-.72, 2.235), (-.90, 2.01)], 'Z', .160, .186, ACCENT), .003, 1, to='split')
add(prism([(2.02, .17), (2.17, .17), (2.06, .43), (1.98, .43)], 'X', .885, .90, CARBON), .004, 1, mir=True, to='split')
for x in (.55, -.55): add(cyl((x, 2.20, .165), (x, 2.04, .30), .008, METAL, 8), to='split')
for z, l in ((.315, .20), (.385, .15)): add(prism([(1.98 - l, z), (1.98 + .02, z), (1.98 + .02, z + .006), (1.98 - l, z + .012 + l * .28)], 'X', .80, .945, CARBON), .002, 1, mir=True)
add(prism([(-1.72, .16), (-2.14, .34), (-2.14, .355), (-1.72, .18)], 'X', -.80, .80, CARBON))
for x in (.10, .28, .46, .64, .79): add(prism([(-1.70, .15), (-2.15, .20), (-2.17, .37), (-2.10, .39), (-1.78, .27)], 'X', x, x + .012, CARBON), .002, 1, mir=True)
add(box((0, -2.13, .285), (.10, .02, .045), TAIL), .006, 1)
add(box((.90, 0, .20), (.24, .008, .27), ACCENT), .003, 1, to='flap'); add(box((.90, .008, .325), (.24, .012, .03), METAL), .003, 1, to='flap')

# --- frente --------------------------------------------------------------------------------
for sx in (1, -1):
    for x, w in ((.520, .175), (.330, .175)):                         # farol: caixa cromada, lente recuada e aro
        add(box((sx * x, 2.045, .487), (w, .05, .128), SEAL), .008, 2)
        add(box((sx * x, 2.068, .487), (w - .022, .02, .104), METAL), .008, 2); add(box((sx * x, 2.074, .487), (w - .036, .02, .090), HEAD), .010, 3)
add(box((0, 2.048, .487), (.46, .012, .138), MESH)); add(box((0, 2.066, .487), (.46, .02, .010), METAL), .003, 1); add(box((0, 2.078, .487), (.10, .014, .055), ACCENT), .005, 2)
add(box((0, 2.134, .588), (1.24, .012, .011), STRIP))                 # filete de LED
add(box((0, 1.945, .312), (1.20, .03, .135), MESH)); add(box((0, 1.99, .312), (1.20, .012, .010), SEAL))
for x in np.linspace(-.50, .50, 7): add(box((x, 1.99, .31), (.010, .05, .13), SEAL))
add(tube([(-.57, 1.86, .74), (-.53, 1.93, .782), (.53, 1.93, .782), (.57, 1.86, .74)], .014, METAL, 12))
for x in (-.405, -.135, .135, .405):                                 # faróis de rally sobre o capô
    add(revolve((x, 1.87, .862), (0, 1, 0), [(0, -.095), (.040, -.092), (.075, -.060), (.096, .005), (.104, .020), (.107, .046), (.103, .054), (.096, .052), (.093, .034)], 36, 0, [SEAL, SEAL, SEAL, SEAL, METAL, METAL, METAL, SEAL], caps=False))
    add(revolve((x, 1.87, .862), (0, 1, 0), [(.095, .030), (.070, .044), (.035, .051), (0, .053)], 36, HEAD, caps=False))
    add(cyl((x, 1.905, .785), (x, 1.88, .775), .016, METAL, 10)); add(prism([(x - .028, .745), (x + .028, .745), (x + .018, .790), (x - .018, .790)], 'Y', 1.86, 1.90, METAL), .004, 1)
    for q in (1, -1): add(tube([(x + q * .055, 1.90, .775), (x + q * .100, 1.875, .815)], .006, METAL, 6))
    add(tube([(x, 1.80, .82), (x * .96, 1.76, .77), (x * .9, 1.74, .735)], .007, SEAL, 6))
add(prism([(1.60, .70), (.88, .82), (.83, .895), (1.00, .925), (1.48, .825)], 'X', -.18, .18, PAINT, .85, (1.2, .78)), .022, 4)
add(box((0, 1.03, .918), (.21, .055, .025), DARK, rot=(-.26, 0, 0)), .004, 1)
for sx in (1, -1):
    for k in range(5): add(box((sx * .36, 1.092 - k * .078, .862 + k * .0085), (.33, .040, .006), PAINT, rot=(-.42, 0, 0)), .002, 1)
    add(revolve((sx * .60, 1.76, .752), (0, .12, 1), [(.026, -.01), (.026, .008), (.010, .012), (.007, .036), (0, .037)], 14, METAL)); add(tube([(sx * .60 + .018 * math.cos(a), 1.745 + .03 * math.sin(a), .780) for a in np.linspace(0, 6.28, 14)], .0025, ACCENT, 5))
add(tube([(.62, 2.13, .30), (.62, 2.19, .30), (.62, 2.215, .275), (.62, 2.19, .245), (.62, 2.12, .25)], .011, ACCENT, 10))

# --- laterais ------------------------------------------------------------------------------
mir = prism(chaikin([(.52, .952), (.40, .942), (.385, 1.052), (.44, 1.068), (.50, 1.040)], (.15, .25), True), 'X', .845, 1.025, PAINT, .84, (.44, 1.0)); add(mir, .010, 2, mir=True)
add(box((.935, .384, 1.000), (.135, .010, .080), GLASS), .004, 1, mir=True); add(prism([(.47, .885), (.40, .885), (.42, .965), (.47, .965)], 'X', .76, .875, SEAL), .006, 1, mir=True)
add(box((.888, -.285, .782), (.016, .15, .020), SEAL), .005, 2, mir=True); add(revolve((.878, -.375, .72), (1, 0, 0), [(.013, 0), (.013, .008), (0, .009)], 12, METAL), mir=True)
for k in range(5): add(box((.878, -.610 - k * .010, .50 + k * .066), (.035, .17, .010), CARBON, rot=(0, .5, 0)), .002, 1, mir=True)
add(revolve((.872, -1.02, .895), (1, 0, .75), [(.055, -.01), (.055, .010), (.044, .014), (.040, .008), (0, .008)], 24, METAL)); add(box((.884, -1.02, .904), (.004, .012, .06), SEAL, rot=(0, .64, 0)))

# --- traseira ------------------------------------------------------------------------------
for i in range(18):                                                  # lanternas em pixels
    x = (i - 8.5) * .079
    for j in range(3):
        if abs(x) < .20 and j != 1: continue
        add(box((x, -1.978, .672 + j * .063), (.068, .024, .052), TAIL if not (abs(x) > .52 and j == 0) else LENS), .006, 2)
for sx in (1, -1): add(box((sx * .52, -1.945, .505), (.43, .012, .145), MESH)); add(box((sx * .735, -2.02, .60), (.05, .02, .02), LENS), .004, 1)
add(revolve((0, -1.60, .50), (0, -1, 0), [(.200, 0), (.205, .30), (.198, .52), (.180, .60), (.168, .60), (.176, .50), (.168, .20), (0, .18)], 44, 0,
            [METAL, METAL, METAL, METAL, DARK, DARK, JET]))
add(revolve((0, -1.99, .50), (0, -1, 0), [(.232, -.02), (.236, .02), (.224, .028), (.206, .02)], 44, SEAL, caps=False))
for k in range(18):                                                  # pétalas da turbina
    a = 2 * math.pi * k / 18
    o = box((0, 0, 0), (.050, .20, .010), METAL); o.data.transform(Matrix.Translation((0, -2.12, .50)) @ Matrix.Rotation(a, 4, 'Y') @ Matrix.Translation((0, 0, .200)) @ Matrix.Rotation(.13, 4, 'X')); add(o, .003, 1)
    o = cyl((0, 0, 0), (0, -.09, -.012), .006, METAL, 6); o.data.transform(Matrix.Translation((0, -2.03, .50)) @ Matrix.Rotation(a + .17, 4, 'Y') @ Matrix.Translation((0, 0, .214))); add(o)
add(revolve((0, -1.78, .50), (0, -1, 0), [(.05, 0), (.045, .10), (0, .22)], 18, METAL))
for k in range(12):
    a = 2 * math.pi * k / 12; o = box((0, 0, 0), (.005, .05, .13), METAL); o.data.transform(Matrix.Translation((0, -1.80, .50)) @ Matrix.Rotation(a, 4, 'Y') @ Matrix.Translation((0, 0, .11)) @ Matrix.Rotation(.5, 4, 'Z')); add(o)
for x in (.46, .56): add(revolve((x, -1.90, .455), (0, -1, 0), [(.040, 0), (.043, .22), (.040, .226), (.034, .22), (.032, .05), (0, .05)], 24, METAL, [METAL, METAL, METAL, SEAL, DARK]), mir=True)
for k in range(5): add(box((0, -1.70 - k * .034, .968), (.80, .012, .010), SEAL, rot=(.5, 0, 0)))
# aerofólio duplo
def foil(yc, zc, chord, span, ang, mat, th=.028):
    pr = [(.5, .0), (.485, .30), (.42, .60), (.30, .86), (.12, 1.), (-.10, .92), (-.32, .60), (-.5, .12), (-.5, 0), (-.25, -.10), (.05, -.20), (.33, -.28), (.46, -.20)]
    ca, sa = math.cos(ang), math.sin(ang)
    pts = [(yc + (y * chord) * ca - (z * th) * sa, zc + (y * chord) * sa + (z * th) * ca) for y, z in pr]
    return prism(pts, 'X', -span, span, mat)
add(foil(-1.93, 1.30, .36, .88, -.13, PAINT), .004, 1, to='wing'); add(foil(-2.07, 1.40, .17, .88, -.42, ACCENT), .003, 1, to='wing')
add(foil(-1.96, 1.12, .20, .84, -.10, CARBON), .003, 1, to='wing')
ep = prism(chaikin([(-1.70, 1.05), (-2.12, 1.05), (-2.20, 1.20), (-2.20, 1.47), (-2.00, 1.45), (-1.72, 1.335)], (.12, .25), True), 'X', .88, .896, PAINT)
cut(ep, [box((.888, -1.80 - k * .045, 1.285 - k * .002), (.05, .014, .075), DARK, rot=(-.5, 0, 0)) for k in range(4)]); add(ep, .003, 1, mir=True, to='wing')
for y, z in ((-1.93, 1.30), (-2.07, 1.40), (-1.96, 1.12)): add(revolve((.896, y, z), (1, 0, 0), [(.012, 0), (.012, .005), (0, .006)], 8, METAL), mir=True, to='wing')
add(box((0, -2.150, 1.442), (1.76, .006, .030), CARBON), to='wing')
for x in (.42,): add(prism([(-1.66, .93), (-1.90, .93), (-2.02, 1.29), (-1.86, 1.29)], 'X', x, x + .016, CARBON), .004, 1, mir=True, to='wing')
add(box((0, -2.155, 1.402), (1.50, .008, .012), TAIL), to='wing')

body = join(P, 'body')

# --- suspensão -----------------------------------------------------------------------------
# manga de eixo: origem no centro da roda, lado externo em +X
add(revolve((-.02, 0, 0), (1, 0, 0), [(.165, -.012), (.165, .012)], 40, METAL), to='hub')
add(revolve((-.02, 0, 0), (1, 0, 0), [(.075, -.03), (.075, .05), (.05, .06)], 20, CARBON), to='hub')
for k in range(20):
    a = 2 * math.pi * k / 20; add(cyl((-.035, .125 * math.cos(a), .125 * math.sin(a)), (.005, .125 * math.cos(a), .125 * math.sin(a)), .008, DARK, 6), to='hub')
cal = prism([(.085, -.075), (.180, -.095), (.200, 0), (.180, .095), (.085, .075), (.10, 0)], 'X', -.062, .024, ACCENT); add(cal, .008, 2, to='hub')
add(prism([(-.035, -.135), (.035, -.135), (.05, 0), (.035, .14), (-.035, .14), (-.05, 0)], 'X', -.135, -.05, METAL), .01, 2, to='hub')
for z in (OUT_LO[1] - WZ, OUT_UP[1] - WZ): add(revolve((OUT_LO[0] - WX, 0, z - .03), (0, 0, 1), [(.026, 0), (.030, .03), (.026, .06)], 14, CARBON), to='hub')
add(tube([(-.12, -.05, .02), (-.20, -.13, -.02), (-.34, -.15, .0)], .012, METAL, 8), to='hub')
# braço em A
for s_ in (1, -1): add(tube([(0, s_ * .15, 0), (.12, s_ * .085, 0), (ARM - .02, s_ * .014, 0)], .017, METAL, 10), to='arm'); add(cyl((0, s_ * .185, 0), (0, s_ * .115, 0), .026, CARBON, 14), to='arm')
add(tube([(.12, -.085, 0), (.12, .085, 0)], .012, METAL, 8), to='arm'); add(revolve((ARM, 0, -.025), (0, 0, 1), [(.030, 0), (.034, .025), (.030, .05)], 16, METAL), to='arm')
# mola de comprimento 1 (o jogo escala em Z) e amortecedor telescópico
add(tube([(.056 * math.cos(t * 2 * math.pi * 7), .056 * math.sin(t * 2 * math.pi * 7), t) for t in np.linspace(0, 1, 113)], .0085, ACCENT, 7), to='spring')
add(revolve((0, 0, 0), (0, 0, -1), [(.022, -.03), (.040, 0), (.068, .012), (.068, .026), (.034, .034), (.034, .22), (.022, .23)], 20, METAL, [CARBON, CARBON, METAL, METAL, ACCENT, METAL]), to='damper')
add(revolve((0, 0, 0), (0, 0, 1), [(.024, -.03), (.030, 0), (.068, .055), (.068, .070), (.015, .076), (.015, .42)], 18, METAL, [CARBON, CARBON, METAL, METAL, METAL]), to='rod')
obs = {n: join(L, n) for n, (L, o) in PARTS.items()}
for n, (L, o) in PARTS.items(): obs[n].data.transform(Matrix.Translation(-Vector(o)))

# --- roda ----------------------------------------------------------------------------------
W = []; hw = .135
half = [(.222, .128), (.246, .136), (.262, .141), (.266, .1435), (.286, .1435), (.290, .141), (.312, .137), (.330, .124), (WR - .005, .108), (WR - .001, .080)]
W.append(revolve((0, 0, 0), (1, 0, 0), [(r, -x) for r, x in half] + [(r, x) for r, x in half[::-1]], 72, RUBBER, caps=False))
for k in range(44):                                                  # blocos da banda de rodagem
    a = 2 * math.pi * k / 44
    for x, sk, da, sz in ((-.050, .42, 0, (.044, .030, .012)), (0, -.25, .07, (.040, .032, .012)), (.050, .42, 0, (.044, .030, .012)), (-.104, 0, .07, (.050, .026, .014)), (.104, 0, .07, (.050, .026, .014))):
        o = box((0, 0, 0), sz, RUBBER); o.data.transform(Matrix.Rotation(a + da, 4, 'X') @ Matrix.Translation((x, 0, WR + (.003 if abs(x) < .1 else -.005))) @ Matrix.Rotation(sk, 4, 'Z') @ Matrix.Rotation(-math.copysign(.42, x) * (abs(x) > .1) * -1, 4, 'Y')); W.append(o)
W.append(revolve((0, 0, 0), (1, 0, 0), [(.224, -hw + .010), (.232, -hw + .018), (.212, .0), (.206, .030), (.210, .070), (.219, hw - .022), (.224, hw - .010), (.238, hw - .006), (.241, hw + .004), (.236, hw + .008), (.222, hw + .002), (.212, hw - .014), (.204, .070), (.200, .030), (.198, .0)], 64, METAL, caps=False))
for k in range(28): a = 2 * math.pi * k / 28; W.append(revolve((hw - .008, .2165 * math.cos(a), .2165 * math.sin(a)), (1, 0, 0), [(.0055, 0), (.0055, .007), (.003, .010), (0, .010)], 6, METAL))
def spoke(a0, a1):                                                   # raio côncavo com friso central
    st = [(.046, .021, .104, .050), (.085, .0165, .094, .044), (.125, .0135, .085, .040), (.165, .0135, .083, .038), (.196, .017, .092, .046), (.212, .022, .101, .055)]
    v = []; f = []; m = 7
    for i, (r, w, x, d) in enumerate(st):
        a = a0 + (a1 - a0) * i / (len(st) - 1); er, et = Vector((0, math.cos(a), math.sin(a))), Vector((0, -math.sin(a), math.cos(a)))
        for q, xx in ((-1, x - d), (-1, x - .010), (-.66, x), (0, x - .005), (.66, x), (1, x - .010), (1, x - d)): v.append(er * r + et * w * q + Vector((xx, 0, 0)))
    for i in range(len(st) - 1): f += [(i * m + k, i * m + (k + 1) % m, (i + 1) * m + (k + 1) % m, (i + 1) * m + k) for k in range(m)]
    return obj('raio', v, f + [tuple(range(m)), tuple(range(len(v) - m, len(v)))], RIM)
for k in range(7):
    a = 2 * math.pi * k / 7; W += [spoke(a - .16, a - .27), spoke(a + .16, a + .27)]
W.append(revolve((0, 0, 0), (1, 0, 0), [(.070, .030), (.072, .098), (.064, .106), (.036, .104), (.034, .122), (.028, .127), (0, .127)], 32, RIM, [RIM, RIM, RIM, METAL, METAL, ACCENT]))
for k in range(5): a = 2 * math.pi * (k + .5) / 5; W.append(revolve((0, .050 * math.cos(a), .050 * math.sin(a)), (1, 0, 0), [(.0095, .08), (.0095, .118), (.006, .122), (0, .122)], 6, METAL))
W.append(cyl((.10, .185, .0), (.135, .222, .0), .004, SEAL, 6))
wheel = join(W, 'wheel')

bake_ao([body], .45, 64); bake_ao([wheel, obs['wing'], obs['hub'], obs['split']], .15, 32); bake_ao([obs[n] for n in ('arm', 'spring', 'damper', 'rod', 'antenna', 'flap')], .06, 16)
export([body, wheel, *obs.values()], 'car.bin', dict(
    front=FY, rear=RY, track=WX, wheel=WR, arm=ARM, inLo=IN_LO, inUp=IN_UP, outLo=OUT_LO, outUp=OUT_UP, top=TOP, topF=TOP_F, bot=BOT, springBase=.062, springTop=.02,
    wing=PARTS['wing'][1], split=PARTS['split'][1], antenna=PARTS['antenna'][1], flapX=.90, flapZ=.33, flapBack=.47))


# --- montagem para conferência: a carroceria sobe ou desce `lift` e as rodas ficam no chão --------
def pose(lift, dx=0, hide_body=False):
    made = []
    def put(src, M):
        o = bpy.data.objects.new('i', src.data); o.matrix_world = M; bpy.context.collection.objects.link(o); made.append(o)
    base = Matrix.Translation((dx, 0, lift))
    if not hide_body: put(body, base); put(obs['wing'], base @ Matrix.Translation(PARTS['wing'][1])); [put(obs[n], base @ Matrix.Translation(PARTS[n][1])) for n in ('antenna', 'split')]
    for sx in (1, -1):
        F = Matrix.Translation((dx, 0, 0)) @ Matrix.Scale(sx, 4, (1, 0, 0))
        for y in (FY, RY):
            put(wheel, F @ Matrix.Translation((WX, y, WZ))); put(obs['hub'], F @ Matrix.Translation((WX, y, WZ)))
            if not hide_body: put(obs['flap'], F @ Matrix.Translation((.90, y - .47, .33 + lift)))
            for a, b in ((IN_LO, OUT_LO), (IN_UP, OUT_UP)):
                d = Vector((b[0] - a[0], 0, b[1] - a[1] - lift)); put(obs['arm'], F @ Matrix.Translation((a[0], y, a[1] + lift)) @ Matrix.Rotation(-math.atan2(d.z, d.x), 4, 'Y') @ Matrix.Scale(d.length / ARM, 4, (1, 0, 0)))
            tp = TOP_F if y > 0 else TOP; t, q = Vector((tp[0], y, tp[1] + lift)), Vector((BOT[0], y, BOT[1])); R = (t - q).to_track_quat('Z', 'Y').to_matrix().to_4x4()
            put(obs['damper'], F @ Matrix.Translation(t) @ R); put(obs['rod'], F @ Matrix.Translation(q) @ R); put(obs['spring'], F @ Matrix.Translation(q) @ R @ Matrix.Translation((0, 0, .062)) @ Matrix.Scale((t - q).length - .082, 4, (0, 0, 1)))
    return made


for o in (body, wheel, *obs.values()): o.hide_render = True
pose(0); pose(.10, 5); pose(-.05, 10, True)
preview('car', [((3.7, 4.9, 1.5), (0, .1, .55), 52), ((-3.4, -4.8, 1.7), (0, -.1, .6), 52), ((3.6, .1, .95), (0, 0, .62), 34), ((-1.5, 2.6, 1.75), (-.15, .0, .85), 50)], res=(1200, 750))
