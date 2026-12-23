import { PLANOS } from './camera';
import type { Game, Placar } from './jogo';
import { guarda, op, restaura, type Opcoes } from './opcoes';
import { clamp } from './sim/math';

const $ = <T extends HTMLElement>(q: string, em: ParentNode = document) => em.querySelector<T>(q)!;
const el = (tag: string, txt = '', cls = '') => { const e = document.createElement(tag); if (txt) e.textContent = txt; if (cls) e.className = cls; return e; };
const num = (x: number, d = 0) => x.toLocaleString('pt-BR', { minimumFractionDigits: d, maximumFractionDigits: d });
const relogio = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
const calmo = matchMedia('(prefers-reduced-motion: reduce)');

type Tela = 'carga' | 'inicio' | 'pausa' | 'fim' | 'opcoes' | 'controles' | 'creditos' | 'fora';
/** Telas abertas a partir de outra: Voltar leva de volta para ela. */
const FILHAS: readonly string[] = ['opcoes', 'controles', 'creditos'];
type Acao = 'cima' | 'baixo' | 'menos' | 'mais' | 'abaAntes' | 'abaDepois' | 'ok' | 'volta';
type Campo = { k: keyof Opcoes | 'cheia'; nome: string } & ({ tipo: 'nivel' } | { tipo: 'troca' } | { tipo: 'escolha'; de: readonly string[] });

const CAMPOS: [string, Campo[]][] = [
  ['Câmera', [
    { k: 'camera', nome: 'Posição', tipo: 'escolha', de: PLANOS.map(p => p.nome) },
    { k: 'campo', nome: 'Campo de visão', tipo: 'nivel' },
    { k: 'tremor', nome: 'Tremor', tipo: 'nivel' },
    { k: 'sens', nome: 'Sensibilidade', tipo: 'nivel' },
    { k: 'inverteY', nome: 'Inverter vertical', tipo: 'troca' },
    { k: 'centro', nome: 'Voltar para trás do carro', tipo: 'escolha', de: ['Rápido', 'Devagar', 'Nunca'] },
    { k: 'salto', nome: 'Mostrar o colosso no salto', tipo: 'troca' }]],
  ['Corrida', [{ k: 'dificuldade', nome: 'Dificuldade', tipo: 'escolha', de: ['Fácil', 'Normal', 'Difícil'] }]],
  ['Som', [{ k: 'geral', nome: 'Geral', tipo: 'nivel' }, { k: 'efeitos', nome: 'Efeitos', tipo: 'nivel' }, { k: 'motor', nome: 'Motor', tipo: 'nivel' }, { k: 'musica', nome: 'Música', tipo: 'nivel' }]],
  ['Imagem', [...(document.fullscreenEnabled ? [{ k: 'cheia', nome: 'Tela cheia', tipo: 'troca' } as Campo] : []), { k: 'nitidez', nome: 'Nitidez', tipo: 'escolha', de: ['Automática', 'Alta', 'Média', 'Baixa'] }, { k: 'retrovisor', nome: 'Retrovisor', tipo: 'troca' }]],
];
/** Cada bloco é um grupo de linhas: ação, teclas e botões do controle. */
const MAPA: [string, string[], string[]][][] = [
  [['Virar', ['A', 'D', 'esq', 'dir'], ['L']], ['Acelerar', ['W', 'cima'], ['RT']], ['Frear', ['S', 'baixo'], ['LT']], ['Nitro', ['Shift'], ['A']], ['Freio de mão', ['Espaço'], ['B']]],
  [['Girar a câmera', ['Mouse'], ['R']], ['Aproximar e afastar', ['Roda do mouse'], []], ['Trocar a câmera', ['V'], ['Select']], ['Recentrar a câmera', ['Botão do meio'], ['R3']], ['Olhar para trás', ['C'], ['Y']]],
  [['Música', ['M'], []], ['Pausar', ['Esc'], ['Start']]],
];
const TECLAS: Record<string, Acao> = { ArrowUp: 'cima', KeyW: 'cima', ArrowDown: 'baixo', KeyS: 'baixo', ArrowLeft: 'menos', KeyA: 'menos', ArrowRight: 'mais', KeyD: 'mais', KeyQ: 'abaAntes', KeyE: 'abaDepois', Enter: 'ok', NumpadEnter: 'ok', Space: 'ok', Escape: 'volta', KeyP: 'volta', Backspace: 'volta' };
const DIRIGIR = ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'ShiftLeft', 'ShiftRight'];
/** Desenho de uma tecla ou de um botão do controle. */
function tampa(k: string, pad = false) {
  if (['cima', 'baixo', 'esq', 'dir'].includes(k)) { const e = el('kbd'); e.append(el('i', '', k)); return e; }
  return el('kbd', k, !pad ? '' : /^[ABXY]$/.test(k) ? 'face' : /^[LR]$/.test(k) ? 'alavanca' : /^[LR][TB]$/.test(k) ? 'gatilho' : 'pilula');
}

