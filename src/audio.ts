import { clamp, lerp } from './sim/math';

/** Todo o som vem de gravações reais CC0 em public/sons (origens em CREDITOS.md). Os laços em mp3 têm sobra igual nas duas pontas, então o atraso do codec não aparece na emenda. */
const LACOS = { chuva: 11, vento: 8, molhado: 7, derrapa: 6, raspao: 2.6, nitro: 6 } as const, MOTOR = [24.4, 83.9, 118.2, 162.1, 225.7] /* explosões por segundo gravadas em cada laço */, FREIO = 100, BARRA = 240 / 115;
const GRUPOS = { passo: 4, golpe: 3, desaba: 3, bloco: 4, pedras: 3, range: 3, rasga: 2, rombo: 2, rugido: 3, rosnado: 3, vulto: 3, passa: 4, batida: 3, leve: 3, vidro: 2, trovao: 3, estouro: 2 } as const;
type Grupo = keyof typeof GRUPOS; type Laco = keyof typeof LACOS; type Canal = { s: AudioBufferSourceNode; g: GainNode }; type Voz = Canal & { r: number; fim: number };
/** v volume, r tom, d distância em metros, ref distância em que o volume cai à metade, eco envio à reverberação, max vozes juntas, vao intervalo mínimo em s */
type Tiro = { v?: number; r?: number; d?: number; ref?: number; eco?: number; max?: number; vao?: number; espera?: number; pan?: number; ui?: boolean };

export class Sound {
  private c?: AudioContext; private sons = new Map<string, { b: AudioBuffer; ini: number }>(); private carga?: Promise<void>; private pronto = false; private vozes = new Map<string, Voz[]>(); private ultimo = new Map<string, number>(); private quando = new Map<string, number>();
  private out!: GainNode; private fx!: GainNode; private mot!: GainNode; private amb!: GainNode; private mus!: GainNode; private eco!: GainNode; private abaixa: GainNode[] = []; private abafa!: BiquadFilterNode; private volMotor!: GainNode;
  private lacos = new Map<string, Canal>(); private camadas: Canal[] = []; private freio?: Canal; private trilha?: Canal;
  private gear = 0; private giro = .12; private pe = 0; private troca = 0; private antes = 0; private jato = false; private raspa = 0; private rosna = 0; private baixo = 0; private lento = 1; 

  private parado = false; private ui!: GainNode; private vol = { geral: 1, efeitos: 1, motor: 1, musica: 1, chuva: 1 };
  /** Volumes das opções; na abertura, motor e efeitos ficam ao fundo da trilha. */
  volumes(o: { geral: number; efeitos: number; motor: number; musica: number }, capa = false) { const k = capa ? .32 : 1; this.vol = { geral: o.geral ** 1.5, efeitos: o.efeitos ** 1.5 * k, motor: o.motor ** 1.5 * k, musica: o.musica ** 1.5, chuva: o.efeitos ** 1.5 }; this.aplica(.12); }
  private aplica(k: number) { const c = this.c; if (!c) return; const t = c.currentTime, v = this.vol, p = this.parado ? 0 : 1, set = (g: GainNode, x: number) => g.gain.setTargetAtTime(x, t, k); set(this.out, .8 * v.geral); set(this.ui, v.chuva * .6); set(this.fx, v.efeitos * p); set(this.eco, p); set(this.mot, v.motor * p); set(this.amb, v.chuva * p); set(this.mus, v.musica * (p || .5)); }
  /** Clique de menu: a alavanca de marcha do próprio carro. */
  clique(forte = false) { this.um('marcha', { v: forte ? .5 : .22, r: forte ? 1 : 1.5, vao: .04, ui: true }); }

