import type { World } from './sim/world';
import { clamp } from './sim/math';

const $ = <T extends HTMLElement>(q: string) => document.querySelector<T>(q)!;
const nf = new Intl.NumberFormat('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const bars = (el: HTMLElement, n: number, shape?: (i: number) => number) => { for (let i = 0; i < n; i++) { const b = document.createElement('i'); if (shape) b.style.height = shape(i) * 100 + '%'; el.append(b); } return [...el.children] as HTMLElement[]; };

export class Hud {
  private root = $('#hud'); private dist = $('#dist b'); private vel = $('#vel b'); private gap = $('#ameaca b'); private threat = $('#ameaca'); private seta = $('#seta'); private life = $('#vida'); private rota = $('#rota');
  private rpm = bars($('#rpm'), 26, i => .35 + .65 * (i / 25) ** .7); private nitro = bars($('#nitro'), 20); private vida = bars($('#vida'), 20); private cv = $<HTMLCanvasElement>('#ameaca canvas'); private wave: number[] = Array(80).fill(0); private shock = 0; private last = '';
  show(v: boolean) { this.root.hidden = !v; }
  cine(v: boolean) { this.root.classList.toggle('cine', v); }
  quake(p: number) { this.shock = Math.max(this.shock, p); }
  /** Levou dano: a barra do carro salta e os traços perdidos piscam. */
  bateu() { const l = this.life; l.classList.remove('bateu'); void l.offsetWidth; l.classList.add('bateu'); }
  private fill(L: HTMLElement[], v: number) { const n = Math.round(clamp(v) * L.length); L.forEach((b, i) => b.classList.toggle('on', i < n)); }
  /** `lado`: ângulo do colosso em relação à câmera, positivo à direita. */
  update(w: World, dt: number, lado = 0) {
    const c = w.car, g = w.col.gap(c), foge = Number.isFinite(w.meta), t = nf.format((foge ? Math.max(0, w.meta - c.s) : c.s) / 1000); if (t !== this.last) this.dist.textContent = this.last = t;
    this.rota.hidden = !foge; if (foge) { this.rota.style.setProperty('--v', clamp(c.s / w.meta).toFixed(4)); this.rota.style.setProperty('--c', clamp(w.col.s / w.meta).toFixed(4)); (this.rota.lastElementChild as HTMLElement).hidden = !w.col.visible; }
    this.vel.textContent = String(Math.round(c.kmh)); const d = Math.round(Math.abs(g)), on = w.col.visible && d < 999; this.gap.textContent = on ? String(d) : '—'; this.threat.querySelector('span')!.hidden = !on; this.threat.classList.toggle('perto', on && d < 60); this.seta.style.visibility = on ? '' : 'hidden'; this.seta.style.transform = `rotate(${lado.toFixed(3)}rad)`;
    this.fill(this.rpm, (c.u % 17) / 17 * .55 + c.u / 107 * .5); this.fill(this.nitro, c.nitro); this.fill(this.vida, c.integrity > 0 ? Math.max(.05, c.integrity) : 0); this.life.classList.toggle('mal', c.integrity <= .25);
    this.shock *= Math.exp(-3.2 * dt); this.wave.push((Math.random() - .5) * (this.shock * 1.7 + (on ? clamp(1 - Math.abs(g) / 160) : 0) * .22 + .02)); this.wave.shift();
    const x = this.cv.getContext('2d')!; x.clearRect(0, 0, 320, 64); x.strokeStyle = on && d < 60 ? '#ff3a3f' : '#eef0f4'; x.lineWidth = 2; x.beginPath(); this.wave.forEach((v, i) => x.lineTo(i * 4.05, 32 + clamp(v, -1, 1) * 30)); x.stroke();
  }
}