/** Menus do jogo: abertura, pausa, resultado, opções e controles, por teclado, mouse ou controle. */
export class Menu {
  private raiz = $('#menu'); private lataria = $('#lataria'); private g?: Game;
  private tela: Tela = 'carga'; private de: Tela = 'inicio'; private aba = 0;
  private atual: HTMLElement | null = null; private lembra = new Map<Tela, string>();
  /** Teclas apertadas agora, e as que foram apertadas já com a tela atual aberta: só estas podem repetir. */
  private seguras = new Set<string>(); private novas = new Set<string>();
  private livre = 0; private corte = 0; private ocupado = false; private pad = false; private recorde = 0;
  private botoes: boolean[] = []; private dir = 0; private rep = 0; private aoSoltar = -1; private antes = 0; private desvio = 0; private borda = 0;

  constructor() {
    this.raiz.addEventListener('click', e => { const b = (e.target as HTMLElement).closest<HTMLElement>('[data-ir]'); if (b && performance.now() >= this.livre) this.vai(b.dataset.ir!); });
    this.raiz.addEventListener('pointermove', e => { if (!e.movementX && !e.movementY) return; this.usa(false); const b = (e.target as HTMLElement).closest<HTMLElement>('.lista button, .campo'); if (b && b !== this.atual && performance.now() >= this.livre) this.marca(b); });
    this.raiz.addEventListener('mousedown', e => e.preventDefault());   // clicar no vazio não tira a seleção
    addEventListener('keydown', e => this.tecla(e)); addEventListener('blur', () => this.seguras.clear());
    addEventListener('keyup', e => { this.seguras.delete(e.code); this.novas.delete(e.code); if (this.tela !== 'fora' && e.code === 'Space') e.preventDefault(); });
    addEventListener('pointerdown', () => this.acorda());
    addEventListener('pageshow', e => { if (e.persisted && this.g) this.abre('inicio'); });
    addEventListener('resize', () => this.mede()); document.addEventListener('fullscreenchange', () => { if (this.tela === 'opcoes') this.atualiza(); });

    for (const bloco of MAPA) {
      const tb = el('tbody'); for (const [nome, teclas, botoes] of bloco) { const tr = el('tr'), t = el('td'), c = el('td'); t.append(...teclas.map(k => tampa(k))); c.append(...botoes.map(k => tampa(k, true))); tr.append(el('th', nome), t, c); if (botoes[0] === 'L' || botoes[0] === 'R') c.append(botoes[0] === 'L' ? 'Analógico esquerdo' : 'Analógico direito'); tb.append(tr); }
      $('#mapa').append(tb);
    }
    CAMPOS.forEach(([nome], i) => { const b = el('button', nome) as HTMLButtonElement; b.setAttribute('role', 'tab'); b.tabIndex = -1; b.addEventListener('click', () => this.vaiAba(i)); $('.abas div').append(b); });
    const [q, e] = this.raiz.querySelectorAll<HTMLElement>('.abas kbd'); q.addEventListener('click', () => this.faz('abaAntes')); e.addEventListener('click', () => this.faz('abaDepois'));
    const quadro = (t: number) => { requestAnimationFrame(quadro); const dt = Math.min(.05, (t - this.antes) / 1000); this.antes = t; this.controle(t); this.enquadra(dt); }; requestAnimationFrame(quadro);
  }

