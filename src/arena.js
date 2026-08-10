// ============================================================
//  ARENA  -  タイル(陣地) / コア / 壁 / スコア計算
// ============================================================
import * as T from '../vendor/three.module.min.js';
import {
  GRID, TILE, PITCH, OCT_CUT, TEAM, CORE, CORE_CELLS, CORE_WORTH,
  PAINT, clamp, lerp,
} from './const.js';

const N = GRID * GRID;
const HALF = (GRID - 1) * 0.5;

export class Arena {
  constructor(scene, fx) {
    this.scene = scene;
    this.fx = fx;

    this.exists = new Uint8Array(N);
    this.owner = new Int8Array(N);
    this.pop = new Float32Array(N);
    this.flash = new Float32Array(N);
    this.walkTeam = new Int8Array(N);
    this.walkProg = new Float32Array(N);
    this.cx = new Float32Array(N);
    this.cz = new Float32Array(N);

    for (let j = 0; j < GRID; j++) {
      for (let i = 0; i < GRID; i++) {
        const k = j * GRID + i;
        const di = i - HALF, dj = j - HALF;
        this.exists[k] = (Math.abs(di) + Math.abs(dj) <= OCT_CUT) ? 1 : 0;
        this.cx[k] = di * PITCH;
        this.cz[k] = dj * PITCH;
      }
    }
    this.liveCount = this.exists.reduce((a, b) => a + b, 0);

    // 移動可能範囲(タイルの並びにぴったり合う八角形)
    this.SQ = HALF * PITCH + TILE * 0.5;                        // |x|,|z| の上限
    this.DIAGSUM = OCT_CUT * PITCH + TILE;                      // |x|+|z| の上限
    this.DIAG = this.DIAGSUM / Math.SQRT2;                       // 法線方向の距離
    this.outerR = Math.hypot(this.SQ, this.DIAGSUM - this.SQ) * 1.13;

    this._buildTiles();
    this._buildCores();
    this._buildWorld();

    this._tmpColor = new T.Color();
    this._colB = new T.Color();
    this._colC = new T.Color();
    this._colWhite = new T.Color(0xffffff);
    this._dummy = new T.Object3D();
    this.feverOn = false;
    this.onCapture = null;   // (team, x, z, wasEnemy) => void
    this.onCoreCapture = null;
  }

  // ---------------- 生成 ----------------
  _buildTiles() {
    const g = new T.BoxGeometry(TILE, 0.62, TILE);
    g.translate(0, -0.31, 0);
    const m = new T.MeshLambertMaterial({ color: 0xffffff });
    this.tiles = new T.InstancedMesh(g, m, N);
    this.tiles.instanceMatrix.setUsage(T.DynamicDrawUsage);
    this.tiles.frustumCulled = false;
    const c = new T.Color();
    for (let k = 0; k < N; k++) this.tiles.setColorAt(k, c);
    this.scene.add(this.tiles);

    // タイル上面の発光板(占領直後に光る)
    const g2 = new T.BoxGeometry(TILE * 0.9, 0.04, TILE * 0.9);
    const m2 = new T.MeshBasicMaterial({ transparent: true, opacity: 0.9, depthWrite: false, blending: T.AdditiveBlending });
    this.glow = new T.InstancedMesh(g2, m2, N);
    this.glow.instanceMatrix.setUsage(T.DynamicDrawUsage);
    this.glow.frustumCulled = false;
    for (let k = 0; k < N; k++) this.glow.setColorAt(k, c);
    this.scene.add(this.glow);
  }

