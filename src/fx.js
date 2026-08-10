// ============================================================
//  FX  -  パーティクル / 衝撃波リング / 斬撃 / 画面シェイク / ヒットストップ
//  すべてプール化して毎フレームの生成を避ける(iPad対策)
// ============================================================
import * as T from '../vendor/three.module.min.js';
import { rnd, clamp } from './const.js';

const MAX_P = 300;
const MAX_RING = 22;
const MAX_ARC = 8;

export class FX {
  constructor(scene) {
    this.scene = scene;
    this.trauma = 0;
    this.hitstop = 0;
    this.zoomPunch = 0;

    // --- パーティクル(小さな箱) ---
    const g = new T.BoxGeometry(1, 1, 1);
    const m = new T.MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: 1 });
    this.pMesh = new T.InstancedMesh(g, m, MAX_P);
    this.pMesh.frustumCulled = false;
    this.pMesh.instanceMatrix.setUsage(T.DynamicDrawUsage);
    scene.add(this.pMesh);
    const col = new T.Color();
    for (let i = 0; i < MAX_P; i++) this.pMesh.setColorAt(i, col);
    this.parts = [];
    for (let i = 0; i < MAX_P; i++) {
      this.parts.push({ live: false, p: new T.Vector3(), v: new T.Vector3(), life: 0, max: 1, size: 0.2, c: new T.Color(), grav: -26, drag: 1.6, rot: new T.Euler(), spin: new T.Vector3(), flat: false });
    }
    this._pi = 0;
    this._dummy = new T.Object3D();

    // --- 衝撃波リング ---
    this.rings = [];
    const rg = new T.RingGeometry(0.72, 1.0, 40);
    rg.rotateX(-Math.PI / 2);
    for (let i = 0; i < MAX_RING; i++) {
      const mat = new T.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0, side: T.DoubleSide, depthWrite: false, blending: T.AdditiveBlending });
      const mesh = new T.Mesh(rg, mat);
      mesh.visible = false;
      mesh.frustumCulled = false;
      scene.add(mesh);
      this.rings.push({ mesh, mat, live: false, t: 0, dur: 0.4, r0: 0.5, r1: 3, thick: 1 });
    }
    this._ri = 0;

    // --- 斬撃アーク ---
    this.arcs = [];
    const ag = new T.RingGeometry(0.55, 1.0, 28, 1, 0, Math.PI * 0.92);
    ag.rotateX(-Math.PI / 2);
    for (let i = 0; i < MAX_ARC; i++) {
      const mat = new T.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0, side: T.DoubleSide, depthWrite: false, blending: T.AdditiveBlending });
      const mesh = new T.Mesh(ag, mat);
      mesh.visible = false; mesh.frustumCulled = false;
      scene.add(mesh);
      this.arcs.push({ mesh, mat, live: false, t: 0, dur: 0.24, a0: 0, r: 3, spread: 1 });
    }
    this._ai = 0;
  }

  // ---------- 生成 ----------
  burst(pos, n, opt = {}) {
    const {
      color = 0xffffff, speed = 8, up = 6, size = 0.22, life = 0.55,
      spread = 1, grav = -26, flat = false, dir = null, cone = 0,
    } = opt;
    const c = new T.Color(color);
    for (let k = 0; k < n; k++) {
      const p = this.parts[this._pi];
      this._pi = (this._pi + 1) % MAX_P;
      p.live = true;
      p.p.set(pos.x + rnd(-spread, spread) * 0.3, pos.y + rnd(-0.2, 0.4), pos.z + rnd(-spread, spread) * 0.3);
      if (dir) {
        const a = Math.atan2(dir.z, dir.x) + rnd(-cone, cone);
        const s = speed * rnd(0.45, 1.2);
        p.v.set(Math.cos(a) * s, rnd(0.2, 1) * up, Math.sin(a) * s);
      } else {
        const a = rnd(0, Math.PI * 2);
        const s = speed * rnd(0.25, 1);
        p.v.set(Math.cos(a) * s, rnd(0.35, 1) * up, Math.sin(a) * s);
      }
      p.life = life * rnd(0.7, 1.25);
      p.max = p.life;
      p.size = size * rnd(0.6, 1.4);
      p.grav = grav;
      p.flat = flat;
      p.c.copy(c).offsetHSL(rnd(-0.03, 0.03), 0, rnd(-0.08, 0.14));
      p.rot.set(rnd(0, 6.28), rnd(0, 6.28), rnd(0, 6.28));
      p.spin.set(rnd(-14, 14), rnd(-14, 14), rnd(-14, 14));
    }
  }

  ring(pos, opt = {}) {
    const { color = 0xffffff, r0 = 0.4, r1 = 4, dur = 0.38, y = 0.25, thick = 1, op = 0.9 } = opt;
    const r = this.rings[this._ri];
    this._ri = (this._ri + 1) % MAX_RING;
    r.live = true; r.t = 0; r.dur = dur; r.r0 = r0; r.r1 = r1; r.op = op;
    r.mat.color.set(color);
    r.mesh.visible = true;
    r.mesh.position.set(pos.x, y, pos.z);
    r.mesh.scale.set(r0, 1, r0);
    r.thick = thick;
    r.mesh.rotation.set(0, 0, 0);
  }

  arc(pos, angle, radius, color, dur = 0.22) {
    const a = this.arcs[this._ai];
    this._ai = (this._ai + 1) % MAX_ARC;
    a.live = true; a.t = 0; a.dur = dur; a.r = radius;
    a.mat.color.set(color);
    a.mesh.visible = true;
    a.mesh.position.set(pos.x, 0.85, pos.z);
    a.mesh.rotation.set(0, -angle - Math.PI * 0.46, 0);
    a.mesh.scale.set(radius, 1, radius);
  }

  shake(v) { this.trauma = clamp(this.trauma + v, 0, 1.3); }
  stop(v) { this.hitstop = Math.max(this.hitstop, v); }
  punch(v) { this.zoomPunch = Math.max(this.zoomPunch, v); }

  // ---------- 更新 ----------
  update(dt) {
    const d = this._dummy;
    for (let i = 0; i < MAX_P; i++) {
      const p = this.parts[i];
      if (!p.live) { d.position.set(0, -999, 0); d.scale.setScalar(0); d.updateMatrix(); this.pMesh.setMatrixAt(i, d.matrix); continue; }
      p.life -= dt;
      if (p.life <= 0) { p.live = false; d.scale.setScalar(0); d.position.set(0, -999, 0); d.updateMatrix(); this.pMesh.setMatrixAt(i, d.matrix); continue; }
      p.v.y += p.grav * dt;
      p.v.multiplyScalar(Math.exp(-1.9 * dt));
      p.p.addScaledVector(p.v, dt);
      if (p.p.y < 0.08) { p.p.y = 0.08; p.v.y = Math.abs(p.v.y) * 0.36; p.v.x *= 0.7; p.v.z *= 0.7; }
      p.rot.x += p.spin.x * dt; p.rot.y += p.spin.y * dt; p.rot.z += p.spin.z * dt;
      const t = p.life / p.max;
      const s = p.size * (p.flat ? (0.25 + t * 1.5) : (0.35 + t * 0.9));
      d.position.copy(p.p);
      d.rotation.copy(p.rot);
      d.scale.set(s, p.flat ? s * 0.25 : s, s);
      d.updateMatrix();
      this.pMesh.setMatrixAt(i, d.matrix);
      this.pMesh.setColorAt(i, p.c);
    }
    this.pMesh.instanceMatrix.needsUpdate = true;
    if (this.pMesh.instanceColor) this.pMesh.instanceColor.needsUpdate = true;

    for (const r of this.rings) {
      if (!r.live) continue;
      r.t += dt;
      const k = r.t / r.dur;
      if (k >= 1) { r.live = false; r.mesh.visible = false; r.mat.opacity = 0; continue; }
      const e = 1 - Math.pow(1 - k, 2.4);
      const rr = r.r0 + (r.r1 - r.r0) * e;
      r.mesh.scale.set(rr, 1, rr);
      r.mat.opacity = (r.op ?? 0.9) * (1 - k) * (1 - k);
    }

    for (const a of this.arcs) {
      if (!a.live) continue;
      a.t += dt;
      const k = a.t / a.dur;
      if (k >= 1) { a.live = false; a.mesh.visible = false; a.mat.opacity = 0; continue; }
      const s = a.r * (0.55 + 0.55 * k);
      a.mesh.scale.set(s, 1, s);
      a.mesh.rotation.y += dt * 6.5;
      a.mat.opacity = 0.95 * (1 - k);
    }

    this.trauma = Math.max(0, this.trauma - dt * 1.9);
    this.zoomPunch = Math.max(0, this.zoomPunch - dt * 3.2);
  }

  clear() {
    for (const p of this.parts) p.live = false;
    for (const r of this.rings) { r.live = false; r.mesh.visible = false; }
    for (const a of this.arcs) { a.live = false; a.mesh.visible = false; }
    this.trauma = 0; this.hitstop = 0; this.zoomPunch = 0;
  }
}