  // --- carregamento ---
  barra(v: number) { const f = $('.marca .faixa'); f.style.setProperty('--v', String(v)); f.setAttribute('aria-valuenow', String(Math.round(v * 100))); }
  falha(t: string) { $('#carga').hidden = true; const e = $('#erro'); e.hidden = false; e.textContent = t; $('section[data-de="carga"] .lista').hidden = false; this.marca(this.itens()[0]); }
  liga(g: Game) {
    this.g = g; this.recorde = g.best; $('.marca .faixa').removeAttribute('role');
    g.onPause = p => { if (p) { const W = g.world, livre = !Number.isFinite(W.meta); this.numeros('#agora', [livre ? ['Distância', `${num(W.car.s / 1000, 2)} km`] : ['Faltam', `${num(Math.max(0, W.meta - W.car.s) / 1000, 2)} km`], ...(livre && g.best ? [['Recorde', `${num(g.best, 2)} km`] as [string, string]] : !livre && g.fuga ? [['Melhor fuga', relogio(g.fuga)] as [string, string]] : [])]); this.abre('pausa'); } else this.fecha(); };
    g.onEnd = p => this.fim(p); g.onStart = () => this.fecha(); this.abre('inicio');
  }

  // --- telas ---
  private abre(t: Tela) {
    if (this.atual?.dataset.id) this.lembra.set(this.tela, this.atual.dataset.id);
    const filha = FILHAS.includes(this.tela); clearTimeout(this.corte); this.ocupado = false; this.tela = t; this.raiz.dataset.tela = this.lataria.dataset.x = t;
    // o que já vinha apertado da corrida não vale no menu: precisa soltar e apertar de novo
    this.novas.clear(); this.botoes = Array(24).fill(true); this.dir = NaN; this.aoSoltar = -1; this.livre = performance.now() + (t === 'pausa' && !filha ? 180 : 0);
    if (t === 'opcoes') this.campos(); if (t === 'inicio') { const m = this.g!.best, f = this.g!.fuga; $('#recorde').replaceChildren(...(f ? ['Melhor fuga ', el('b', relogio(f))] : []), ...(f && m ? [el('i')] : []), ...(m ? ['Corrida livre ', el('b', `${num(m, 2)} km`)] : [])); }
    this.mede(); this.previa(); this.dicas(); this.marca(null); if (t === 'fim') return; const L = this.itens(); this.marca((filha && L.find(b => b.dataset.id === this.lembra.get(t))) || L[0] || null);
  }
  /** A corrida assume a tela. Quem já está com o pé no acelerador não precisa soltar e apertar de novo. */
  private fecha() { this.marca(null); this.tela = 'fora'; this.raiz.dataset.tela = 'fora'; this.borda = 0; if (!this.ocupado) this.lataria.dataset.x = 'fora'; for (const k of DIRIGIR) if (this.seguras.has(k)) this.g?.keys.add(k); }
  /** Troca de cena: a lataria cobre a tela, a cena muda por baixo e ela sai pela direita. */
  private corta(muda: () => void) {
    if (this.ocupado) return; if (calmo.matches) { muda(); return; } this.ocupado = true; this.raiz.classList.add('corta'); this.lataria.dataset.x = 'cobre';
    this.corte = window.setTimeout(() => { this.raiz.classList.remove('corta'); this.desvio = 0; muda(); if (this.g) this.g.pipe.post.uFade.value = 1; this.ocupado = true; this.lataria.dataset.x = 'cobre'; this.corte = window.setTimeout(() => {
      this.ocupado = false; this.lataria.dataset.x = 'sai';
      this.corte = window.setTimeout(() => { const l = this.lataria; l.style.transition = 'none'; l.dataset.x = this.tela; l.getBoundingClientRect(); l.style.transition = ''; }, 480);   // volta para a esquerda sem atravessar a tela
    }, 60); }, 300);
  }
  private itens() { return [...this.raiz.querySelectorAll<HTMLElement>(`section[data-de="${this.tela}"] :is(.campo, .lista:not([hidden]) button)`)].map(b => { b.dataset.id ??= b.dataset.ir ?? b.dataset.k; return b; }); }
  private marca(b: HTMLElement | null) { this.atual?.classList.remove('sel'); this.atual = b; if (b) { b.classList.add('sel'); b.focus({ preventScroll: true }); } else (document.activeElement as HTMLElement | null)?.blur(); }
  /** Na abertura, a aba Câmera mostra a câmera da corrida, para ver o ajuste na hora. */
  private previa() { const g = this.g; if (!g) return; const quer = this.tela === 'opcoes' && this.de === 'inicio' && this.aba === 0; if (quer && g.mode === 'capa') { g.mode = 'mostra'; g.rig.zera(); } else if (!quer && g.mode === 'mostra') g.mode = 'capa'; }
  /** Onde fica a borda do painel, em fração da largura (o CSS decide). */
  private mede() { this.borda = this.tela === 'fora' || this.tela === 'inicio' ? 0 : parseFloat(getComputedStyle(this.lataria).getPropertyValue('--x')) / 100 || 0; }
  /** Leva o centro da cena para a parte da tela que o painel deixa livre. */
  private enquadra(dt: number) {
    const g = this.g; if (!g) return; const x = this.ocupado ? 0 : this.borda, w = innerWidth, h = innerHeight;
    const quer = x && x < .9 ? (x * w + h * .15) / 2 / w * (g.mode === 'capa' ? .5 : 1) : 0; if (!quer && !this.desvio) return;
    this.desvio = calmo.matches || Math.abs(quer - this.desvio) < .0008 ? quer : this.desvio + (quer - this.desvio) * (1 - Math.exp(-8 * dt)); if (this.desvio) g.cam.setViewOffset(w, h, -this.desvio * w, 0, w, h); else g.cam.clearViewOffset();
  }