  _buildCores() {
    this.cores = [];
    // 占領ゲージ用の円弧を 0..12 の13段階ぶん作り置きしておく
    this.arcGeos = [];
    for (let n = 0; n <= 12; n++) {
      const g = new T.RingGeometry(CORE.radius * 0.99, CORE.radius * 1.22, 44, 1, 0, Math.max(0.02, (Math.PI * 2 * n) / 12));
      g.rotateX(-Math.PI / 2);
      this.arcGeos.push(g);
    }
    for (const [i, j] of CORE_CELLS) {
      const k = j * GRID + i;
      const x = this.cx[k], z = this.cz[k];
      const group = new T.Group();
      group.position.set(x, 0, z);

      const pad = new T.Mesh(
        new T.CylinderGeometry(CORE.radius, CORE.radius * 1.06, 0.34, 28),
        new T.MeshLambertMaterial({ color: 0x3d4a72 }),
      );
      pad.position.y = 0.19;
      group.add(pad);

      const ringMat = new T.MeshBasicMaterial({ color: 0xa8bce6, transparent: true, opacity: 0.95, side: T.DoubleSide, depthWrite: false, blending: T.AdditiveBlending });
      const ringGeo = new T.RingGeometry(CORE.radius * 0.72, CORE.radius * 0.94, 40);
      ringGeo.rotateX(-Math.PI / 2);
      const ring = new T.Mesh(ringGeo, ringMat);
      ring.position.y = 0.38;
      group.add(ring);

      // 占領ゲージ(円弧)
      const arcMat = new T.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.95, side: T.DoubleSide, depthWrite: false, blending: T.AdditiveBlending });
      const arcGeo = new T.RingGeometry(CORE.radius * 0.98, CORE.radius * 1.2, 48, 1, 0, Math.PI * 2);
      arcGeo.rotateX(-Math.PI / 2);
      const arc = new T.Mesh(arcGeo, arcMat);
      arc.position.y = 0.4;
      arc.visible = false;
      group.add(arc);

      const gemMat = new T.MeshLambertMaterial({ color: 0x9fb0d8, emissive: 0x223055 });
      const gem = new T.Mesh(new T.OctahedronGeometry(0.62, 0), gemMat);
      gem.position.y = 1.7;
      group.add(gem);

      const beamMat = new T.MeshBasicMaterial({ color: 0x8899bb, transparent: true, opacity: 0.12, depthWrite: false, blending: T.AdditiveBlending });
      const beam = new T.Mesh(new T.CylinderGeometry(CORE.radius * 0.55, CORE.radius * 0.8, 5.2, 20, 1, true), beamMat);
      beam.position.y = 2.6;
      group.add(beam);

