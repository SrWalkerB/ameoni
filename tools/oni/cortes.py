"""Onde cada malha é separada, e o referencial de cada parte no esqueleto.
Parte: +Z segue o osso, +Y é a frente, origem na articulação. Medidas na escala da malha gerada (altura 1)."""
import numpy as np
def frame(o, to, front, sxy, sz=None):
    o = np.array(o, float); d = np.array(to, float) - o; Z = d / np.linalg.norm(d); Y = np.array(front, float); Y = Y - Z * (Y @ Z); Y /= np.linalg.norm(Y); X = np.cross(Y, Z); R = np.stack([X * sxy, Y * sxy, Z * (sz or sxy)]); M = np.eye(4); M[:3, :3] = R; M[:3, 3] = -R @ o; return M.tolist()
def tronco(x, y, z):
    ax = abs(x); belt = (ax > .155) & (z < -.185); up = (0, -.03, 1)
    return {'tronco': ((z > -.215) & ~belt, frame((0, -.03, -.2146), up, (0, -1, 0), 25.5, 28.3)), 'pelve': ((z < -.190) | belt, frame((0, -.03, -.3206), up, (0, -1, 0), 25.5, 28.3))}
def braco(x, y, z):   # o cotovelo original fica só até a altura que a peça "junta" esconde
    return {'braco': ((z > -.04) & ~((z < .004) & ((abs(x - .035) > .09) | (abs(y) > .10))), frame((0, -.03, .32), (.02, 0, -.0175), (1, 1, 0), 24, 27.8))}
def junta(x, y, z): return {'junta': (z > -9, np.eye(4).tolist())}
def antebraco(x, y, z): return {'antebraco': (z > -9, frame((0, 0, .372), (0, 0, -.43), (0, 1, 0), 15, 15.7))}
def coxa(x, y, z): return {'coxa': (z > -9, frame((0, 0, .348), (0, 0, -.354), (0, 1, 0), 13.5, 12.25))}
def perna(x, y, z):
    r = np.hypot(y - .162, z + .302); foot = ((z < -.235) & (y < .07)) | ((z < -.33) & (y > .2)) | (z < -.385) | (r < .112)
    return {'canela': (~foot, frame((0, .063, .346), (0, .162, -.302), (0, -1, 0), 13)), 'pe': (foot, frame((0, .162, -.302), (0, .162, -1), (0, -1, 0), 13))}
def mao(x, y, z):
    """O lado da palma é +y: os dedos fecham para lá. A malha veio com dois polegares; o de x > 0 sai."""
    fr = (0, 1, 0); roda = lambda c, r: np.hypot(y - c[1], z - c[2]) < r; J1, J2, J3, PT = (.004, -.175, -.08), (.004, -.236, -.253), (-.001, -.226, -.374), (-.005, -.19, -.5); P1, P2, P3 = (-.195, -.03, .125), (-.283, -.01, .01), (-.34, .0, -.11)
    dedo = (x > -.052) & (x < np.where(z > -.125, .050, .062)) & (y < -.10); f1 = dedo & ((z < -.085) | roda(J1, .043)) & ~((y < -.222) & (z > -.09)) & ((z > -.243) | roda(J2, .033)); f2 = dedo & ((z < -.243) | roda(J2, .033)) & ((z > -.362) | roda(J3, .029)); f3 = dedo & ((z < -.362) | roda(J3, .029))
    pol = (x < -.16) & (y > -.10) & (z < .128); r2 = np.hypot(x - P2[0], z - P2[2]) < .036; extra = (x > .13) & (((y > .10) & (z < .115)) | ((y > .06) & (z < .045))); palma = (z < .335) & (z > -.088) & ~((z < -.06) & (y < -.1) & ~(roda(J1, .045) | roda((0, -.115, -.05), .043) | roda((0, -.137, -.045), .043) | (y < -.222))) & ~pol & ~extra
    return {'palma': (palma, frame((.068, -.05, .335), (.068, -.05, -1), fr, 14)), 'punho': (z > .335, frame((.068, -.035, .36), (.068, -.035, -1), fr, 14)),
            'falange1': (f1, frame(J1, J2, fr, 14)), 'falange2': (f2, frame(J2, J3, fr, 14)), 'falange3': (f3, frame(J3, PT, fr, 14)),
            'polegar1': (pol & ((z > .0) | r2) & ~((z > .112) & (np.hypot(x - P1[0], z - P1[2]) > .05)), frame(P1, P2, fr, 14)), 'polegar2': (pol & ((z < .0) | r2), frame(P2, P3, fr, 14))}
def cabeca(x, y, z):
    linha = np.interp(y, [-.5, -.2, -.12, -.075, -.03, .06], [-.25, -.25, -.21, -.165, -.11, -.11]); boca = (z < linha) & (y < .055); eixo = (np.hypot(y - .026, z + .175) < .075) & (abs(x) > .15)
    return {'cabeca': (~boca | eixo, frame((0, .15, -.20), (0, .15, 1), (0, -1, 0), 14)), 'mandibula': (boca, frame((0, .026, -.175), (0, .026, 1), (0, -1, 0), 14))}
F = dict(cabeca=cabeca, tronco=tronco, braco=braco, antebraco=antebraco, coxa=coxa, perna=perna, mao=mao, junta=junta)