  // --- comandos ---
  /** O navegador só libera o som depois do primeiro gesto. */
  private acorda() { if (!this.g) return; this.g.sound.start(); this.g.volumes(); }
  private som(forte = false) { this.g?.sound.clique(forte); }
  private usa(pad: boolean) { if (pad === this.pad) return; this.pad = pad; this.dicas(); }

  private tecla(e: KeyboardEvent) {
    this.seguras.add(e.code); if (this.tela === 'fora' || e.ctrlKey || e.metaKey || e.altKey) return; if (!e.repeat) this.novas.add(e.code);
    if (e.code === 'Tab') { e.preventDefault(); this.faz(e.shiftKey ? 'cima' : 'baixo'); return; }
    const a = TECLAS[e.code]; if (!a) return; e.preventDefault(); e.stopImmediatePropagation();   // o jogo escuta as mesmas teclas: sem isto, o Esc que continua pausaria de novo
    this.usa(false); if (e.repeat && (!this.novas.has(e.code) || a === 'ok' || a === 'volta')) return; this.acorda(); this.faz(a);
  }
  private faz(a: Acao) {
    if (this.ocupado || performance.now() < this.livre || this.tela === 'fora') return; const t = this.tela;
    if (a === 'cima') this.anda(-1); else if (a === 'baixo') this.anda(1); else if (a === 'menos') this.ajusta(-1); else if (a === 'mais') this.ajusta(1);
    else if (a === 'abaAntes' || a === 'abaDepois') { if (t === 'opcoes') this.vaiAba((this.aba + (a === 'abaAntes' ? -1 : 1) + CAMPOS.length) % CAMPOS.length); }
    else if (a === 'ok') { if (this.atual?.dataset.ir) this.vai(this.atual.dataset.ir); else if (this.campo()?.tipo !== 'nivel') this.ajusta(1); }
    else if (FILHAS.includes(t)) this.vai('volta'); else if (t === 'pausa') this.vai('continua'); else if (t === 'fim') this.vai('sai');
  }
  private vai(a: string) {
    if (a === 'recarrega') { location.reload(); return; } const g = this.g; if (!g || this.ocupado) return; this.som(true);
    if (a === 'corre' || a === 'foge' || a === 'livre') this.corta(() => g.corre(a === 'corre' ? undefined : a === 'livre')); else if (a === 'sai') this.corta(() => { g.menu(); this.abre('inicio'); }); else if (a === 'colosso') this.corta(() => { location.href = `${import.meta.env.BASE_URL}animacoes.html`; });
    else if (a === 'continua') g.pause(false); else if (FILHAS.includes(a)) { this.de = this.tela; this.abre(a as Tela); } else if (a === 'licencas') window.open(`${import.meta.env.BASE_URL}licencas.txt`, '_blank', 'noopener'); else if (a === 'volta') this.abre(this.de);
    else if (a === 'restaura') { restaura(CAMPOS[this.aba][1].map(f => f.k)); if (!this.aba) { g.rig.centra(); g.rig.zera(); } g.volumes(); this.atualiza(); }
  }
  private anda(d: number) { const L = this.itens(); if (L.length < 2) return; const i = L.indexOf(this.atual!); this.marca(L[i < 0 ? 0 : (i + d + L.length) % L.length]); this.som(); }