      this.scene.add(group);
      this.cores.push({
        k, x, z, group, pad, ring, ringMat, arc, arcMat, arcGeo, gem, gemMat, beam, beamMat,
        owner: 0, prog: 0, progTeam: 0, pulseT: 0, spin: Math.random() * 6.28, capFlash: 0,
      });
    }
  }

  _buildWorld() {
    // タイルの並びと同じ八角形 ( |x|<=a, |z|<=a, |x|+|z|<=d )
    const a = this.SQ, d = this.DIAGSUM, b = d - a;
    const poly = [[a, b], [b, a], [-b, a], [-a, b], [-a, -b], [-b, -a], [b, -a], [a, -b]];
    const oct = (k) => {
      const sh = new T.Shape();
      poly.forEach(([px, py], i) => {
        const x = px * k, y = py * k;
        if (i === 0) sh.moveTo(x, y); else sh.lineTo(x, y);
      });
      sh.closePath();
      return sh;
    };

    // 八角形の土台
    const base = new T.Mesh(
      new T.ExtrudeGeometry(oct(1.055), { depth: 1.6, bevelEnabled: false }),
      new T.MeshLambertMaterial({ color: 0x161d33 }),
    );
    base.rotation.x = Math.PI / 2;
    base.position.y = -0.66;
    this.scene.add(base);

    // 外周の壁
    const wallShape = oct(1.135);
    wallShape.holes.push(oct(1.055));
    const wall = new T.Mesh(
      new T.ExtrudeGeometry(wallShape, { depth: 1.35, bevelEnabled: false }),
      new T.MeshLambertMaterial({ color: 0x2e3a5e }),
    );
    wall.rotation.x = Math.PI / 2;
    wall.position.y = 0.78;
    this.scene.add(wall);

    // 壁の上の光るふち
    const capShape = oct(1.142);
    capShape.holes.push(oct(1.048));
    const cap = new T.Mesh(
      new T.ExtrudeGeometry(capShape, { depth: 0.14, bevelEnabled: false }),
      new T.MeshBasicMaterial({ color: 0x6f8ce6, transparent: true, opacity: 0.7, blending: T.AdditiveBlending, depthWrite: false }),
    );
    cap.rotation.x = Math.PI / 2;
    cap.position.y = 0.86;
    this.scene.add(cap);
    this.wallCap = cap;

    // 下の空間を締める暗い床
    const floor = new T.Mesh(
      new T.CircleGeometry(60, 44),
      new T.MeshBasicMaterial({ color: 0x080c18 }),
    );
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = -4.2;
    this.scene.add(floor);
  }

  // ---------------- リセット ----------------
  reset() {
    this.owner.fill(0);
    this.pop.fill(0);
    this.flash.fill(0);
    this.walkTeam.fill(0);
    this.walkProg.fill(0);
    for (const c of this.cores) { c.owner = 0; c.prog = 0; c.progTeam = 0; c.pulseT = 0; c.capFlash = 0; }
    this.feverOn = false;
    this._syncAll();
  }

  _syncAll() {
    for (let k = 0; k < N; k++) this._writeTile(k);
    this.tiles.instanceMatrix.needsUpdate = true;
    this.glow.instanceMatrix.needsUpdate = true;
    if (this.tiles.instanceColor) this.tiles.instanceColor.needsUpdate = true;
    if (this.glow.instanceColor) this.glow.instanceColor.needsUpdate = true;
  }

  // ---------------- 座標 ----------------
  cellIndexAt(x, z) {
    const i = Math.round(x / PITCH + HALF);
    const j = Math.round(z / PITCH + HALF);
    if (i < 0 || i >= GRID || j < 0 || j >= GRID) return -1;
    const k = j * GRID + i;
    return this.exists[k] ? k : -1;
  }

  // 八角形の内側に押し戻す。跳ね返った法線を返す
  contain(pos, radius) {
    let hit = null;
    const sq = this.SQ - radius;
    if (pos.x > sq) { pos.x = sq; hit = { x: -1, z: 0 }; }
    else if (pos.x < -sq) { pos.x = -sq; hit = { x: 1, z: 0 }; }
    if (pos.z > sq) { pos.z = sq; hit = { x: 0, z: -1 }; }
    else if (pos.z < -sq) { pos.z = -sq; hit = { x: 0, z: 1 }; }

    const dg = this.DIAG - radius;
    const s = Math.SQRT1_2;
    const checks = [[1, 1], [1, -1], [-1, 1], [-1, -1]];
    for (const [sx, sz] of checks) {
      const d = (pos.x * sx + pos.z * sz) * s;
      if (d > dg) {
        const over = d - dg;
        pos.x -= sx * s * over;
        pos.z -= sz * s * over;
        hit = { x: -sx * s, z: -sz * s };
      }
    }
    return hit;
  }

  // ---------------- 塗り ----------------
  // 敵のマスは「一度ニュートラルに戻してから」でないと自分の色にできない。
  // ただし FEVER 中と KO 爆発は一撃で塗り替えられる(逆転の芽)。
  _capture(k, team, silent, force) {
    const was = this.owner[k];
    if (was === team) return 0;
    const twoStep = was !== 0 && !force && !this.feverOn;
    this.owner[k] = twoStep ? 0 : team;
    this.pop[k] = 1;
    this.flash[k] = 1;
    this.walkProg[k] = 0;
    this.walkTeam[k] = 0;
    if (!silent && this.onCapture) this.onCapture(twoStep ? 0 : team, this.cx[k], this.cz[k], was !== 0);
    return was === 0 ? 1 : 2;   // 1=中立を塗った / 2=敵マスを削った(または奪った)
  }

  // 範囲塗り(攻撃・ダッシュ・コアパルスで使用)
  paintCircle(x, z, radius, team, opt = {}) {
    const rr = radius * (this.feverOn && opt.fever !== false ? PAINT.feverRadiusMul : 1);
    const r2 = rr * rr;
    let neutral = 0, enemy = 0;
    const i0 = Math.max(0, Math.floor((x - rr) / PITCH + HALF));
    const i1 = Math.min(GRID - 1, Math.ceil((x + rr) / PITCH + HALF));
    const j0 = Math.max(0, Math.floor((z - rr) / PITCH + HALF));
    const j1 = Math.min(GRID - 1, Math.ceil((z + rr) / PITCH + HALF));
    for (let j = j0; j <= j1; j++) {
      for (let i = i0; i <= i1; i++) {
        const k = j * GRID + i;
        if (!this.exists[k]) continue;
        const dx = this.cx[k] - x, dz = this.cz[k] - z;
        if (dx * dx + dz * dz > r2) continue;
        const r = this._capture(k, team, opt.silent, opt.force);
        if (r === 1) neutral++; else if (r === 2) enemy++;
      }
    }
    return { neutral, enemy, total: neutral + enemy, radius: rr };
  }

  // 歩いて塗る(その場に居続けると塗れる)
  walkPaint(x, z, team, dt) {
    const k = this.cellIndexAt(x, z);
    if (k < 0) return 0;
    if (this.owner[k] === team) { this.walkProg[k] = 0; return 0; }
    if (this.walkTeam[k] !== team) { this.walkTeam[k] = team; this.walkProg[k] = 0; }
    const need = (this.owner[k] === 0 ? PAINT.walkNeutral : PAINT.walkEnemy) * (this.feverOn ? PAINT.feverMul : 1);
    this.walkProg[k] += dt;
    if (this.walkProg[k] >= need) {
      const r = this._capture(k, team);
      return r === 2 ? 2 : 1;
    }
    return 0;
  }

  // ---------------- 更新 ----------------
  update(dt, chars) {
    // コア
    for (const c of this.cores) {
      c.spin += dt * (c.owner ? 1.9 : 0.7);
      c.gem.rotation.y = c.spin;
      c.gem.rotation.x = Math.sin(c.spin * 0.7) * 0.35;
      c.gem.position.y = 1.7 + Math.sin(c.spin * 1.3) * 0.16;

      let on1 = false, on2 = false;
      for (const ch of chars) {
        if (ch.down) continue;
        const dx = ch.pos.x - c.x, dz = ch.pos.z - c.z;
        if (dx * dx + dz * dz <= CORE.radius * CORE.radius) {
          if (ch.team === 1) on1 = true; else on2 = true;
        }
      }
      if (on1 !== on2) {
        const t = on1 ? 1 : 2;
        if (c.owner === t) {
          c.prog = 1; c.progTeam = t;
        } else if (c.progTeam === t) {
          c.prog += dt / CORE.captureTime;
          if (c.prog >= 1) {
            c.prog = 1;
            const prev = c.owner;
            c.owner = t;
            c.capFlash = 1;
            this.paintCircle(c.x, c.z, CORE.pulseRadius, t, { fever: false });
            if (this.onCoreCapture) this.onCoreCapture(t, c, prev);
          }
        } else {
          // 相手の進捗を削ってから自分の進捗に
          c.prog -= dt / (CORE.captureTime * 0.7);
          if (c.prog <= 0) { c.prog = 0; c.progTeam = t; if (c.owner === (t === 1 ? 2 : 1)) c.owner = 0; }
        }
      } else if (!on1 && !on2) {
        if (c.owner === 0) c.prog = Math.max(0, c.prog - dt * CORE.decay);
      }

      // 所有中は周期的に周囲を塗る
      if (c.owner) {
        c.pulseT += dt;
        if (c.pulseT >= CORE.pulseInterval) {
          c.pulseT = 0;
          const res = this.paintCircle(c.x, c.z, CORE.pulseRadius, c.owner, { silent: true, fever: false });
          this.fx.ring({ x: c.x, z: c.z }, { color: TEAM[c.owner].hex, r0: 0.6, r1: CORE.pulseRadius * 1.15, dur: 0.55, y: 0.45, op: 0.55 });
          if (res.total > 0 && this.onCapture) this.onCapture(c.owner, c.x, c.z, false, true);
        }
      }

      // 見た目
      const oc = TEAM[c.owner].hex;
      c.ringMat.color.lerp(this._tmpColor.set(oc), 1 - Math.exp(-6 * dt));
      c.beamMat.color.copy(c.ringMat.color);
      c.gemMat.color.copy(c.ringMat.color);
      c.gemMat.emissive.copy(c.ringMat.color).multiplyScalar(0.45);
      c.pad.material.color.lerp(this._tmpColor.set(c.owner ? TEAM[c.owner].glow : 0x3d4a72), 1 - Math.exp(-6 * dt));
      c.capFlash = Math.max(0, c.capFlash - dt * 2.2);
      const pulseK = c.owner ? 1 - (c.pulseT / CORE.pulseInterval) : 0;
      c.beamMat.opacity = 0.07 + (c.owner ? 0.1 : 0) + c.capFlash * 0.35 + pulseK * 0.05;
      c.ring.scale.setScalar(1 + c.capFlash * 0.35 + Math.sin(c.spin * 2) * 0.02);

      // 占領ゲージ表示
      const showArc = c.prog > 0.02 && c.prog < 0.999;
      c.arc.visible = showArc || c.capFlash > 0;
      if (c.arc.visible) {
        c.arcMat.color.set(TEAM[c.progTeam || c.owner].hex);
        c.arcMat.opacity = showArc ? 0.9 : c.capFlash;
        c.arc.scale.setScalar(1 + c.capFlash * 0.4);
        c.arc.rotation.y = -Math.PI / 2;
        const step = Math.max(1, Math.round(clamp(c.prog, 0, 1) * 12));
        if (c.arc.userData.frac !== step) {
          c.arc.userData.frac = step;
          c.arc.geometry = this.arcGeos[step];
        }
      }
    }

    // タイルのアニメーション
    let dirty = false;
    for (let k = 0; k < N; k++) {
      if (!this.exists[k]) continue;
      if (this.pop[k] > 0 || this.flash[k] > 0 || this.walkProg[k] > 0) dirty = true;
      this.pop[k] = Math.max(0, this.pop[k] - dt * 2.6);
      this.flash[k] = Math.max(0, this.flash[k] - dt * 3.4);
      this._writeTile(k);
    }
    this.tiles.instanceMatrix.needsUpdate = true;
    this.glow.instanceMatrix.needsUpdate = true;
    if (this.tiles.instanceColor) this.tiles.instanceColor.needsUpdate = true;
    if (this.glow.instanceColor) this.glow.instanceColor.needsUpdate = true;

    const t = performance.now() * 0.001;
    this.wallCap.material.opacity = 0.55 + Math.sin(t * 2) * 0.12 + (this.feverOn ? 0.25 : 0);
  }

  _writeTile(k) {
    const d = this._dummy;
    if (!this.exists[k]) {
      d.position.set(0, -999, 0); d.scale.setScalar(0); d.updateMatrix();
      this.tiles.setMatrixAt(k, d.matrix); this.glow.setMatrixAt(k, d.matrix);
      return;
    }
    const pop = this.pop[k];
    const e = pop * pop;
    const y = e * 0.62;
    d.position.set(this.cx[k], y, this.cz[k]);
    d.scale.set(1 + e * 0.06, 1 + e * 0.5, 1 + e * 0.06);
    d.rotation.set(0, 0, 0);
    d.updateMatrix();
    this.tiles.setMatrixAt(k, d.matrix);

    const own = this.owner[k];
    const c = this._tmpColor.set(TEAM[own].hex);
    if (own !== 0) c.multiplyScalar(0.86);
    // 歩き塗り進捗をうっすら見せる
    if (this.walkProg[k] > 0.02 && this.walkTeam[k]) {
      const need = (own === 0 ? PAINT.walkNeutral : PAINT.walkEnemy) * (this.feverOn ? PAINT.feverMul : 1);
      const p = clamp(this.walkProg[k] / need, 0, 1);
      c.lerp(this._colB.set(TEAM[this.walkTeam[k]].hex), p * 0.55);
    }
    if (this.flash[k] > 0) c.lerp(this._colWhite, this.flash[k] * 0.8);
    this.tiles.setColorAt(k, c);

    // 発光板
    const gAlpha = Math.max(this.flash[k], own ? 0.14 : 0.0);
    d.position.set(this.cx[k], y + 0.315, this.cz[k]);
    d.scale.set(1, gAlpha > 0.001 ? 1 : 0, 1);
    d.updateMatrix();
    this.glow.setMatrixAt(k, d.matrix);
    const gc = this._tmpColor.set(own ? TEAM[own].hex : 0x000000).multiplyScalar(gAlpha * 0.9);
    this.glow.setColorAt(k, gc);
  }

  // ---------------- スコア ----------------
  score() {
    let t1 = 0, t2 = 0, neu = 0;
    for (let k = 0; k < N; k++) {
      if (!this.exists[k]) continue;
      const o = this.owner[k];
      if (o === 1) t1++; else if (o === 2) t2++; else neu++;
    }
    let c1 = 0, c2 = 0;
    for (const c of this.cores) { if (c.owner === 1) c1++; else if (c.owner === 2) c2++; }
    return {
      t1, t2, neu, total: this.liveCount,
      c1, c2,
      s1: t1 + c1 * CORE_WORTH,
      s2: t2 + c2 * CORE_WORTH,
    };
  }

  setFever(on) { this.feverOn = on; }
}