  /** Busca e decodifica tudo antes do gesto do jogador. Nunca rejeita: arquivo que falha só fica mudo. */
  load(): Promise<void> {
    return this.carga ??= (async () => {
      const nomes = [...Object.keys(LACOS), 'musica', 'nitro0', 'marcha', ...Object.entries(GRUPOS).flatMap(([g, n]) => Array.from({ length: n }, (_, i) => g + (i + 1)))].map(n => n + '.mp3').concat(MOTOR.map((_, i) => `motor${i}.wav`), 'freio.wav');
      await Promise.all(nomes.map(async f => { try {
        const r = await fetch(`${import.meta.env?.BASE_URL ?? '/'}sons/${f}`); if (!r.ok) return; const b = await new OfflineAudioContext(1, 1, 44100).decodeAudioData(await r.arrayBuffer()), n = f.slice(0, -4);
        let ini = 0; if (!(n in LACOS) && n !== 'musica' && f.endsWith('.mp3')) { const d = b.getChannelData(0); while (ini < d.length && Math.abs(d[ini]) < .004) ini++; ini = Math.max(0, ini - 30) / b.sampleRate; } this.sons.set(n, { b, ini }); // pula o silêncio que o mp3 põe no começo
      } catch { /* só este som fica mudo */ } })); this.pronto = true; this.liga();
    })();
  }

  start() {
    this.gear = 0; this.giro = .12; this.pe = 0; this.jato = false; this.rosna = 0; if (this.c) { void this.c.resume(); return; }
    const c = (this.c = new AudioContext()); this.out = c.createGain(); this.out.gain.value = .8; const lim = c.createDynamicsCompressor(); lim.threshold.value = -12; lim.ratio.value = 8; // saída: reta até 0,7 e curva suave até 0,97, para golpes fortes juntos não estourarem
    const pre = c.createGain(), soft = c.createWaveShaper(), curve = new Float32Array(4097); pre.gain.value = .25; for (let i = 0; i < 4097; i++) { const x = (i / 2048 - 1) * 4, m = Math.abs(x); curve[i] = Math.sign(x) * (m < .7 ? m : .7 + .27 * Math.tanh((m - .7) / .27)); } soft.curve = curve; this.out.connect(lim).connect(pre).connect(soft).connect(c.destination);
    const bus = (v: number, cede = false) => { const g = c.createGain(); g.gain.value = v; if (cede) { const a = c.createGain(); g.connect(a).connect(this.out); this.abaixa.push(a); } else g.connect(this.out); return g; };
    this.fx = bus(1); this.mot = bus(1, true); this.amb = bus(1); this.mus = bus(1, true); this.ui = bus(.6);
    // rua entre prédios: poucos ecos cedo e uma cauda curta que escurece
    const n = Math.floor(c.sampleRate * 1.3), ir = c.createBuffer(2, n, c.sampleRate); for (let k = 0; k < 2; k++) { const d = ir.getChannelData(k); let y = 0; for (let i = 0; i < n; i++) { const t = i / c.sampleRate, f = lerp(.55, .07, Math.min(1, t * 1.4)); y += f * (Math.random() * 2 - 1 - y); d[i] = t < .018 ? 0 : y * Math.exp(-t * 5.2) * Math.min(1, (t - .018) * 60); } for (const e of [.043, .071, .118, .164]) d[Math.floor((e + k * .009) * c.sampleRate)] += .7 * Math.exp(-e * 6); }
    const conv = c.createConvolver(), volta = c.createGain(); conv.buffer = ir; volta.gain.value = .55; this.eco = c.createGain(); this.eco.connect(conv).connect(volta).connect(this.out); this.aplica(.01); this.liga(); void this.load();
  }
  /** Na pausa a corrida se cala, mas o menu continua com som e a trilha fica baixa. */
  pause(p: boolean) { this.parado = p; this.aplica(p ? .05 : .12); }
  /** Aba escondida: tudo em silêncio. */
  dorme(p: boolean) { if (this.c) void (p ? this.c.suspend() : this.c.resume()); }

