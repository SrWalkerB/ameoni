"""Kit da cidade: prédios, passarela, poste, pórtico e trânsito. Frente dos prédios em Y=0, virada para -Y (a rua)."""
import os, sys, random
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import *

FACADE, CONC, METAL, DARK, NEON, NEON2, SHOP, CURTAIN, LAMP, BEACON, CABLE, PAINT, GLASS, TAIL, HEAD, RUBBER = range(16)
reset({FACADE: (.20, .22, .27, 0, .6, 0), CONC: (.32, .32, .34, 0, .8, 0), METAL: (.3, .32, .35, .8, .45, 0), DARK: (.03, .03, .04, 0, .7, 0),
       NEON: (.1, .9, 1, 0, .4, 3), NEON2: (1, .1, .55, 0, .4, 3), SHOP: (1, .75, .4, 0, .4, 1.2), CURTAIN: (.05, .09, .14, .3, .1, 0),
       LAMP: (1, .8, .55, 0, .4, 5), BEACON: (1, .05, .03, 0, .4, 5), CABLE: (.02, .02, .02, 0, .8, 0), PAINT: (.5, .5, .55, 0, .35, 0),
       GLASS: (.01, .012, .02, 0, .05, 0), TAIL: (1, .04, .02, 0, .3, 4), HEAD: (1, .95, .8, 0, .3, 4), RUBBER: (.02, .02, .02, 0, .85, 0)})
R = random.Random(7)
OUTL = []