  private controle(t: number) {
    const p = navigator.getGamepads?.().find(Boolean); if (!p) return; const B = p.buttons.map(b => b.pressed), aperta = (i: number) => B[i] && !this.botoes[i], eixo = (i: number) => (Math.abs(p.axes[i] ?? 0) > .55 ? Math.sign(p.axes[i]) : 0);
    const y = (B[13] ? 1 : 0) - (B[12] ? 1 : 0) || eixo(1), x = (B[15] ? 1 : 0) - (B[14] ? 1 : 0) || eixo(0), dir = y ? y * 2 : x, antes = this.botoes;
    if (this.tela !== 'fora' && this.tela !== 'carga') {
      if (dir || B.some((b, i) => b && !antes[i])) this.usa(true);
      // Start e B também agem na corrida: continua só quando soltar, para o jogo não receber o mesmo toque
      if (this.aoSoltar >= 0) { if (!B[this.aoSoltar]) { this.aoSoltar = -1; this.faz('volta'); } }
      else if (this.tela === 'pausa' && (aperta(9) || aperta(1))) this.aoSoltar = aperta(9) ? 9 : 1;
      else if (aperta(0)) this.faz('ok'); else if (aperta(1)) this.faz('volta'); else if (aperta(4)) this.faz('abaAntes'); else if (aperta(5)) this.faz('abaDepois');
      else if (!dir) this.dir = 0; else if (!Number.isNaN(this.dir) && (dir !== this.dir || t > this.rep)) { this.rep = t + (dir !== this.dir ? 380 : 105); this.dir = dir; this.faz(y ? (y > 0 ? 'baixo' : 'cima') : x > 0 ? 'mais' : 'menos'); }
    }
    if (antes === this.botoes) this.botoes = B; else this.botoes = this.botoes.map((_, i) => !!B[i]);
  }
  private dicas() {
    const t = this.tela, P = this.pad; $('.abas kbd:first-child').replaceWith(this.tampaAba(P ? 'LB' : 'Q', 'abaAntes')); $('.abas kbd:last-child').replaceWith(this.tampaAba(P ? 'RB' : 'E', 'abaDepois'));
    const ok: [string[], string] = [[P ? 'A' : 'Enter'], 'Confirmar'], volta = (n: string): [string[], string] => [[P ? 'B' : 'Esc'], n];
    const D: [string[], string][] = t === 'opcoes' ? [[['esq', 'dir'], 'Ajustar'], volta('Voltar')] : t === 'controles' ? [volta('Voltar')] : t === 'creditos' ? [ok, volta('Voltar')] : t === 'pausa' ? [ok, volta('Continuar')] : t === 'fim' ? [ok, volta('Menu principal')] : t === 'inicio' ? [[['cima', 'baixo'], 'Escolher'], ok] : [];
    $('#dicas').replaceChildren(...D.map(([k, n]) => { const s = el('span'); s.append(...k.map(q => tampa(q, P)), n); return s; }));
  }
  private tampaAba(k: string, a: Acao) { const b = tampa(k, this.pad); b.addEventListener('click', () => this.faz(a)); return b; }