  /** Põe os laços para girar, mudos, assim que houver contexto e arquivos. */
  private liga() {
    const c = this.c; if (!c || !this.pronto || this.trilha || this.lacos.size) return;
    const gira = (n: string, para: AudioNode, a = 0, dur = 0, v = 0): Canal | undefined => { const b = this.sons.get(n)?.b; if (!b) return; const s = c.createBufferSource(), g = c.createGain(); s.buffer = b; s.loop = true; if (dur) { s.loopStart = a; s.loopEnd = a + dur; } g.gain.value = v; s.connect(g).connect(para); s.start(c.currentTime + .02, dur ? Math.random() * dur : 0); return { s, g }; };
    for (const n of Object.keys(LACOS) as Laco[]) { const k = gira(n, n === 'chuva' || n === 'vento' ? this.amb : this.fx, .1, LACOS[n]); if (k) this.lacos.set(n, k); }
    this.abafa = c.createBiquadFilter(); this.abafa.type = 'lowpass'; this.abafa.frequency.value = 1200; this.abafa.Q.value = .5; this.volMotor = c.createGain(); this.volMotor.gain.value = 0; this.abafa.connect(this.volMotor).connect(this.mot); this.camadas = MOTOR.map((_, i) => gira('motor' + i, this.abafa)!); this.freio = gira('freio', this.abafa);
    // trilha: 8 compassos de entrada e depois 32 em laço
    const m = this.sons.get('musica')?.b; if (m) { const s = c.createBufferSource(), g = c.createGain(); s.buffer = m; s.loop = true; s.loopStart = 8 * BARRA + .05; s.loopEnd = 40 * BARRA + .05; g.gain.value = .36; s.connect(g).connect(this.mus); s.start(c.currentTime + .05); this.trilha = { s, g }; }
  }

  update(o: { u: number; gas: number; boost: boolean; slip: number; air: boolean; dead: boolean; near: number; slow: number }) {
    const c = this.c; if (!c || !this.pronto) return; const t = c.currentTime, dt = clamp(t - this.antes, .001, .1), set = (p: AudioParam | undefined, v: number, k = .05) => p?.setTargetAtTime(v, t, k); this.antes = t;
    const lento = lerp(.8, 1, clamp((o.slow - .6) / .4)), laco = (n: Laco, v: number, r = 1, k = .06) => { const x = this.lacos.get(n); set(x?.g.gain, v, k); set(x?.s.playbackRate, r * lento, .08); };
    if (Math.abs(lento - this.lento) > .004) { this.lento = lento; for (const l of this.vozes.values()) for (const v of l) set(v.s.playbackRate, v.r * lento, .05); set(this.trilha?.s.playbackRate, lerp(1, lento, .6), .08); }
    // marchas: na troca o motor corta um instante e o giro cai
    const G = [0, 16, 29, 43, 58, 74, 112], era = this.gear; while (this.gear < 5 && o.u > G[this.gear + 1]) this.gear++; while (this.gear > 0 && o.u < G[this.gear] - 3) this.gear--;
    if (this.gear !== era && !o.dead) { this.troca = t + .1; this.um('marcha', { v: .5, vao: .15 }); if (this.gear > era && o.gas > .6 && this.gear > 1) this.tiro('estouro', { v: o.boost ? .6 : .4, eco: .25, vao: .3, espera: .05 }); }
    const alvo = o.u < 1.5 && o.gas < .1 ? -.04 : clamp((o.u - G[this.gear] * .55) / (G[this.gear + 1] - G[this.gear] * .55), .12, 1.05) * (o.air ? 1.15 : 1); this.giro = lerp(this.giro, o.dead ? -.04 : alvo, 1 - Math.exp(-dt * (alvo < this.giro ? 15 : 9))); this.pe = lerp(this.pe, t < this.troca || o.dead ? 0 : clamp(o.gas), 1 - Math.exp(-dt * 14));
    const f = lerp(34, 232, this.giro), L = Math.log2; let k = 0; while (k < 3 && f > MOTOR[k + 1]) k++; const x = k ? clamp(L(f / MOTOR[k]) / L(MOTOR[k + 1] / MOTOR[k])) : clamp((f - 30) / 24), g = this.pe, carga = .38 + .62 * g, solto = (1 - g) * clamp((f - 45) / 25) * clamp((165 - f) / 35);
    this.camadas.forEach((q, i) => { if (!q) return; const p = i === k ? Math.cos(x * Math.PI / 2) : i === k + 1 ? Math.sin(x * Math.PI / 2) : 0; set(q.g.gain, p * carga * (1 - solto * .5) * (i ? 1 : 1.5), .03); set(q.s.playbackRate, clamp(f / MOTOR[i], .55, 1.9) * lento, .025); }); set(this.freio?.g.gain, solto * .8, .05); set(this.freio?.s.playbackRate, clamp(f / FREIO, .6, 1.5) * lento, .025);
    set(this.abafa.frequency, 700 + 900 * this.giro + 9000 * g * g, .05); set(this.volMotor.gain, o.dead ? 0 : (.40 + .16 * clamp(this.giro)) * (t < this.troca ? .5 : 1), o.dead ? .35 : .03);
    // chão, ar e chuva
    const v = o.u / 100, chao = o.air || o.dead ? 0 : 1; laco('molhado', chao * (clamp(o.u / 45) * .16 + clamp(o.slip - .2) * .28), .8 + v * .35); laco('derrapa', chao * clamp((o.slip - .3) * 1.4) * clamp(o.u / 12) * .24, .92 + o.slip * .14); laco('vento', v * v * .42 + (o.air ? .1 : 0), .8 + v * .3, .12); laco('chuva', .34 + v * .08, 1, .3); laco('nitro', o.boost && !o.dead ? .5 : 0, .94 + v * .1, o.boost ? .1 : .16);
    if (o.boost && !this.jato) this.um('nitro0', { v: .8, eco: .2, vao: .4 }); if (!o.boost && this.jato && !o.dead) this.tiro('estouro', { v: .45, eco: .3, vao: .4 }); this.jato = o.boost; if (t > this.raspa) laco('raspao', 0, 1, .05);
    if (o.near > .45 && !o.dead && t > this.rosna) { if (this.rosna) this.tiro('rosnado', { v: .25 + .55 * o.near, d: (1 - o.near) * 60, ref: 60, eco: .3, max: 1 }); this.rosna = t + 4.5 + Math.random() * 5; } // respira na nuca de quem se deixa alcançar
  }

