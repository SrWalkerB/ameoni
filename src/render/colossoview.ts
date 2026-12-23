import * as THREE from 'three';
import { clamp, damp, lerp, smooth } from '../sim/math';
import { COL, type Limb } from '../sim/colosso';
import type { World } from '../sim/world';
import { refletor } from './alvos';
import { Batch, cone } from './city';
import type { Maps } from './model';
import { Dobra, Massa, OniAnim, Rumo, Spring, curve } from './onianim';
import { gesto } from './onibraco';
import { oniMat } from './onimat';

export interface OniInfo { braco: number; ante: number; coxa: number; canela: number; sola: number; falange: [number, number, number]; palma: number; punho: number; polegar: [number, number]; polegarO: number[]; dedos: number[][]; ombro: number[]; quadril: number[]; pescoco: number[]; queixo: number[] }
const K = COL.k, V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z), UP = V(0, 1, 0), X = V(), Y = V(), Z = V(), M4 = THREE.Matrix4;
const rx = (a: number) => new M4().makeRotationX(a), ry = (a: number) => new M4().makeRotationY(a), rz = (a: number) => new M4().makeRotationZ(a), mv = (x: number, y: number, z: number) => new M4().makeTranslation(x, y, z), FLIP = new M4().makeScale(-1, 1, 1);

/** Gorila-oni: posa as peças por cinemática inversa a partir dos apoios calculados na simulação. */
export class ColossoView {
  readonly group = new THREE.Group(); readonly eye = V(); readonly look = V(0, 0, -1); readonly chest = V(); /** Quanto o corpo andou neste quadro; o borrão de movimento desconta. */ readonly delta = V(); private was = V(); readonly pipes = Array.from({ length: 4 }, () => V()); heat = 0; private b: Record<string, Batch> = {};
  private fire = { value: [new THREE.Vector4(), new THREE.Vector4()] }; private palco = { value: [new THREE.Vector4(), new THREE.Vector4()] }; private uHeat = { value: 0 }; private anim = new OniAnim(); private aim = [new Spring(0), new Spring(0)]; private hold = [0, 1].map(() => ({ on: false, u: V(0, -1, 0), v: V(0, -1, 0), d: V(0, -1, 0), w: V(0, 0, 1), p: V(0, 0, 1), sh: V(), c: [0, 0, 0, 0, 0] }));
  /** Tudo que se move tem massa: a bacia, o giro do corpo e cada membro, que gira em arco a partir do ombro ou do quadril. */
  private corpo = new Massa(3, 26, 1100, 60); private giro = new Massa(1, 16, 70); private yawU = 0; private arco = [0, 1, 2, 3].map(i => new Rumo(i < 2 ? 34 : 38, i < 2 ? 100 : 120)); private alcance = [0, 1, 2, 3].map(() => new Massa(1, 34, 1300)); private polos = [0, 1, 2, 3].map(i => new Dobra(i < 2 ? 18 : 24, 90)); private maos = [0, 1].map(() => new Rumo(22, 150)); private palmas = [0, 1].map(() => new Rumo(18, 130)); private solas = [0, 1].map(() => new Rumo(30, 260)); private bicos = [0, 1].map(() => new Rumo(30, 260));
  private solta() { this.was.set(0, 0, 0); for (const S of this.hold) S.on = false; for (const m of [this.corpo, this.giro, ...this.arco, ...this.alcance, ...this.polos, ...this.maos, ...this.palmas, ...this.solas, ...this.bicos]) m.zera(); }
  constructor(parts: Record<string, THREE.BufferGeometry>, private info: OniInfo, readonly maps: Record<string, Maps>) {
    const u = { uFire: this.fire, uPalco: this.palco, uHeat: this.uHeat }, set: Record<string, THREE.Material> = {}; for (const k in maps) set[k] = oniMat(maps[k], u);
    for (const n in parts) { this.b[n] = new Batch(parts[n], set[parts[n].userData.tex], n.startsWith('falange') ? 8 : n === 'junta' ? 4 : 2, { longe: .16, reflexo: n.startsWith('falange') || n.startsWith('polegar') ? .3 : .55, troca: 95 }); this.group.add(this.b[n].group); }
  }
  /** Referencial de um osso: cresce em +Y na direção `d`, com a frente do membro voltada para `front`. */
  private bone(o: THREE.Vector3, d: THREE.Vector3, front: THREE.Vector3, mirror: boolean) {
    Y.copy(d).normalize(); X.crossVectors(front, Y).normalize(); Z.crossVectors(X, Y); const m = new M4().makeBasis(X, Y, Z).setPosition(o); m.scale(V(K, K, K)); if (mirror) m.multiply(FLIP); return m;
  }
  /** Dois ossos entre `a` e `t`; devolve o joelho ou cotovelo e a ponta alcançada. */
  private ik(a: THREE.Vector3, t: THREE.Vector3, pole: THREE.Vector3, l1: number, l2: number, dobra = 0) {
    const D = t.clone().sub(a); let l = D.length(); const mx = l1 + l2 - .02, sv = mx * .10; D.divideScalar(l); if (l > mx - sv) l = mx - sv * Math.exp(-(l - mx + sv) / sv); // perto do fim do curso a junta estica devagar, sem estalar
    l = Math.max(l, dobra ? Math.sqrt(l1 * l1 + l2 * l2 - 2 * l1 * l2 * Math.cos(dobra)) : Math.abs(l1 - l2) + .5); const c = clamp((l1 * l1 + l * l - l2 * l2) / (2 * l1 * l), -1, 1), p = pole.clone().addScaledVector(D, -pole.dot(D)).normalize();
    return { j: a.clone().addScaledVector(D, l1 * c).addScaledVector(p, l1 * Math.sqrt(1 - c * c)), e: a.clone().addScaledVector(D, l), p };
  }