  // --- opções ---
  private campo() { return this.tela === 'opcoes' ? CAMPOS[this.aba][1].find(f => f.k === this.atual?.dataset.k) : undefined; }
  private valor(f: Campo) { return f.k === 'cheia' ? !!document.fullscreenElement : op[f.k]; }
  private vaiAba(i: number) { this.aba = i; this.som(); this.campos(); this.previa(); this.marca(this.itens()[0]); }
  private campos() {
    [...$('.abas div').children].forEach((b, i) => b.setAttribute('aria-selected', String(i === this.aba)));
    $('#campos').replaceChildren(...CAMPOS[this.aba][1].map(f => {
      const d = el('div', '', 'campo'), v = el('div', '', 'valor ' + f.tipo); d.tabIndex = -1; d.dataset.k = f.k; d.setAttribute('role', f.tipo === 'nivel' ? 'slider' : f.tipo === 'troca' ? 'switch' : 'spinbutton'); d.setAttribute('aria-label', f.nome); d.append(el('span', f.nome), v);
      if (f.tipo === 'nivel') {
        for (let i = 0; i < 20; i++) v.append(el('i')); v.append(el('b'));
        const poe = (e: PointerEvent) => { const a = v.children[0].getBoundingClientRect(), z = v.children[19].getBoundingClientRect(); this.poe(f, clamp(Math.round((e.clientX - a.left) / (z.right - a.left) * 20) / 20)); };
        v.addEventListener('pointerdown', e => { if (e.button) return; v.setPointerCapture(e.pointerId); this.marca(d); poe(e); }); v.addEventListener('pointermove', e => { if (v.hasPointerCapture(e.pointerId)) poe(e); });
      } else {
        for (const k of [-1, 1]) { const b = el('button', '', k < 0 ? 'esq' : 'dir') as HTMLButtonElement; b.tabIndex = -1; b.setAttribute('aria-label', k < 0 ? 'Anterior' : 'Próximo'); b.addEventListener('click', e => { e.stopPropagation(); this.marca(d); this.ajusta(k); }); v.append(b); if (k < 0) v.append(el('b')); }
        v.addEventListener('click', () => { this.marca(d); this.ajusta(1); });
      }
      this.mostra(d, f); return d;
    }));
  }
  private atualiza() { for (const f of CAMPOS[this.aba][1]) this.mostra($(`.campo[data-k="${f.k}"]`), f); }
  private mostra(d: HTMLElement, f: Campo) {
    const x = this.valor(f), txt = f.tipo === 'nivel' ? String(Math.round((x as number) * 100)) : f.tipo === 'troca' ? (x ? 'Sim' : 'Não') : f.de[x as number]; $('b', d).textContent = txt;
    if (f.tipo === 'nivel') d.querySelectorAll('i').forEach((i, n) => i.classList.toggle('on', n < Math.round((x as number) * 20)));
    if (f.tipo === 'troca') d.setAttribute('aria-checked', String(x)); else { d.setAttribute('aria-valuenow', String(f.tipo === 'nivel' ? txt : x)); d.setAttribute('aria-valuetext', txt); }
  }
  private poe(f: Campo, v: number | boolean) {
    if (this.valor(f) === v) return; this.som();
    if (f.k === 'cheia') { if (v) document.documentElement.requestFullscreen().then(() => (navigator as unknown as { keyboard?: { lock(k: string[]): Promise<void> } }).keyboard?.lock(['Escape'])).catch(() => { /* o navegador recusou */ }); else void document.exitFullscreen(); return; }
    (op as unknown as Record<string, unknown>)[f.k] = v; if (f.k === 'camera') { this.g?.rig.centra(); this.g?.rig.zera(); } guarda(); if (this.aba === 1) this.g?.volumes(); this.mostra($(`.campo[data-k="${f.k}"]`), f);
  }
  private ajusta(d: number) {
    const f = this.campo(); if (!f) { if (this.atual?.closest('.curta')) this.anda(d); return; } const x = this.valor(f);
    this.poe(f, f.tipo === 'nivel' ? clamp(Math.round((x as number) * 20 + d) / 20) : f.tipo === 'troca' ? !x : ((x as number) + d + f.de.length) % f.de.length);
  }