  /** Abaixa motor e trilha por um instante para o golpe caber. */
  private cede(q: number, dura: number, em = 0) { const c = this.c!, t = c.currentTime + em; if (t + dura < this.baixo) return; this.baixo = t + dura; for (const a of this.abaixa) { a.gain.cancelScheduledValues(t); a.gain.setTargetAtTime(1 - q, t, .03); a.gain.setTargetAtTime(1, t + dura, .4); } }
  /** Sorteia uma variação do grupo, nunca a mesma duas vezes seguidas. */
  private tiro(g: Grupo, o: Tiro = {}) { if (!this.c) return; let i = Math.floor(Math.random() * GRUPOS[g]); if (i === this.ultimo.get(g)) i = (i + 1 + Math.floor(Math.random() * (GRUPOS[g] - 1))) % GRUPOS[g]; if (this.um(g + (i + 1), o, g)) this.ultimo.set(g, i); }
  private um(nome: string, o: Tiro, grupo = nome) {
    const c = this.c, som = this.sons.get(nome); if (!c || !som) return false; const t = c.currentTime, d = Math.max(0, o.d ?? 0), ref = o.ref ?? 45, vol = (o.v ?? 1) * ref / (ref + d) * (.88 + Math.random() * .24); if (vol < .012 || t - (this.quando.get(grupo) ?? -9) < (o.vao ?? .03)) return false; this.quando.set(grupo, t);
    const l = (this.vozes.get(grupo) ?? []).filter(v => v.fim > t); while (l.length >= (o.max ?? 3)) { const v = l.shift()!; v.g.gain.setTargetAtTime(0, t, .03); v.s.stop(t + .2); }
    const s = c.createBufferSource(), g = c.createGain(), lento = o.ui ? 1 : this.lento, r = (o.r ?? 1) * (.94 + Math.random() * .12), em = t + (o.espera ?? 0) + Math.min(.25, d / 500); s.buffer = som.b; s.playbackRate.value = r * lento; g.gain.value = vol; let fim: AudioNode = s;
    if (d > 6) { const f = c.createBiquadFilter(); f.type = 'lowpass'; f.Q.value = .4; f.frequency.value = Math.max(420, 17000 * Math.exp(-d / 55)); fim = fim.connect(f); } if (o.pan) { const p = c.createStereoPanner(); p.pan.value = (Math.random() * 2 - 1) * o.pan; fim = fim.connect(p); }
    fim.connect(g).connect(o.ui ? this.ui : this.fx); let e: GainNode | undefined; if (o.eco) { e = c.createGain(); e.gain.value = o.eco * (1 + Math.min(1, d / 80)); g.connect(e).connect(this.eco); } s.onended = () => { g.disconnect(); e?.disconnect(); }; s.start(em, som.ini); l.push({ s, g, r, fim: em + (som.b.duration - som.ini) / (r * lento) }); this.vozes.set(grupo, l); return true;
  }

