import { clamp } from './sim/math';

/** Leitura única do controle, já no desenho padrão: analógicos e gatilhos calibrados, botões na ordem do navegador. */
export interface Pad { steer: number; gas: number; brake: number; olhaX: number; olhaY: number; b: boolean[]; eixoX: number; eixoY: number }

/** Folga no centro e no fim do curso: analógico gasto ou empurrado na diagonal também chega a 100%. */
const curso = (x: number, folga: number, cheio: number) => Math.sign(x) * clamp((Math.abs(x) - folga) / (cheio - folga));

let dono = -1; const visto = new Map<number, { t: number; eixos: number[]; gat: boolean[] }>();
/** O controle em uso é o último que mexeu: receptores e aparelhos parados na lista não contam. */
function emUso() {
  let melhor: Gamepad | null = null; const L = navigator.getGamepads?.() ?? [];
  for (const p of L) {
    if (!p?.connected) continue; let v = visto.get(p.index); if (!v) visto.set(p.index, v = { t: -1, eixos: [...p.axes], gat: [] });
    if (p.buttons.some(b => b.pressed || b.value > .2) || p.axes.some((a, i) => Math.abs(a - (v.eixos[i] ?? 0)) > .3)) { v.t = p.timestamp || performance.now(); v.eixos = [...p.axes]; }
    if (!melhor || v.t > visto.get(melhor.index)!.t || (v.t === visto.get(melhor.index)!.t && p.index === dono)) melhor = p;
  }
  dono = melhor?.index ?? -1; return melhor;
}

export function lePad(): Pad | null {
  const p = emUso(); if (!p) return null; const A = (i: number) => p.axes[i] ?? 0; let b = p.buttons.map(q => q.pressed), lt = p.buttons[6]?.value ?? 0, rt = p.buttons[7]?.value ?? 0, rx = A(2), ry = A(3);
  // sem desenho padrão (Firefox no Linux): gatilhos são os eixos 2 e 5, a cruzeta os eixos 6 e 7, e os botões mudam de lugar
  if (p.mapping !== 'standard' && p.axes.length >= 6) {
    const v = visto.get(p.index)!, B = b, sony = B.length >= 13, gat = (i: number) => { if (A(i) < -.5) v.gat[i] = true; return v.gat[i] ? (A(i) + 1) / 2 : Math.max(0, A(i)); };   // o eixo lê zero até o primeiro toque
    lt = gat(2); rt = gat(5); rx = A(3); ry = A(4); const de = sony ? [0, 1, 3, 2, 4, 5, 6, 7, 8, 9, 11, 12] : [0, 1, 2, 3, 4, 5, -1, -1, 6, 7, 9, 10];
    b = [...de.map(i => !!B[i]), A(7) < -.5, A(7) > .5, A(6) < -.5, A(6) > .5]; b[6] = lt > .3; b[7] = rt > .3;
  }
  const cruz = (b[15] ? 1 : 0) - (b[14] ? 1 : 0), m = Math.hypot(rx, ry), olha = m > .12 ? clamp((m - .12) / .8) ** 1.5 / m : 0;
  return { steer: cruz || curso(A(0), .1, .85), gas: curso(rt, .04, .75), brake: curso(lt, .04, .8), olhaX: rx * olha, olhaY: ry * olha, b, eixoX: A(0), eixoY: A(1) };
}
