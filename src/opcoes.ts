/** Preferências do jogador, guardadas no navegador. */
export interface Opcoes {
  camera: number; sens: number; inverteY: boolean; centro: number; salto: boolean; campo: number; tremor: number; zoom: number; altura: number;
  geral: number; efeitos: number; motor: number; musica: number; nitidez: number; retrovisor: boolean; dificuldade: number;
}
const PADRAO: Opcoes = { camera: 1, sens: .5, inverteY: false, centro: 1, salto: true, campo: .5, tremor: .7, zoom: 1, altura: 0, geral: .9, efeitos: 1, motor: .9, musica: .8, nitidez: 0, retrovisor: true, dificuldade: 1 };
const CHAVE = 'ameoni.opcoes';
// o jogo já se chamou Dilúvio: traz o que ficou salvo com o nome antigo
try { for (const k of ['opcoes', 'recorde', 'fuga']) { const v = localStorage.getItem('diluvio.' + k); if (v !== null) { if (localStorage.getItem('ameoni.' + k) === null) localStorage.setItem('ameoni.' + k, v); localStorage.removeItem('diluvio.' + k); } } } catch { /* sem armazenamento */ }
function le(): Opcoes { try { const s = JSON.parse(localStorage.getItem(CHAVE) ?? '{}') as Record<string, unknown>, o = { ...PADRAO } as Record<string, unknown>; for (const k in PADRAO) if (typeof s[k] === typeof o[k] && (typeof s[k] !== 'number' || Number.isFinite(s[k]))) o[k] = s[k]; return o as unknown as Opcoes; } catch { return { ...PADRAO }; } }
export const op = le();
let espera = 0;
function grava() { clearTimeout(espera); espera = 0; try { localStorage.setItem(CHAVE, JSON.stringify(op)); } catch { /* sem armazenamento, vale só nesta sessão */ } }
export function guarda() { clearTimeout(espera); espera = window.setTimeout(grava, 250); }
addEventListener('pagehide', () => { if (espera) grava(); });   // fechar logo depois de mexer não perde o ajuste
/** Volta ao padrão só os campos pedidos; com a câmera, volta também o que a roda e o mouse mudaram nela. */
export function restaura(ks: readonly string[]) { const o = op as unknown as Record<string, unknown>; for (const k of ks.includes('camera') ? [...ks, 'zoom', 'altura'] : ks) if (k in PADRAO) o[k] = PADRAO[k as keyof Opcoes]; guarda(); }