  /** Esquece a pose anterior, para recomeçar uma ação do zero. */
  reset() { this.anim = new OniAnim(); this.solta(); }
  update(w: World, target: THREE.Vector3, dt: number) {
    const c = w.col, I = this.info, B = this.b; this.group.visible = c.visible; for (const k in B) B[k].begin(); if (!c.visible) { this.solta(); for (const k in B) B[k].end(); return; }
    this.yawU += Math.atan2(Math.sin(c.yaw - this.yawU), Math.cos(c.yaw - this.yawU)); const f = w.track.world(c.s, c.n), H = f.h + this.giro.to([this.yawU], dt)[0], fr = V(Math.sin(H), 0, -Math.cos(H)), rt = V(Math.cos(H), 0, Math.sin(H)), at = (F: number, R: number, y: number) => V(f.x, y, f.z).addScaledVector(fr, F).addScaledVector(rt, R);
    this.heat = damp(this.heat, c.mood === 'investida' || c.mood === 'persegue' ? 1 : c.mouth, 3, dt); this.uHeat.value = this.heat;
    const A = this.anim.update(c, dt), st = this.anim.stand.x, pel = at(lerp(-7.6, -6.4, st) + A.f, A.r, c.y + lerp(COL.hip, COL.stand, st) + A.y); pel.fromArray(this.corpo.to([pel.x, pel.y, pel.z], dt));
    if (this.was.lengthSq() && this.was.distanceToSquared(pel) < 400) this.delta.subVectors(pel, this.was); else this.delta.set(0, 0, 0); this.was.copy(pel);
    const Mp = mv(pel.x, pel.y, pel.z).multiply(ry(-H + A.py)).multiply(rz(A.pr)).scale(V(K, K, K)).multiply(rx(A.pp)), Mt = Mp.clone().multiply(mv(0, 3, 0)).multiply(rx(A.sp)).multiply(ry(A.sy)).multiply(rz(A.sr)); B.pelve.add(Mp, .1, .25); B.tronco.add(Mt, .2, .12);
    const E = (a: number[]) => V(a[0], a[2], -a[1]);
    // cabeça: segue o alvo dentro do que o pescoço alcança, com atraso e um leve passar do ponto
    const low = 1 - clamp(st), neck = V(I.pescoco[0], I.pescoco[2] - 1.0 * low, -I.pescoco[1] - 2.2 * low).applyMatrix4(Mt), to = target.clone().sub(neck).normalize(), tw = -(A.sy + A.py) * .8, far = Math.atan2(to.dot(rt), to.dot(fr)), yaw = this.aim[0].to(Math.abs(far) > 2.6 ? 0 : clamp(far, tw - 1.5, tw + 1.5), 2.1, .66, dt) - A.hy, pit = this.aim[1].to(clamp(Math.asin(clamp(to.y, -1, 1)), -.85, .5), 2.3, .7, dt) + A.hp + .03 * c.mouth * Math.sin(c.time * 41);
    this.look.copy(fr).multiplyScalar(Math.cos(yaw)).addScaledVector(rt, Math.sin(yaw)).multiplyScalar(Math.cos(pit)); this.look.y = Math.sin(pit); Z.copy(this.look).negate(); X.crossVectors(UP, Z).normalize(); Y.crossVectors(Z, X); const Mc = new M4().makeBasis(X, Y, Z).setPosition(neck).scale(V(K, K, K)).multiply(rz((A.pr + A.sr) * .45 + A.hr));
    B.cabeca?.add(Mc, .3, .06); B.mandibula?.add(Mc.clone().multiply(mv(I.queixo[0], I.queixo[2], -I.queixo[1])).multiply(rx(.40 - c.mouth * .46 - .03 * c.mouth * Math.sin(c.time * 37))), .4, .15);
    this.eye.set(0, -.5, -5.2).applyMatrix4(Mc); this.chest.set(0, 10.8, -6.6).applyMatrix4(Mt); this.pipes.forEach((p, i) => p.set((i % 2 ? 1 : -1) * (4.75 + 1.45 * (i >> 1)), 18.6 - (i >> 1) * 3.2, 5.8 + (i >> 1) * 1.5).applyMatrix4(Mt));
    this.fire.value[0].set(this.chest.x, this.chest.y, this.chest.z, .5 + .7 * this.heat); this.fire.value[1].set(this.eye.x, this.eye.y, this.eye.z, .3 + 1.1 * c.mouth);
    { const T = c.mood === 'poleiro' ? w.terrace(c.s - 14, c.s + 14) : null; this.palco.value.forEach((q, i) => { q.w = damp(q.w, T && c.y > 14 ? 190 : 0, 7, dt); if (T) { const p = refletor(w, T, i); q.x = p.x; q.y = p.y; q.z = p.z; } }); }
    for (const L of c.limbs) L.hand ? this.arm(w, c, L, Mt, A.py + A.sy, H, fr, rt, E, dt) : this.leg(w, c, L, Mp, fr, rt, E, dt);
    for (const k in B) B[k].end();
  }

