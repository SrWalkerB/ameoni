import * as THREE from 'three';
import '@fontsource/dela-gothic-one';
import '@fontsource/chakra-petch/600.css';
import '@fontsource/chakra-petch/700.css';
import { rng } from '../sim/math';

export interface Sign { u: number; v: number; w: number; h: number; color: THREE.Color; shape: 'alto' | 'largo' | 'painel' }
export const NEON = ['#19e3ff', '#ff2a8a', '#ff7a1a', '#9d5cff', '#38ff9c', '#ffd23a', '#ff3b30', '#4b7bff'];

const TALL = ['ラーメン', '電脳街', '夜市', '薬局', 'ホテル', '寿司', '未来堂', '雨宿り', 'カラオケ', '酒場', 'BAR', 'PASTEL', 'AÇAÍ', 'MOTEL', 'CAFÉ', '東洋街', '銀河', '質屋'];
const WIDE = ['NEO LIBERDADE', 'KARAOKÊ 24H', 'OFICINA KURO', 'ラーメン横丁', 'FARMÁCIA', 'SINTÉTICOS', 'PASTELARIA', '電脳部品', 'HOTEL AURORA', 'CHUVA ÁCIDA?', 'MEMÓRIAS', '夜のバス'];
const PANEL: [string, string, string][] = [['未来', 'ARATU', 'corpos sob medida'], ['KURO', 'COLA', 'gelada até no fim'], ['眠', 'NOITE', 'sono em cápsulas'], ['音', 'VINIL', 'rádio 88.7'], ['ÓRBITA', '宇宙', 'embarque às 23h'], ['TIGRE', '虎', 'pneus de chuva']];

/** Desenha todos os letreiros num atlas. São marcas inventadas, no clima de uma Liberdade futurista. */
export async function makeSigns(): Promise<{ tex: THREE.Texture; signs: Sign[] }> {
  const all = [...TALL, ...WIDE, ...PANEL.flat()].join('');
  await Promise.all([document.fonts.load('400 80px "Dela Gothic One"', all), document.fonts.load('700 80px "Chakra Petch"', all), document.fonts.load('600 80px "Chakra Petch"', all)]);
  const S = 2048, cv = document.createElement('canvas'); cv.width = cv.height = S;
  const c = cv.getContext('2d')!; c.fillStyle = '#000'; c.fillRect(0, 0, S, S); c.textAlign = 'center'; c.textBaseline = 'middle';
  const R = rng(3), signs: Sign[] = [];
  const jp = '"Dela Gothic One"', la = '700 1px "Chakra Petch"';
  const font = (px: number, t: string) => { c.font = /[^\x00-\xff]/.test(t) ? `400 ${px}px ${jp}` : la.replace('1px', px + 'px'); };
  const fit = (t: string, w: number, max: number) => { font(max, t); const k = Math.min(1, w / c.measureText(t).width); font(max * k, t); };
  const push = (x: number, y: number, w: number, h: number, col: string, shape: Sign['shape']) =>
    signs.push({ u: x / S, v: 1 - (y + h) / S, w: w / S, h: h / S, color: new THREE.Color(col), shape });
  const tube = (draw: () => void, col: string, lw: number) => {        // tubo de neon: halo, cor e miolo branco
    c.save(); c.lineJoin = 'round'; c.strokeStyle = col; c.shadowColor = col; c.shadowBlur = 22; c.lineWidth = lw; draw(); c.shadowBlur = 8; draw(); c.strokeStyle = '#fff'; c.globalAlpha = .75; c.lineWidth = lw * .3; draw(); c.restore();
  };
  // 18 verticais de 112x640
  TALL.forEach((t, i) => {
    const w = 112, h = 640, x = i * 113 + 1, y = 2, col = NEON[Math.floor(R() * 8)], col2 = NEON[Math.floor(R() * 8)], box = R() < .45, ch = [...t];
    c.fillStyle = box ? col : '#08070c'; c.fillRect(x, y, w, h);
    if (box) { const g = c.createLinearGradient(x, 0, x + w, 0); g.addColorStop(0, 'rgba(0,0,0,.45)'); g.addColorStop(.5, 'rgba(255,255,255,.25)'); g.addColorStop(1, 'rgba(0,0,0,.45)'); c.fillStyle = g; c.fillRect(x, y, w, h); }
    const step = Math.min(118, (h - 60) / ch.length), px = Math.min(84, step * .86);
    ch.forEach((k, j) => { const cy = y + h / 2 + (j - (ch.length - 1) / 2) * step; font(px, k); if (box) { c.fillStyle = '#0a0508'; c.fillText(k, x + w / 2, cy); } else { tube(() => c.strokeText(k, x + w / 2, cy), col, 7); } });
    if (!box) tube(() => c.strokeRect(x + 9, y + 9, w - 18, h - 18), col2, 5);
    push(x, y, w, h, col, 'alto');
  });
  // 12 horizontais de 660x150
  WIDE.forEach((t, i) => {
    const w = 660, h = 150, x = 8 + (i % 3) * 680, y = 660 + Math.floor(i / 3) * 160, col = NEON[Math.floor(R() * 8)], box = R() < .35;
    c.fillStyle = box ? col : '#07060a'; c.fillRect(x, y, w, h); fit(t, w - 70, 92);
    if (box) { c.fillStyle = '#0a0508'; c.fillText(t, x + w / 2, y + h / 2 + 4); } else { tube(() => c.strokeText(t, x + w / 2, y + h / 2 + 4), col, 6); tube(() => { c.beginPath(); c.moveTo(x + 24, y + h - 14); c.lineTo(x + w - 24, y + h - 14); c.stroke(); }, NEON[Math.floor(R() * 8)], 5); }
    push(x, y, w, h, col, 'largo');
  });
  // 6 painéis de 670x340
  PANEL.forEach(([a, b, d], i) => {
    const w = 670, h = 340, x = 6 + (i % 3) * 680, y = 1312 + Math.floor(i / 3) * 352, c1 = NEON[(i * 3 + 1) % 8], c2 = NEON[(i * 5 + 3) % 8];
    c.save(); c.beginPath(); c.rect(x, y, w, h); c.clip();
    const g = c.createLinearGradient(x, y, x + w, y + h); g.addColorStop(0, c1); g.addColorStop(.55, '#120818'); g.addColorStop(1, c2); c.fillStyle = g; c.fillRect(x, y, w, h);
    for (let k = 0; k < 14; k++) { c.strokeStyle = k % 2 ? c1 : c2; c.globalAlpha = .55; c.lineWidth = 3; c.beginPath(); c.arc(x + w * .8, y + h * .46, 14 + k * 13, 0, 7); c.stroke(); }
    c.globalAlpha = 1; c.textAlign = 'left'; c.fillStyle = '#fff'; fit(a, w * .55, 130); c.fillText(a, x + 28, y + 96); c.fillStyle = '#fff'; fit(b, w * .5, 100); c.fillText(b, x + 28, y + 206);
    c.font = '600 34px "Chakra Petch"'; c.fillStyle = 'rgba(255,255,255,.85)'; c.fillText(d, x + 30, y + 292); c.textAlign = 'center';
    c.globalAlpha = .22; c.fillStyle = '#000'; for (let q = 0; q < h; q += 5) c.fillRect(x, y + q, w, 2); c.restore();
    push(x, y, w, h, '#' + new THREE.Color(c1).lerp(new THREE.Color(c2), .5).getHexString(), 'painel');
  });
  const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8; tex.minFilter = THREE.LinearMipmapLinearFilter;
  return { tex, signs };
}