def B(x0, x1, y0, y1, z0, z1, m, bv=0):
    o = box(((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2), (x1 - x0, y1 - y0, z1 - z0), m)
    return bevel(o, bv, 1) if bv else o


def roof(P, x0, x1, y0, y1, z, n=7):
    """Casa de máquinas, caixas d'água, dutos, antenas e luz de balizamento."""
    P.append(B(x0, x1, y0, y0 + .4, z, z + 1.1, CONC)); P.append(B(x0, x1, y1 - .4, y1, z, z + 1.1, CONC))
    P.append(B(x0, x0 + .4, y0, y1, z, z + 1.1, CONC)); P.append(B(x1 - .4, x1, y0, y1, z, z + 1.1, CONC))
    for _ in range(n):
        w, d, h = R.uniform(1.4, 4), R.uniform(1.4, 4), R.uniform(1, 3.4)
        x, y = R.uniform(x0 + 1, max(x0 + 1.1, x1 - 1 - w)), R.uniform(y0 + 1, max(y0 + 1.1, y1 - 1 - d))
        P.append(B(x, x + w, y, y + d, z, z + h, R.choice((CONC, METAL, METAL)), .06))
        if R.random() < .5: P.append(revolve((x + w / 2, y + d / 2, z + h), (0, 0, 1), [(w * .33, 0), (w * .33, .35), (w * .25, .36)], 14, DARK))
    x, y = R.uniform(x0 + 2, x1 - 2), R.uniform(y0 + 2, y1 - 2); h = R.uniform(7, 14)
    P.append(cyl((x, y, z), (x, y, z + h), .16, METAL, 6, .05)); P.append(box((x, y, z + h), (.4, .4, .4), BEACON))
    for k in range(3): P.append(box((x, y, z + h * (.4 + .18 * k)), (1.6 - k * .4, .06, .06), METAL))


def ground(P, x0, x1, d, h=4.6):
    """Térreo com lojas recuadas, pilares e marquise."""
    P.append(B(x0, x1, .9, d, 0, h, CONC)); n = max(2, round((x1 - x0) / 5)); w = (x1 - x0) / n
    for i in range(n):
        a = x0 + i * w
        P.append(B(a + .45, a + w - .45, .72, .92, .5, h - 1.1, SHOP)); P.append(B(a - .22, a + .22, .1, 1., 0, h, CONC, .05))
        P.append(B(a + .45, a + w - .45, .60, .8, h - 1.05, h - .45, DARK))
        if R.random() < .6:
            P.append(prism([(.6, h - 1.0), (-1.2, h - 1.5), (-1.2, h - 1.58), (.6, h - 1.12)], 'X', a + .4, a + w - .4, R.choice((DARK, METAL, NEON2)) if R.random() < .85 else NEON))
    P.append(B(x1 - .22, x1 + .0, .1, 1., 0, h, CONC)); P.append(B(x0, x1, -.35, 1., h - .35, h, CONC, .06)); P.append(B(x0, x1, -.40, -.34, h - .26, h - .14, NEON))


def acs(P, x0, x1, z0, z1, n, y=0):
    for _ in range(n):
        x, z = round(R.uniform(x0 + 1, x1 - 1) / 1.5) * 1.5, round(R.uniform(z0, z1) / 3.2) * 3.2 + .6
        P.append(B(x - .45, x + .45, y - .55, y, z, z + .7, METAL, .04)); P.append(revolve((x, y - .55, z + .35), (0, -1, 0), [(.27, 0), (.27, .03), (.2, .02)], 12, DARK))


def pipes(P, x, y, z0, z1, n=3):
    for k in range(n):
        xx = x + k * .42; P.append(cyl((xx, y - .22, z0), (xx, y - .22, z1), .13, METAL, 8))
        for z in np.arange(z0 + 3, z1, 7.): P.append(B(xx - .19, xx + .19, y - .3, y, z, z + .16, DARK))


def done(name, P): OUTL.append(join(P, name, 30))


# A: lâmina com nervuras verticais
P = []; ground(P, -12, 12, 18); P.append(B(-12, 12, 0, 18, 4.6, 66, FACADE))
for i in range(9): x = -12 + i * 3; P.append(B(x - .22, x + .22, -.65, .1, 4.6, 69, CONC))
for z in (22, 44): P.append(B(-12.3, 12.3, -.9, 18.3, z, z + 1.3, CONC, .08))
P.append(B(-9, 9, 3, 16, 66, 78, CURTAIN)); P.append(B(-9.2, 9.2, 2.8, 16.2, 77.4, 78.2, NEON2)); roof(P, -12, 12, 0, 18, 66, 4); roof(P, -9, 9, 3, 16, 78.2, 5); acs(P, -11, 11, 7, 60, 16); done('lamina', P)
# B: escalonado com filetes de neon
P = []; ground(P, -14, 14, 22); P.append(B(-14, 14, 0, 22, 4.6, 20, FACADE)); roof(P, -14, 14, 0, 22, 20, 5)
P.append(B(-10.5, 10.5, 2.5, 20, 20, 58, CURTAIN)); P.append(B(-7, 7, 5, 17, 58, 96, FACADE)); roof(P, -10.5, 10.5, 2.5, 20, 58, 4); roof(P, -7, 7, 5, 17, 96, 5)
for x, y, z0, z1 in ((10.5, 2.5, 20, 58), (7, 5, 58, 96)):
    for s in (-1, 1): P.append(B(s * x - .16, s * x + .16, y - .2, y + .16, z0, z1, NEON))
for z in np.arange(25, 57, 6.4): P.append(B(-10.7, 10.7, 2.2, 2.6, z, z + .5, METAL))
P.append(cyl((0, 11, 96), (0, 11, 122), .5, METAL, 8, .1)); P.append(box((0, 11, 122), (.8, .8, .8), BEACON)); acs(P, -13, 13, 6, 18, 8); done('escalonado', P)
# C: torre de cápsulas
P = []; ground(P, -9, 9, 16); P.append(B(-7.6, 7.6, 1.6, 15, 4.6, 54, CONC))
for iz in range(15):
    for ix in range(4):
        if R.random() < .08: continue
        x = -7.0 + ix * 4.66; z = 5.0 + iz * 3.25; pr = R.uniform(-.2, 1.1); c = B(x - 2.12, x + 2.12, -1.0 - pr, 2, z, z + 2.9, PAINT if R.random() < .8 else METAL, .16); P.append(c)
        P.append(revolve((x, -.99 - pr, z + 1.45), (0, -1, 0), [(.98, 0), (.98, .13), (.80, .13), (.78, .03)], 20, METAL, caps=False)); P.append(revolve((x, -1.0 - pr, z + 1.45), (0, -1, 0), [(.80, 0), (.80, .04)], 20, SHOP if R.random() < .55 else GLASS))
P.append(B(-3, 3, 5, 12, 54, 66, CONC, .2)); roof(P, -7.6, 7.6, 1.6, 15, 54, 5); pipes(P, 7.7, 5, 4.6, 58, 2); done('capsulas', P)
# D: cilindro com anéis
P = []; ground(P, -10, 10, 20); prof = [(9.4, 4.6)]
P.append(revolve((0, 10, 0), (0, 0, 1), [(9.2, 4.6), (9.2, 74), (7.6, 78), (7.6, 84), (3, 88)], 40, CURTAIN))
for z in np.arange(9, 74, 6.5): P.append(revolve((0, 10, z), (0, 0, 1), [(9.2, 0), (9.95, .15), (9.95, .85), (9.2, 1.)], 40, CONC, caps=False))
for z in (21.6, 47.6, 73.6): P.append(revolve((0, 10, z), (0, 0, 1), [(10.02, 0), (10.12, .05), (10.12, .3), (10.02, .35)], 40, NEON, caps=False))
P.append(cyl((0, 10, 88), (0, 10, 112), .45, METAL, 8, .1)); P.append(box((0, 10, 112), (.8, .8, .8), BEACON)); done('cilindro', P)
# E: sobrado denso com sacadas
P = []; ground(P, -13, 13, 15); P.append(B(-13, 13, 0, 15, 4.6, 21, FACADE)); P.append(B(-13, -3, -1.6, 6, 10.6, 17.2, PAINT, .08)); P.append(B(-12.4, -3.6, -1.68, -1.55, 11.2, 16.6, SHOP))
for z in (7.8, 11, 14.2, 17.4):
    P.append(B(0, 12, -1.3, 0, z - .18, z, CONC)); P.append(B(0, 12, -1.3, -1.24, z + .95, z + 1.02, METAL))
    for k in range(17): P.append(B(k * .74, k * .74 + .05, -1.3, -1.25, z, z + 1, METAL))
roof(P, -13, 13, 0, 15, 21, 9); acs(P, 0, 12, 7, 18, 9); pipes(P, -2.4, 0, 4.6, 21, 3); done('sobrado', P)
# F: bloco em balanço
P = []; ground(P, -9, 9, 14); P.append(B(-9, 9, 0, 14, 4.6, 13, FACADE)); P.append(B(-10, 6, -2.4, 13, 13, 24, CURTAIN)); P.append(B(-10.2, 6.2, -2.6, 13, 12.6, 13.2, CONC, .06)); P.append(B(-10.2, 6.2, -2.66, -2.56, 12.8, 13.0, NEON2))
P.append(B(-7, 9, 0, 14, 24, 34, FACADE)); roof(P, -7, 9, 0, 14, 34, 7); acs(P, -8, 8, 6, 12, 6); pipes(P, 7.4, 0, 4.6, 34, 3); done('balanco', P)
# G: usina com tanques e chaminés
P = []; ground(P, -13, 13, 18); P.append(B(-13, 13, 1, 18, 4.6, 17, CONC, .1))
for x in (-8.5, -1.5): P.append(revolve((x, 7, 0), (0, 0, 1), [(3.2, 17), (3.2, 29), (2.4, 31), (0, 31.6)], 26, METAL)); [P.append(revolve((x, 7, z), (0, 0, 1), [(3.2, 0), (3.34, .05), (3.34, .3), (3.2, .35)], 26, DARK, caps=False)) for z in (19, 23, 27)]
for x, h in ((5, 48), (9.5, 56)): P.append(cyl((x, 9, 17), (x, 9, h), 1.5, CONC, 20, 1.1)); P.append(revolve((x, 9, h - 3), (0, 0, 1), [(1.2, 0), (1.32, .1), (1.32, .8), (1.2, .9)], 20, BEACON, caps=False))
for k in range(4): z = 8 + k * 2.1; P.append(tube([(-12.5, .6, z), (3 + k, .6, z), (3.6 + k, .6, z + .6), (3.6 + k, .6, 18 + k), (3.6 + k, 4, 19 + k)], .36, METAL, 10))
for z in np.arange(6, 16, 3): P.append(B(6, 12, .8, 1.02, z, z + 1.2, SHOP))
done('usina', P)
# H: paredão megaestrutura
P = []; ground(P, -19, 19, 24); P.append(B(-19, 19, 0, 24, 4.6, 118, FACADE))
for x in (-19, -6.4, 6.4, 19): P.append(B(x - 1.2, x + 1.2, -1.8, 24.4, 0, 122, CONC, .12))
for z in (30, 58, 86, 112): P.append(B(-19.5, 19.5, -2.4, 24.5, z, z + 3, METAL, .12)); P.append(B(-19.5, 19.5, -2.48, -2.38, z + 1.3, z + 1.7, NEON))
P.append(B(-5, 5, -2.2, 0, 36, 54, DARK, .1)); roof(P, -19, 19, 0, 24, 118, 9); acs(P, -18, 18, 7, 28, 16); pipes(P, 8.2, 0, 4.6, 118, 4); done('paredao', P)

# passarela em 7 módulos de 4.4 m (cada módulo vira destroço)
P = []; L = 2.2; P += [B(-L, L, -1.9, 1.9, 0, .35, CONC, .03), B(-L, L, -1.9, 1.9, 2.9, 3.1, METAL, .03), B(-L, L, -2.0, -1.88, -.25, .55, METAL), B(-L, L, 1.88, 2.0, -.25, .55, METAL)]
for s in (-1, 1):
    P.append(tube([(-L, s * 1.9, .5), (0, s * 1.9, 2.95), (L, s * 1.9, .5)], .10, METAL, 6)); P.append(B(-L, L, s * 1.84 - .02, s * 1.84 + .02, .5, 2.9, CURTAIN))
    for x in (-L, 0): P.append(B(x - .08, x + .08, s * 1.9 - .08, s * 1.9 + .08, .3, 3, METAL))
    P.append(B(-L, L, s * 2.02 - .03, s * 2.02 + .03, .05, .2, NEON))
P.append(B(-L + .4, L - .4, -.12, .12, 2.82, 2.9, LAMP)); done('passarela', P)
P = [B(-1.2, 1.2, -1.6, 1.6, 0, 8.4, CONC, .1), B(-1.5, 1.5, -2.1, 2.1, 7.6, 8.4, CONC, .1), B(-1.25, 1.25, -1.64, -1.6, 3, 3.3, BEACON)]; done('pilar', P)
# poste: braço para -Y (sobre a rua)
P = [cyl((0, 0, 0), (0, 0, 7.6), .12, METAL, 10, .08), revolve((0, 0, 0), (0, 0, 1), [(.24, 0), (.24, .7), (.13, .95)], 12, DARK), tube([(0, 0, 7.4), (0, -.3, 8.2), (0, -1.2, 8.7), (0, -2.8, 8.85)], .07, METAL, 8), B(-.16, .16, -3.9, -2.6, 8.76, 8.92, DARK, .03), B(-.12, .12, -3.8, -2.75, 8.72, 8.77, LAMP), B(-.05, .05, -.16, -.10, 2, 6.8, NEON)]; done('poste', P)
# pórtico de 24 m sobre a pista
P = []
for s in (-1, 1): P += [B(s * 12.2 - .3, s * 12.2 + .3, -.3, .3, 0, 9.4, METAL, .05), B(s * 12.2 - .6, s * 12.2 + .6, -.6, .6, 0, .9, CONC, .06)]
for z in (7.4, 9.2):
    for y in (-.35, .35): P.append(B(-12.4, 12.4, y - .09, y + .09, z, z + .18, METAL))
for k in range(16): x = -12 + k * 1.5; P.append(tube([(x, -.35, 7.5), (x + .75, -.35, 9.25), (x + 1.5, -.35, 7.5)], .05, METAL, 5))
for x in (-6.75, -2.25, 2.25, 6.75): P += [B(x - 1.5, x + 1.5, -.75, -.5, 6.9, 9.7, DARK, .05), prism([(x - .7, 8.4), (x, 7.4), (x + .7, 8.4), (x + .35, 8.4), (x + .35, 9.2), (x - .35, 9.2), (x - .35, 8.4)], 'Y', -.80, -.74, NEON if x > 0 else NEON2)]
done('portico', P)
# barreira de concreto de 4 m com filete
P = [prism([(-.32, 0), (.32, 0), (.32, .12), (.14, .38), (.10, .85), (-.10, .85), (-.14, .38), (-.32, .12)], 'X', -1.98, 1.98, CONC), B(-1.98, 1.98, -.025, .025, .85, .89, NEON2)]; done('barreira', P)


# torii gigante sobre a avenida, como o da Liberdade
P = []
for s in (-1, 1):
    P += [revolve((s * 12.9, 0, 0), (-s * .035, 0, 1), [(.86, 0), (.78, 12.4)], 28, PAINT), revolve((s * 12.9, 0, 0), (-s * .035, 0, 1), [(1.12, 0), (1.12, .5), (1.0, .7), (.98, 1.7), (.90, 1.8)], 28, DARK), revolve((s * 12.5, 0, 11.5), (0, 0, 1), [(.84, 0), (.92, .06), (.92, .5), (.84, .56)], 28, DARK, caps=False)]
    P += [B(s * 12.6 - .06, s * 12.6 + .06, -1.0, -.9, 2.4, 9.4, NEON2), prism([(-.55, 9.1), (.55, 9.1), (.55, 9.9), (-.55, 9.9)], 'X', s * 13.4, s * 15.2, PAINT)]
P += [bevel(B(-13.2, 13.2, -.42, .42, 8.9, 10.1, PAINT), .05, 1), bevel(B(-.8, .8, -.40, .40, 10.1, 12.3, PAINT), .05, 1), bevel(B(-1.5, 1.5, -.72, -.45, 9.9, 12.5, DARK), .05, 1), B(-1.3, 1.3, -.78, -.70, 10.1, 12.3, NEON2)]
curve = lambda x: 12.4 + 1.5 * (abs(x) / 17) ** 2.6
for y0, y1, z0, z1, m in ((-.55, .55, 0, .9, PAINT), (-.95, .95, .9, 1.75, DARK), (-1.15, 1.15, 1.75, 2.0, METAL)):
    v = [(x, y, curve(x) + z) for x in np.linspace(-17, 17, 25) for y, z in ((y0, z0), (y1, z0), (y1, z1), (y0, z1))]
    P.append(obj('kasagi', v, [(i * 4 + k, i * 4 + (k + 1) % 4, i * 4 + 4 + (k + 1) % 4, i * 4 + 4 + k) for i in range(24) for k in range(4)] + [(0, 1, 2, 3), (96, 97, 98, 99)], m))
for x in np.linspace(-11, 11, 23): P.append(revolve((x, -.5, 8.9 - .5 * math.cos(x * 1.4) ** 2), (0, 0, -1), [(.05, 0), (.20, .25), (.05, 1.2 + .3 * (int(x) % 2)), (0, 1.25)], 8, CONC))
P.append(tube([(x, -.5, 9.0 - .35 * abs(math.sin(x * .85))) for x in np.linspace(-12.2, 12.2, 60)], .24, CONC, 10)); done('torii', P)
# luminária de lanternas brancas (suzurantō)
P = [cyl((0, 0, 0), (0, 0, 7.4), .11, PAINT, 12, .08), revolve((0, 0, 0), (0, 0, 1), [(.30, 0), (.30, .25), (.20, .35), (.17, 1.1), (.12, 1.2)], 16, DARK)]
for k, (z, w) in enumerate(((7.3, 1.15), (5.7, .85))):
    P.append(tube([(-w, 0, z - .25), (-w * .8, 0, z + .02), (0, 0, z + .12), (w * .8, 0, z + .02), (w, 0, z - .25)], .045, PAINT, 8))
    for s in (-1, 1): P += [revolve((s * w, 0, z - .28), (0, 0, -1), [(0, 0), (.14, .02), (.25, .20), (.27, .38), (.20, .58), (.10, .66), (0, .67)], 18, LAMP), revolve((s * w, 0, z - .22), (0, 0, -1), [(.02, 0), (.16, .06), (.16, .10)], 14, DARK)]
P += [revolve((0, 0, 7.4), (0, 0, 1), [(.05, 0), (.13, .08), (0, .34)], 12, METAL), B(-.36, .36, -.05, .05, 3.6, 4.9, DARK, .02), B(-.30, .30, -.07, -.04, 3.7, 4.8, NEON)]; done('suzuran', P)
# varal de lanternas atravessando a rua
P = []; sag = lambda x: -2.2 * (1 - (x / 16.5) ** 2)
P.append(tube([(x, 0, sag(x)) for x in np.linspace(-16.5, 16.5, 34)], .035, CABLE, 5)); P.append(tube([(x, .3, sag(x) * .7 + .4) for x in np.linspace(-16.5, 16.5, 26)], .025, CABLE, 5))
for i, x in enumerate(np.linspace(-14, 14, 15)):
    z = sag(x); P += [cyl((x, 0, z), (x, 0, z - .35), .015, CABLE, 4), revolve((x, 0, z - .32), (0, 0, -1), [(.14, 0), (.15, .06), (.33, .20), (.40, .45), (.33, .72), (.15, .86), (.14, .92)], 14, NEON2 if i % 3 else LAMP, [DARK, NEON2 if i % 3 else LAMP, NEON2 if i % 3 else LAMP, NEON2 if i % 3 else LAMP, NEON2 if i % 3 else LAMP, DARK])]
done('varal', P)
# máquinas de venda, lixeira e caixas junto às fachadas
P = [B(-1.05, -.05, 0, .8, 0, 1.95, PAINT, .04), B(-.97, -.13, -.03, .02, .85, 1.82, SHOP), B(-.97, -.45, -.03, .01, .35, .6, DARK), B(.05, 1.05, 0, .8, 0, 1.95, DARK, .04), B(.13, .97, -.03, .02, .7, 1.82, SHOP), B(.13, .97, -.035, .0, 1.84, 1.9, NEON), B(-.97, -.13, -.035, .0, 1.84, 1.9, NEON2), B(1.4, 2.0, .1, .7, 0, .9, METAL, .05), B(2.3, 3.2, 0, .8, 0, .55, CONC, .03), B(2.5, 3.1, .1, .7, .55, 1.0, METAL, .03)]; done('maquina', P)
# bloco de entulho com vergalhões
P = []; bl = box((0, 0, 0), (3.6, 2.8, 1.7), CONC); bm = bmesh.new(); bm.from_mesh(bl.data); bmesh.ops.subdivide_edges(bm, edges=bm.edges, cuts=7, use_grid_fill=True)
for q in bm.verts: k = 1 + .16 * math.sin(q.co.x * 3.1 + q.co.y * 2.3) + .12 * math.sin(q.co.z * 5 + q.co.x * 4.7) + R.uniform(-.05, .05); q.co.x *= k; q.co.y *= 1.1 * k - .08 * abs(q.co.x); q.co.z *= .9 + .2 * k
bm.to_mesh(bl.data); bm.free(); P.append(bl)
for k in range(22): a, z = R.uniform(-1.2, 1.2), R.uniform(-.6, .6); s = R.choice((-1, 1)); P.append(tube([(s * 1.4, a, z), (s * R.uniform(2, 2.3), a + R.uniform(-.2, .2), z + R.uniform(-.1, .2)), (s * R.uniform(2.3, 3.1), a + R.uniform(-.6, .6), z + R.uniform(-.7, .7))], .035, METAL, 5))
P += [B(-1.5, 1.5, -1.62, -1.35, -.3, .1, DARK), B(-1.2, -.2, -1.68, -1.4, .2, .8, METAL, .04)]; done('bloco', P)
# placa de fachada arrancada, deitada: janelas quebradas, caixilhos e vergalhões
P = []; pts = [(-2.9, -1.5), (-1.2, -1.75), (.4, -1.62), (1.6, -1.8), (2.7, -1.45), (2.95, -.3), (2.6, .5), (2.85, 1.4), (1.5, 1.72), (.7, 1.55), (-.6, 1.8), (-1.9, 1.6), (-2.75, 1.7), (-3.0, .5), (-2.65, -.4)]
sl = prism(pts, 'Z', -.20, .20, CONC); cut(sl, [box((x, 0, 0), (1.35, 1.9, 1), DARK) for x in (-1.75, 0, 1.75)]); P.append(bevel(sl, .03, 1))
for x in (-1.75, 0, 1.75):
    for a, b in (((-.70, 0), (.06, 1.95)), ((.70, 0), (.06, 1.95)), ((0, -.97), (1.42, .06)), ((0, .97), (1.42, .06)), ((0, 0), (.05, 1.9))): P.append(box((x + a[0], a[1], .06), (*b, .10), METAL))
    P.append(prism([(x - .66, -.92), (x + R.uniform(-.2, .5), -.92), (x - .1, R.uniform(-.3, .2)), (x - .66, R.uniform(.2, .8))], 'Z', .05, .07, GLASS))
for k in range(20): i = R.randrange(15); q, w = pts[i], pts[(i + 1) % 15]; t = R.random(); x, y = q[0] + (w[0] - q[0]) * t, q[1] + (w[1] - q[1]) * t; n = math.hypot(x, y); P.append(tube([(x * .97, y * .97, 0), (x + x / n * .35, y + y / n * .35, R.uniform(-.1, .2)), (x + x / n * R.uniform(.5, 1), y + y / n * R.uniform(.5, 1), R.uniform(-.2, .6))], .028, METAL, 5))
done('placa', P)


# --- trânsito (frente +Y) ---------------------------------------------------------------------
def wheels(P, w, ys, r):
    for y in ys:
        for s in (-1, 1): P.append(revolve((s * (w - .10), y, r), (s, 0, 0), [(.0, -.12), (r * .96, -.12), (r, -.06), (r, .08), (r * .92, .12), (r * .6, .11), (r * .55, .06), (0, .06)], 20, RUBBER, [RUBBER] * 5 + [METAL, METAL]))


def lights(P, w, yf, yr, zf, zr):
    for s in (-1, 1): P.append(B(s * w * .68 - .22, s * w * .68 + .22, yf - .03, yf + .03, zf - .05, zf + .05, HEAD))
    P.append(B(-w * .9, w * .9, yr - .03, yr + .03, zr - .045, zr + .045, TAIL)); P.append(B(-w * .4, w * .4, yr - .025, yr + .02, zr - .33, zr - .18, DARK))


def cabin(b, t, zb, zt, yb, yt, m=PAINT, ins=.05):
    v = [(-b, yb[0], zb), (b, yb[0], zb), (b, yb[1], zb), (-b, yb[1], zb), (-t, yt[0], zt), (t, yt[0], zt), (t, yt[1], zt), (-t, yt[1], zt)]
    o = obj('cab', v, [(0, 3, 2, 1), (4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)], m)
    return bevel(inset(o, lambda f: abs(f.normal.z) < .9, ins, -.01, GLASS), .02, 2, 22)


P = [bevel(loft([(2.2, [(0, .3), (.7, .3), (.84, .42), (.80, .62), (0, .66)]), (1.3, [(0, .2), (.8, .2), (.92, .4), (.88, .80), (0, .84)]), (-1.5, [(0, .2), (.8, .2), (.92, .42), (.89, .92), (0, .95)]), (-2.25, [(0, .34), (.74, .34), (.88, .48), (.84, .90), (0, .92)])], None, PAINT), .03, 2),
     cabin(.80, .62, .82, 1.42, (-1.7, 1.05), (-1.05, .25))]; wheels(P, .92, (1.35, -1.35), .33); lights(P, .84, 2.18, -2.25, .56, .76); done('seda', P)
P = [B(-.95, .95, -2.5, 1.7, .35, 2.15, PAINT, .08), B(-.93, .93, 1.6, 2.45, .35, 1.1, PAINT, .08), cabin(.92, .82, 1.05, 2.12, (1.4, 2.35), (1.4, 1.75)), B(-.96, .96, -2.3, .6, 1.2, 1.32, NEON2), B(-.7, .7, -2.3, 1.2, 2.15, 2.24, METAL, .02)]; wheels(P, .95, (1.55, -1.6), .37); lights(P, .9, 2.46, -2.52, .75, .95); done('furgao', P)
P = [B(-1.2, 1.2, -6.2, 2.2, 1.0, 3.7, METAL, .06), B(-1.1, 1.1, -6.0, 4.5, .62, 1.0, DARK), B(-1.18, 1.18, 2.6, 4.6, .6, 2.1, PAINT, .1), cabin(1.16, 1.06, 2.0, 3.15, (2.6, 4.55), (2.6, 4.1)), B(-1.22, 1.22, -6.1, 2.1, 1.08, 1.18, NEON)]
for k in range(14): P += [B(s * 1.2 - .03, s * 1.2 + .03, -6 + k * .6, -5.75 + k * .6, 1.3, 3.55, METAL) for s in (-1, 1)]
wheels(P, 1.2, (3.6, -3.2, -4.4, -5.5), .5); lights(P, 1.1, 4.62, -6.22, .9, .85); P.append(B(-1.1, 1.1, -6.25, -6.2, 3.5, 3.6, TAIL)); done('caminhao', P)

# Prédio do terraço: baixo e largo, com o topo livre para o colosso subir. Letreiros nas quinas e uma moldura acesa atrás recortam a silhueta dele.
R.seed(41); P = []; L = 13.6; Hh = 24; ground(P, -L, L, 21); P.append(B(-L, L, 0, 21, 4.6, Hh, FACADE)); P.append(B(-L - .5, L + .5, -.9, 21.4, Hh - 1.3, Hh, CONC, .12)); P.append(B(-L - .3, L + .3, -.6, 21.2, 4.6, 5.7, CONC, .08))
for x in (-L, L): P.append(B(x - .7, x + .7, -.8, .6, 0, Hh - 1, CONC, .1)); P.append(B(x - .16, x + .16, -.96, -.8, 5.6, Hh - 1.6, NEON2))
for s in (-1, 1):       # mureta com falhas e guarda-corpo
    P.append(B(s * L - .25, s * L + .25, 0, 21, Hh, Hh + 1, CONC, .05)); P.append(B(-L, -4.5, -.6 + 0, -.15, Hh, Hh + 1, CONC, .05)) if s < 0 else P.append(B(5.5, L, -.6, -.15, Hh, Hh + 1, CONC, .05))
    P.append(B(s * (L + .05) - .12, s * (L + .05) + .12, 4, 17, 7.4, 21.4, DARK)); P.append(B(s * (L + .20) - .06, s * (L + .20) + .06, 4.6, 16.4, 8.2, 20.6, SHOP))
    for y in (4.2, 16.8): P.append(B(s * (L + .24) - .1, s * (L + .24) + .1, y - .14, y + .14, 7.4, 21.4, NEON))
P.append(B(-L, L, -.62, -.52, Hh - .85, Hh - .55, NEON)); P.append(B(-L, L, 20.4, 20.9, Hh, Hh + 1, CONC))
for x in (-12, -4, 4, 12): P.append(cyl((x, 20, Hh), (x, 20, Hh + 15), .22, METAL, 8)); P.append(cyl((x, 20.6, Hh), (x, 23.0 if 0 else 20.6, Hh + 9), .14, METAL, 6))
for z in (1.6, 8, 15): P.append(B(-12.4, 12.4, 19.86, 20.14, Hh + z - .14, Hh + z + .14, METAL))
P.append(B(-12.2, 12.2, 19.60, 19.78, Hh + 2.2, Hh + 14.4, DARK))
for a, b, c, d in ((-11.9, 11.9, 2.5, 2.75), (-11.9, 11.9, 13.9, 14.15), (-11.9, -11.65, 2.5, 14.15), (11.65, 11.9, 2.5, 14.15)): P.append(B(a, b, 19.42, 19.6, Hh + c, Hh + d, NEON2))
for k in range(7): P.append(B(-10.4 + k * 3.0, -8.2 + k * 3.0, 19.45, 19.6, Hh + 4.0 + (k % 2) * .8, Hh + 12.4 - (k % 3) * 1.1, NEON))
for x in (-9, 0, 9): P.append(revolve((x, 17.6, Hh), (0, 0, 1), [(1.5, 0), (1.5, 2.6), (.9, 3.2), (0, 3.4)], 18, METAL))
for x in (-12.4, 12.4): P.append(B(x - .5, x + .5, 16, 17, Hh, Hh + .5, DARK)); P.append(B(x - .4, x + .4, 16.1, 16.9, Hh + .5, Hh + .62, LAMP))
acs(P, -11, 11, 7, 20, 14); pipes(P, 8.8, 0, 4.6, Hh, 4); done('poleiro', P)

# Comporta: a muralha que segura a enchente, com a passagem da avenida no meio. O portão é peça à parte e desce pelos trilhos.
P = []; A, Hp, Hm, E = 14.7, 15.6, 46, 4.5
for s in (-1, 1):
    x0, x1 = (A + 1.2, 66) if s > 0 else (-66, -A - 1.2); P.append(B(x0, x1, -E, E, 0, Hm, CONC, .3)); P.append(B(s * (A + 2.1) - 2.1, s * (A + 2.1) + 2.1, -E - 1.6, E + 1.6, 0, Hm + 6, CONC, .3))
    for y in (-1.45, 1.45): P.append(B(s * (A + .55) - .65, s * (A + .55) + .65, y - .4, y + .4, 0, Hm, METAL, .05))
    for k in range(8): x = s * (A + 9.5 + k * 6.2); P.append(B(x - .9, x + .9, -E - 1.5, E + 1.5, 0, Hm - 3, CONC, .2)); P.append(B(x + s * 3.1 - .8, x + s * 3.1 + .8, -E - .16, E + .16, 30, 33, SHOP))
    for z in range(3, 15, 3):
        for y in (-1, 1): P.append(B(s * (A + 2.1) - 1.6, s * (A + 2.1) + 1.6, y * (E + 1.62) - .06, y * (E + 1.62) + .06, z, z + .9, BEACON if z % 2 else LAMP))
    for z in (18, 27, 36): P.append(B(s * (A + 2.1) - 2.3, s * (A + 2.1) + 2.3, -E - 1.9, E + 1.9, z, z + 1.1, METAL, .1))
    for y in (-1, 1): P.append(B(s * (A + 2.1) - .25, s * (A + 2.1) + .25, y * (E + 1.75) - .1, y * (E + 1.75) + .1, 20, 44, NEON))
P.append(B(-A - 1.2, A + 1.2, -E, -2.0, Hp, Hm, CONC, .25)); P.append(B(-A - 1.2, A + 1.2, 2.0, E, Hp, Hm, CONC, .25)); P.append(B(-66, 66, -E - 1.2, E + 1.2, Hm, Hm + 1.8, CONC, .2))
for y in (-1, 1):
    P.append(B(-A - .4, A + .4, y * (E + .5) - .5, y * (E + .5) + .5, Hp, Hp + 1.7, METAL, .1))
    for k in range(10): x = -A + (k + .5) * A / 5; P.append(prism([(x - 1.1, Hp + .25), (x - .1, Hp + .25), (x + 1.0, Hp + 1.45), (x, Hp + 1.45)], 'Y', y * (E + 1.06) - .05, y * (E + 1.06) + .05, BEACON))
    P.append(revolve((0, y * (E + .1), 30), (0, y, 0), [(7.4, 0), (7.4, .9), (6.7, .95), (6.5, .5), (3.2, .5), (3.0, 1.0), (0, 1.0)], 48, METAL))
    for a in range(6): c, d = math.cos(a * math.pi / 3), math.sin(a * math.pi / 3); P.append(cyl((3 * c, y * (E + .8), 30 + 3 * d), (6.7 * c, y * (E + .8), 30 + 6.7 * d), .5, METAL, 10))
    P.append(revolve((0, y * (E + 1.0), 30), (0, y, 0), [(6.45, 0), (6.45, .08), (6.15, .08), (6.15, 0)], 48, NEON2, caps=False))
for x in range(-60, 61, 12): P.append(cyl((x, 0, Hm + 1.8), (x, 0, Hm + 7), .14, METAL, 6)); P.append(box((x, 0, Hm + 7), (.7, .7, .7), BEACON))
for x in (-9, 9): P.append(revolve((x - 1.4, 0, Hm + 6), (1, 0, 0), [(3.6, 0), (3.6, .5), (3.0, .55), (3.0, 2.2), (3.6, 2.25), (3.6, 2.8)], 32, METAL)); P.append(B(x - 2.2, x + 2.2, -2, 2, Hm + 1.8, Hm + 6, CONC, .15))
done('comporta', P)
P = [B(-A, A, -.75, .75, 0, 16.4, METAL, .1)]
for y in (-1, 1):
    for z in (.2, 4.2, 8.2, 12.2, 15.4): P.append(B(-A, A, y * 1.0 - .35, y * 1.0 + .35, z, z + .8, METAL, .08))
    for k in range(9): x = -A + .6 + k * (2 * A - 1.2) / 8; P.append(B(x - .35, x + .35, y * 1.0 - .3, y * 1.0 + .3, 0, 16.2, METAL, .06))
    for k in range(14): x = -A + (k + .5) * A / 7; P.append(prism([(x - .95, 1.15), (x + .05, 1.15), (x + .95, 3.1), (x - .05, 3.1)], 'Y', y * .78 - .04, y * .78 + .04, BEACON if k % 2 else PAINT))
    for x in (-A + 2.4, 0, A - 2.4): P.append(B(x - .5, x + .5, y * 1.42 - .08, y * 1.42 + .08, 8.4, 8.8, LAMP))
for k in range(20): x = -A + (k + .5) * A / 10; P.append(prism([(x - .7, 0), (x + .7, 0), (x, -.9)], 'Y', -.6, .6, DARK))
done('portao', P)

bake_ao(OUTL[:8] + OUTL[-3:-2], 5, 10); bake_ao(OUTL[8:-3], 1.2, 24); bake_ao(OUTL[-2:], 4, 14)
export(OUTL, 'city.bin')
x = 0
for i, o in enumerate(OUTL[:8]): o.location.x = x; x += 36
LAY = dict(poleiro=(200, 0), comporta=(300, 0), portao=(300, 0), passarela=(0, 0), pilar=(9, 0), poste=(16, 0), portico=(36, 0), barreira=(56, 0), torii=(84, 0), suzuran=(106, 0), varal=(128, 9), maquina=(112, 0), bloco=(121, 0), placa=(121, 8), seda=(150, 0), furgao=(156, 0), caminhao=(164, 0))
for o in OUTL[8:]: q = LAY[o.name]; o.location = (q[0], -60, q[1])
preview('city', [((126, -150, 45), (126, 0, 44), 24), ((84, -92, 5), (84, -60, 7), 26), ((116, -72, 2.5), (114, -60, 2.4), 24), ((157, -73, 3.5), (157, -61, 1.3), 28), ((172, -108, 30), (200, -56, 16), 24), ((285, -140, 14), (300, -60, 20), 22)], res=(1100, 640))