  /** Ponta desenhada de um membro que sai de `o`: a direção gira em arco e o comprimento varia, ambos com massa. `piso` é o mais baixo que ela chega. */
  private ponta(i: number, o: THREE.Vector3, a: THREE.Vector3, piso: number, dt: number) { const d = a.clone().sub(o), L = this.alcance[i], l = (L.to([Math.max(d.length(), i < 2 ? 9 : 8)], dt), L.minimo(i < 2 ? 9 : 8)), r = this.arco[i].to(d.x, d.y, d.z, dt); return V(o.x + r[0] * l, Math.max(piso, o.y + r[1] * l), o.z + r[2] * l); }
  private planos = new Float32Array(24);
  /** Só as peças à vista, e mais leves ao longe. */
  recorta(cam: THREE.Camera) { cone(cam, this.planos); const p = cam.position; for (const k in this.b) this.b[k].recorta(this.planos, p.x, p.y, p.z); }
  private arm(w: World, c: World['col'], L: Limb, Mt: THREE.Matrix4, tw: number, H: number, fr: THREE.Vector3, rt: THREE.Vector3, E: (a: number[]) => THREE.Vector3, dt: number) {
    const I = this.info, B = this.b, sd = L.side, mir = sd > 0, S = this.hold[mir ? 1 : 0], g = w.track.world(L.s, L.n), hand = V(g.x, L.y, g.z), sh = E(I.ombro), l1 = I.braco * K, l2 = (I.ante + I.punho) * K, solto = L.planted || L.wall ? 0 : smooth(.6, 6, L.y - c.y); sh.x *= sd; sh.applyMatrix4(Mt);
    // referencial do gesto: acompanha o giro do tronco
    const hy = H - tw, gf = V(Math.sin(hy), 0, -Math.cos(hy)), gr = V(Math.cos(hy), 0, Math.sin(hy)).multiplyScalar(sd), D = (a: number[]) => V().addScaledVector(gf, a[0]).addScaledVector(gr, a[1]).addScaledVector(UP, a[2]).normalize(), G = gesto(c, L), kg = G?.k ?? 0;
    // escápula: avança com o braço e sobe quando o peso cai sobre ele
    const rel = hand.clone().sub(sh).dot(fr), so = V().addScaledVector(fr, lerp(clamp(rel * .10, -1.5, 1.7), G ? clamp(G.g.u[0] * 2, -1.2, 1.5) : 0, kg)).addScaledVector(UP, lerp(L.planted ? .75 : clamp((hand.y - sh.y + 12) * .06, 0, 1.3), G ? clamp(G.g.u[2] * 1.8 + .3, -.5, 1.5) : 0, kg)); S.sh.lerp(so, 1 - Math.exp(-15 * dt)); sh.add(S.sh);
    // apoio: punho no chão, mão na parede ou a caminho do próximo passo
    const wallN = V(-Math.sign(L.n) * Math.cos(g.h), 0, -Math.sign(L.n) * Math.sin(g.h)), hl = 6.7 * K, lean = L.wall ? 0 : clamp(-rel / 23, -.5, .62) * (1 - solto), wrist = hand.clone();
    if (L.wall) wrist.addScaledVector(wallN, 2.1).addScaledVector(UP, -4.4); else wrist.addScaledVector(UP, hl * Math.cos(lean) * (1 - solto)).addScaledVector(fr, hl * Math.sin(lean) * (1 - solto)).addScaledVector(sh.clone().sub(hand).normalize(), 5.4 * K * solto);
    const hi = smooth(-6, 9, hand.y - sh.y), pole = L.wall ? rt.clone().multiplyScalar(sd * .95).addScaledVector(fr, -.2).addScaledVector(UP, -.9) : rt.clone().multiplyScalar(sd * (.8 + .25 * solto)).addScaledVector(fr, lerp(-.95, .10, hi)).addScaledVector(UP, lerp(-.05 + .15 * solto, -.55, hi)), r = this.ik(sh, wrist, pole, l1, l2, .92);
    const u = r.j.clone().sub(sh).normalize(), v = r.e.clone().sub(r.j).normalize(), h = L.wall ? V(0, 1, 0).addScaledVector(wallN, -.30).normalize() : solto > .5 ? v.clone().addScaledVector(UP, -.25).normalize() : hand.clone().sub(r.e).addScaledVector(fr, .6).normalize(), pal = L.wall ? wallN.clone().negate() : fr.clone().negate().addScaledVector(UP, .25); let curl = L.curl;
    if (G && kg > 0) { u.lerp(D(G.g.u), kg).normalize(); v.lerp(D(G.g.v), kg).normalize(); h.lerp(D(G.g.h), kg).normalize(); pal.lerp(D(G.g.w), kg); curl = lerp(curl, G.g.c, kg); }
    // pulso, cotovelo e mão têm massa: perseguem a pose pedida com aceleração limitada, e a dobra é refeita a partir deles
    const q = mir ? 1 : 0, cot0 = sh.clone().addScaledVector(u.normalize(), l1), pul0 = cot0.clone().addScaledVector(v.normalize(), l2), eixo = pul0.clone().sub(sh).normalize(), fora = u.clone().addScaledVector(eixo, -u.dot(eixo)), aberto = fora.length(); fora.addScaledVector(S.p, Math.max(.02, .35 - aberto));
    const pulso = this.ponta(q, sh, pul0, (L.planted ? L.y : 0) + 5, dt), ex = pulso.clone().sub(sh).normalize(); S.p.fromArray(this.polos[q].to([ex.x, ex.y, ex.z], [fora.x, fora.y, fora.z], dt));
    const R2 = this.ik(sh, pulso, S.p, l1, l2, .92), cot = R2.j, pul = R2.e, V1 = pul.clone().sub(cot).normalize(), F = R2.p.clone().negate(); S.u.copy(cot).sub(sh).normalize(); S.v.copy(V1); { const d = h.normalize(), dv = d.dot(V1), lim = Math.cos(1.1); if (dv < lim) { const n = d.clone().addScaledVector(V1, -dv).addScaledVector(S.w, -.08).normalize(); d.copy(V1).multiplyScalar(lim).addScaledVector(n, Math.sin(1.1)).normalize(); } const m = this.maos[q].to(d.x, d.y, d.z, dt); S.d.set(m[0], m[1], m[2]).normalize(); const e = pal.normalize(), n = this.palmas[q].to(e.x, e.y, e.z, dt); S.w.set(n[0], n[1], n[2]).normalize(); }
    // ombreira: gira com o braço a partir do repouso, sem torcer junto com o cotovelo
    const giro = new THREE.Quaternion().setFromUnitVectors(V(0, -1, 0), S.u), fu = gf.clone().applyQuaternion(giro).addScaledVector(F, .35);
    B.braco.add(this.bone(sh, S.u, fu, mir), .5 + sd * .1, .15); B.junta.add(this.bone(cot, V1, F, mir), .3 + sd * .2, .3); B.antebraco.add(this.bone(cot, V1, F, mir), .6 + sd * .1, .55); B.punho.add(this.bone(cot.clone().addScaledVector(V1, I.ante * K), V1, F, mir), .7 + sd * .1, .6);
    const dir = S.d.clone(); // o punho tem curso limitado, já aplicado acima
    const Mm = this.bone(pul, dir, S.w, mir); B.palma.add(Mm, .8 + sd * .1, .62); B.junta.add(Mm.clone().scale(V(.60, .60, .60)), .9 + sd * .05, .6);
    // dedos: 0 aberto, 1 punho fechado; cada um com seu tempo
    const [a1, a2] = I.falange; for (let i = 0; i < 4; i++) { const q = S.c[i] = damp(S.c[i], curl, (curl > S.c[i] ? 22 : 13) - i * 2.2, dt), [x, y, z, ab] = I.dedos[i], M1 = Mm.clone().multiply(mv(x, y, z)).multiply(rz(-ab * (1.25 - q))).multiply(rx(-.10 - q * 1.35)); B.falange1.add(M1, i * .1, .62); B.falange2.add(M1.multiply(mv(0, a1, 0)).multiply(rx(-.20 - q * 1.35)), i * .1 + .05, .66); B.falange3.add(M1.multiply(mv(0, a2, 0)).multiply(rx(-.18 - q * .95)), i * .1 + .08, .7); }
    { const q = S.c[4] = damp(S.c[4], curl, curl > S.c[4] ? 14 : 9, dt), [x, y, z] = I.polegarO, M1 = Mm.clone().multiply(mv(x, y, z)).multiply(rx(-.10 - q * .75)).multiply(rz(-.72 + q * .62)); B.polegar1.add(M1, .45, .62); B.polegar2.add(M1.multiply(mv(0, I.polegar[0], 0)).multiply(rz(.10 + q * .85)), .5, .7); }
    // o que ele segura vai na mão de verdade
    const m = pul.clone().addScaledVector(dir, 8.2 * K).addScaledVector(S.w, 1.8).sub(V(g.x, 0, g.z)); L.vis = { s: L.s + m.x * Math.sin(g.h) - m.z * Math.cos(g.h), n: L.n + m.x * Math.cos(g.h) + m.z * Math.sin(g.h), y: m.y };
  }
  private leg(w: World, c: World['col'], L: Limb, Mp: THREE.Matrix4, fr: THREE.Vector3, rt: THREE.Vector3, E: (a: number[]) => THREE.Vector3, dt: number) {
    const I = this.info, B = this.b, sd = L.side, mir = sd > 0, g = w.track.world(L.s, L.n), hip = E(I.quadril); hip.x *= sd; hip.applyMatrix4(Mp); const wallN = V(-Math.sign(L.n) * Math.cos(g.h), 0, -Math.sign(L.n) * Math.sin(g.h)), P = V(g.x, L.y, g.z), H = g.h + this.giro.x[0], ff = V(Math.sin(H), 0, -Math.cos(H)), so = I.sola * K, toe = 4.2;
    // o calcanhar sobe no fim do empurrão, a ponta arrasta ao sair e o pé se arma antes de bater
    const rel = hip.clone().sub(P).dot(fr), q = L.T > 0 ? clamp(L.t / L.T) : c.air ? c.air.t / c.air.T : 0, tilt = L.wall ? 0 : L.planted ? .8 * smooth(4.5, 11, rel) : L.T > 0 ? curve(q, 0, .75, .2, 1.15, .55, .5, .86, -.34, 1, -.08) : curve(q, 0, 1.1, .4, .75, .85, -.2, 1, 0);
    const ank = L.wall ? P.addScaledVector(wallN, so) : L.planted ? P.addScaledVector(ff, toe * (1 - Math.cos(tilt))).addScaledVector(UP, so * Math.cos(tilt) + toe * Math.sin(tilt)) : P.addScaledVector(UP, so);
    const pole = fr.clone().addScaledVector(rt, sd * .75).addScaledVector(UP, .35), r0 = this.ik(hip, ank, pole, I.coxa * K, I.canela * K), tz = this.ponta(mir ? 3 : 2, hip, r0.e, (L.planted ? L.y : 0) + so, dt), ex = tz.clone().sub(hip).normalize(), r = this.ik(hip, tz, V(...this.polos[mir ? 3 : 2].to([ex.x, ex.y, ex.z], [pole.x, pole.y, pole.z], dt)), I.coxa * K, I.canela * K); B.coxa.add(this.bone(hip, r.j.clone().sub(hip), r.p, mir), .3 + sd * .1, .3); B.canela.add(this.bone(r.j, r.e.clone().sub(r.j), r.p, mir), .4 + sd * .1, .65);
    const d = L.wall ? wallN.clone().negate() : V(0, -Math.cos(tilt), 0).addScaledVector(ff, -Math.sin(tilt)), fw = L.wall ? UP : ff.clone().multiplyScalar(Math.cos(tilt)).addScaledVector(UP, -Math.sin(tilt)); const k = mir ? 1 : 0; B.pe.add(this.bone(r.e, V(...this.solas[k].to(d.x, d.y, d.z, dt)), V(...this.bicos[k].to(fw.x, fw.y, fw.z, dt)), mir), .9 + sd * .05, 1);
  }
}