  /** Pata do colosso no asfalto: o galope é grave, seco e discreto; ataque é pancada, pedra e entulho. */
  stomp(dist: number, power: number) { if (!this.c) return; if (power < .15) { this.tiro('passo', { v: clamp(power * 7.5, .15, .8), d: dist, ref: 38, max: 5, vao: .05 }); return; } const v = clamp(.55 + power, .6, 1.1); this.tiro('golpe', { v, r: 1.08 - power * .3, d: dist, ref: 60, eco: .3, max: 3, vao: .08 }); if (dist < 90) this.cede(.45 * 60 / (60 + dist), .35, Math.min(.25, dist / 500)); }
  crash(force: number) { if (!this.c) return; const q = clamp(force / 40); if (force < 12) { this.tiro('leve', { v: .35 + q, eco: .12, max: 3, vao: .09 }); return; } this.tiro('batida', { v: .55 + .5 * q, r: 1.08 - .14 * q, eco: .22, max: 2, vao: .12 }); if (force > 22) this.tiro('vidro', { v: .35 + .3 * q, eco: .15, max: 1, vao: .3, espera: .03 }); if (force > 18) this.cede(.4 * q + .1, .25); }
  /** Lataria na mureta: um laço que abre enquanto os avisos chegam e fecha sozinho. */
  scrape(f: number) { const c = this.c, k = this.lacos.get('raspao'); if (!c || !k) return; const t = c.currentTime; if (t > this.raspa) k.s.playbackRate.setTargetAtTime((.88 + Math.random() * .26) * this.lento, t, .01); this.raspa = t + .2; k.g.gain.setTargetAtTime(clamp(.14 + f * .03, 0, .5), t, .025); }
  near() { this.tiro('passa', { v: .8, eco: .12, max: 2, vao: .12 }); }
  thunder(delay: number) { this.tiro('trovao', { v: .75 / (1 + delay * .35), espera: delay, eco: .1, max: 2, vao: 1 }); }
  /** Bloco de concreto batendo no asfalto. */
  thud(dist: number, r: number) { if (!this.c) return; const v = clamp(.38 + r * .24, .4, 1); this.tiro('bloco', { v, r: clamp(1.32 - r * .22, .68, 1.2), d: dist, ref: 32, eco: .16, max: 5, vao: .05, pan: .35 }); if (r > 1.3) this.tiro('pedras', { v: v * .5, d: dist, ref: 28, max: 2, vao: .4, espera: .12, pan: .5 }); }
  /** Estrutura metálica rangendo e cedendo. */
  groan() { this.tiro('range', { v: .75, eco: .3, max: 2, vao: .5 }); }
  collapse(dist = 0) { if (!this.c) return; this.tiro('desaba', { v: .95, d: dist, ref: 80, eco: .22, max: 2, vao: .35 }); this.cede(.35 * 80 / (80 + dist), .9); }
  roar(dist = 0) { if (!this.c || this.c.currentTime - (this.quando.get('rugido') ?? -9) < 2) return; this.tiro('rugido', { v: 1.25, d: dist, ref: 110, eco: .3, max: 1 }); this.cede(.62 * 110 / (110 + dist), 2.4, Math.min(.25, dist / 500)); }
  whoosh(dist = 0, big = true) { if (big) this.tiro('vulto', { v: .95, d: dist, ref: 50, eco: .18, max: 2, vao: .15 }); else this.tiro('passa', { v: .7, d: dist, ref: 40, eco: .1, max: 2, vao: .1 }); }
  /** Mão arrancando um pedaço de prédio. */
  rip(dist = 0) { this.tiro('rasga', { v: .95, d: dist, ref: 60, eco: .25, max: 2, vao: .2 }); }
  /** O monstro atravessa uma fachada. */
  burst(dist = 0) { if (!this.c) return; this.tiro('rombo', { v: 1.1, d: dist, ref: 70, eco: .28, max: 2, vao: .25 }); this.cede(.5 * 70 / (70 + dist), .6, Math.min(.25, dist / 500)); }
}