  // --- resultado ---
  private numeros(q: string, L: [string, string][]) { $(q).replaceChildren(...L.map(([a, b]) => { const d = el('div'); d.append(el('dt', a), el('dd', b)); return d; })); }
  private fim(p: Placar) {
    const velho = p.meta || (p.novo ? this.recorde : p.recorde), teto = Math.max(p.km, velho) || 1; this.recorde = p.recorde; this.raiz.classList.toggle('venceu', p.venceu); this.abre('fim');
    $('#motivo').textContent = p.motivo; $('#novo').hidden = !p.novo; $('#novo').textContent = p.meta ? 'Melhor tempo' : 'Novo recorde'; $('#feito span').hidden = p.venceu; const R = $('#regua'); R.hidden = !velho || p.venceu; R.style.setProperty('--r', String(velho / teto)); R.classList.toggle('cedo', velho / teto < .55); $('span', R).textContent = p.meta ? `Comporta ${num(velho, 1)} km` : `${p.novo ? 'Recorde anterior' : 'Recorde'} ${num(velho, 2)} km`;
    this.numeros('#numeros', [...(!p.venceu ? [['Tempo', relogio(p.tempo)] as [string, string]] : p.melhor ? [[p.novo ? 'Tempo anterior' : 'Melhor tempo', relogio(p.melhor)] as [string, string]] : []), ['Velocidade máxima', `${num(p.veloz)} km/h`], ...(p.perto < 900 ? [['Mais perto do colosso', `${num(p.perto)} m`] as [string, string]] : []), ['Por um triz', num(p.triz)], ['Saltos', num(p.saltos)]]);
    // a distância sobe enquanto as opções ainda não respondem: quem perdeu acelerando não confirma sem querer
    const t0 = performance.now(), dura = calmo.matches ? 0 : 850; this.livre = t0 + 1000; const passo = () => { const q = clamp((performance.now() - t0) / dura || 0), v = dura ? 1 - (1 - q) ** 3 : 1; $('#feito b').textContent = p.venceu ? relogio(p.tempo * v) : num(p.km * v, 2); R.style.setProperty('--v', String(p.km * v / teto)); if (v < 1 && this.tela === 'fim') requestAnimationFrame(passo); }; passo();
    setTimeout(() => { if (this.tela === 'fim' && !this.atual) { this.novas.clear(); this.marca(this.itens()[0]); } }, 1010);
  }
}
