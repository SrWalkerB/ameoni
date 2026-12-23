# python3 junta.py <pasta saida> <projeto> : texturas em webp + colosso.bin (NCM1 com uv). Precisa de numpy e Pillow.
import sys, os, json, struct, numpy as np
from concurrent.futures import ThreadPoolExecutor
from PIL import Image
D, PR = sys.argv[1:3]; CFG = json.load(open(os.path.join(D, '..', 'oni.json'))); INFO = CFG.pop('_info'); OD = os.path.join(PR, 'public/models/oni'); os.makedirs(OD, exist_ok=True)
ORDER = 'cabeca mandibula tronco pelve braco junta antebraco punho palma falange1 falange2 falange3 polegar1 polegar2 coxa canela pe'.split()
def fill(a, m):   # espalha a cor das ilhas pelo fundo, para os mipmaps não puxarem preto
    if a.shape[0] <= 3: return np.where(m > 0, a / np.maximum(m, 1e-6), a[m[..., 0] > 0].sum(0) / max(m.sum(), 1e-6) if (m > 0).any() else 0)
    h = a.shape[0] // 2; q = lambda x: x.reshape(h, 2, h, 2, -1).sum((1, 3)); ma = q(m); low = fill(q(a) / np.maximum(ma, 1e-6) * (ma > 0), (ma > 0).astype(np.float32)); up = low.repeat(2, 0).repeat(2, 1)
    return a * m + up * (1 - m)
def maps(n):
    C = CFG[n]; g = lambda k: np.asarray(Image.open(os.path.join(D, f'{n}_{k}.png')).convert('RGB')).astype(np.float32) / 255
    c, o, nn, ao = g('cor'), g('orm'), g('nor'), g('ao')[..., :1]
    mk = (nn.sum(2, keepdims=True) > .02).astype(np.float32); c, o, nn, ao = (fill(x * mk, mk) for x in (c, o, nn, ao))
    r, gg, b = c[..., 0], c[..., 1], c[..., 2]; em = np.clip((r - .62) / .25, 0, 1) * np.clip((r - b - .34) / .2, 0, 1) * np.clip((gg - .16) / .12, 0, 1) * C.get('brasa', 0)
    A = np.concatenate([c, em[..., None]], 2); M = np.concatenate([ao, o[..., 1:2], o[..., 2:3]], 2)
    N = nn * 2 - 1; N = np.stack([N[..., 0], N[..., 2], -N[..., 1]], 2) * .5 + .5      # Blender -> motor
    S = lambda a, s: Image.fromarray(np.round(a * 255).clip(0, 255).astype(np.uint8)).resize((s, s), Image.LANCZOS) if s != a.shape[0] else Image.fromarray(np.round(a * 255).clip(0, 255).astype(np.uint8))
    t = C['tex']; S(A, t).save(f'{OD}/{n}_c.webp', quality=88, method=4, exact=True); S(N, C.get('texn', t)).save(f'{OD}/{n}_n.webp', quality=90, method=4); S(M, C.get('texm', t // 2)).save(f'{OD}/{n}_m.webp', quality=86, method=4)
    return n, sum(os.path.getsize(f'{OD}/{n}_{k}.webp') for k in 'cnm') // 1024, float(em.mean())
CFG = {k: v for k, v in CFG.items() if os.path.exists(os.path.join(D, k + ".npz"))}
with ThreadPoolExecutor(7) as ex:
    for r in ex.map(maps, CFG): print('textura', *r)
geo = {}
for n in CFG:
    z = np.load(os.path.join(D, n + '.npz'))
    for k in z.files: p, a = k.rsplit('.', 1); geo.setdefault(p, {'t': n})[a] = z[k]
blob = bytearray(); parts = []; tot = 0
def put(a):
    while len(blob) % 4: blob.append(0)
    o = len(blob); blob.extend(a.tobytes()); return o
for name in [n for n in ORDER if n in geo]:
    g = geo[name]; co, no, uv, tl = g['co'], g['no'], g['uv'], g['tl']; P = np.stack([co[:, 0], co[:, 2], -co[:, 1]], 1); N = np.stack([no[:, 0], no[:, 2], -no[:, 1]], 1); nl = len(P)
    lo = P.min(0); ext = np.maximum(P.max(0) - lo, 1e-6); Q = np.zeros((nl, 4), np.uint16); Q[:, :3] = np.round((P - lo) / ext * 65535); K = np.zeros((nl, 4), np.int8); K[:, :3] = np.round(np.clip(N, -1, 1) * 127); U = np.round(np.stack([uv[:, 0], 1 - uv[:, 1]], 1).clip(0, 1) * 65535).astype(np.uint16); A = np.zeros((nl, 4), np.uint8); A[:, 1] = 255
    key = np.concatenate([Q.view(np.uint8).reshape(nl, -1), K.view(np.uint8), U.view(np.uint8).reshape(nl, -1)], 1); _, first, inv = np.unique(key, axis=0, return_index=True, return_inverse=True); idx = inv.reshape(-1)[tl]
    order = np.full(len(first), -1, np.int64); u, fu = np.unique(idx, return_index=True); order[u[np.argsort(fu)]] = np.arange(len(u)); keep = u[np.argsort(fu)]; idx = order[idx]; f = first[keep]; big = len(f) > 65535
    parts.append(dict(name=name, t=g['t'], nv=len(f), ni=len(idx), lo=lo.tolist(), ext=ext.tolist(), p=put(Q[f]), n=put(K[f]), a=put(A[f]), u=put(U[f]), i=put(idx.astype(np.uint32 if big else np.uint16)), w=4 if big else 2)); tot += len(idx) // 3
    print('peça', name, len(f), len(idx) // 3, lo.round(2).tolist(), (lo + ext).round(2).tolist())
head = json.dumps(dict(parts=parts, info=INFO), separators=(',', ':')).encode(); head += b' ' * (-len(head) % 4); path = os.path.join(PR, 'public/models/colosso.bin'); open(path, 'wb').write(b'NCM1' + struct.pack('<I', len(head)) + head + bytes(blob)); print('total', tot, os.path.getsize(path) // 1024, 'KB')
