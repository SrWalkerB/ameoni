import * as THREE from 'three';

export interface Model<I> { parts: Record<string, THREE.BufferGeometry>; info: I }

/** Lê o formato NCM1 gerado por tools/blender/common.py. */
export async function loadModel<I = unknown>(url: string): Promise<Model<I>> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
  const buf = await res.arrayBuffer(), dv = new DataView(buf);
  if (dv.getUint32(0, true) !== 0x314d434e) throw new Error(`${url}: formato desconhecido`);
  const hl = dv.getUint32(4, true), base = 8 + hl;
  const head = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 8, hl)));
  const parts: Model<I>['parts'] = {};
  for (const p of head.parts) {
    const q = new Uint16Array(buf, base + p.p, p.nv * 4), pos = new Float32Array(p.nv * 3);
    for (let i = 0; i < p.nv; i++) for (let k = 0; k < 3; k++) pos[i * 3 + k] = p.lo[k] + (q[i * 4 + k] / 65535) * p.ext[k];
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(new Int8Array(buf, base + p.n, p.nv * 4), 4, true));
    g.setAttribute('aM', new THREE.BufferAttribute(new Uint8Array(buf, base + p.a, p.nv * 4), 4));
    if (p.u !== undefined) { g.setAttribute('uv', new THREE.BufferAttribute(new Uint16Array(buf, base + p.u, p.nv * 2), 2, true)); g.userData.tex = p.t; }
    g.setIndex(new THREE.BufferAttribute(p.w === 4 ? new Uint32Array(buf, base + p.i, p.ni) : new Uint16Array(buf, base + p.i, p.ni), 1));
    parts[p.name] = g;
  }
  return { parts, info: head.info };
}

export interface Maps { c: THREE.Texture; n: THREE.Texture; m: THREE.Texture }

/** Texturas de uma peça: cor (alfa = brilho próprio), normal no espaço da peça e oclusão/rugosidade/metal. */
export async function loadMaps(base: string): Promise<Maps> {
  const one = async (k: string, srgb: boolean) => {
    const res = await fetch(`${base}_${k}.webp`); if (!res.ok) throw new Error(`${base}_${k}.webp: HTTP ${res.status}`);
    const t = new THREE.Texture(await createImageBitmap(await res.blob(), { premultiplyAlpha: 'none', colorSpaceConversion: 'none' }));
    t.flipY = false; t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace; t.anisotropy = 8; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.needsUpdate = true; return t;
  };
  const [c, n, m] = await Promise.all([one('c', true), one('n', false), one('m', false)]); return { c, n, m };
}

/** Mesma peça com menos triângulos: junta os vértices de cada célula de `c` metros e divide os atributos com a original. `fica` diz quais materiais (`aM.x`) não podem perder forma. */
export function leve(g: THREE.BufferGeometry, c: number, fica?: (id: number) => boolean): THREE.BufferGeometry {
  const P = g.attributes.position, A = g.attributes.aM, N = g.attributes.normal, U = g.attributes.uv, I = g.index!, n = P.count, rep = new Uint32Array(n), bits = Math.ceil(Math.log2(n * 2 + 2)), M = 1 << bits, tab = new Int32Array(M).fill(-1), chave = new Float64Array(n), pa = P.array, na = N.array, ua = U?.array, aa = A.array;
  for (let i = 0; i < n; i++) {
    const id = aa[i * 4]; if (fica?.(id)) { rep[i] = i; continue; } const nx = na[i * 4], ny = na[i * 4 + 1], nz = na[i * 4 + 2], ax = Math.abs(nx), ay = Math.abs(ny), az = Math.abs(nz), face = ua ? 0 : ax > ay && ax > az ? (nx > 0 ? 1 : 2) : ay > az ? (ny > 0 ? 3 : 4) : nz > 0 ? 5 : 6;
    const k = ((Math.floor(pa[i * 3] / c) + 512) * 1048576 + (Math.floor(pa[i * 3 + 1] / c) + 512) * 1024 + Math.floor(pa[i * 3 + 2] / c) + 512) * 7 + face + (ua ? (Math.floor(ua[i * 2] / 1366) * 48 + Math.floor(ua[i * 2 + 1] / 1366)) * 8e12 : id * 8e12); chave[i] = k;
    let h = (Math.imul((k % 4294967296) | 0, 0x9e3779b1) ^ Math.imul((k / 4294967296) | 0, 0x85ebca6b)) >>> (32 - bits); while (tab[h] >= 0 && chave[tab[h]] !== k) h = (h + 1) & (M - 1); if (tab[h] < 0) tab[h] = i; rep[i] = tab[h];
  }
  const out: number[] = [], ia = I.array; for (let i = 0; i < ia.length; i += 3) { const a = rep[ia[i]], b = rep[ia[i + 1]], d = rep[ia[i + 2]]; if (a !== b && b !== d && a !== d) out.push(a, b, d); }
  const r = partilha(g); r.setIndex(new THREE.BufferAttribute(n > 65535 ? new Uint32Array(out) : new Uint16Array(out), 1)); return r;
}
/** Geometria nova que usa os mesmos dados na placa: só os atributos de instância serão próprios. */
export function partilha(g: THREE.BufferGeometry) { const r = new THREE.BufferGeometry(); for (const k in g.attributes) r.setAttribute(k, g.attributes[k]); r.setIndex(g.index); r.userData = g.userData; return r; }
