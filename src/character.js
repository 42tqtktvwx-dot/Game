// ============================================================
//  CHARACTER  -  デフォルメ3Dキャラ(プリミティブ合成) + 手続きアニメーション
//  走る / 待機 / 攻撃 / ダメージ / ノックバック / ダッシュ / ガード / 勝利 / 敗北
// ============================================================
import * as T from '../vendor/three.module.min.js';
import { CH, EN, TEAM, clamp, lerp, damp } from './const.js';

const UP = new T.Vector3(0, 1, 0);

export class Character {
  constructor(scene, team, opts = {}) {
    this.scene = scene;
    this.team = team;
    this.isHuman = !!opts.human;
    this.showMarker = !!opts.human;
    this.isHumanControlled = !!opts.human;
    this.name = opts.name || (team === 1 ? 'AXEL' : 'RUBI');

    this.pos = new T.Vector3(0, 0, 0);
    this.vel = new T.Vector3();
    this.kb = new T.Vector3();
    this.facing = team === 1 ? Math.PI * 0.25 : Math.PI * 1.25;
    this.aimFacing = this.facing;

    this.hp = CH.maxHp;
    this.energy = 0;
    this.od = 0;               // オーバードライブ残り時間
    this.shield = CH.shieldMax;
    this.shieldUp = false;
    this.shieldTimer = 0;      // ガードを張ってからの経過(パリィ判定用)
    this.shieldLock = 0;       // シールド切れ後の再使用待ち
    this.shieldIdle = 0;

    this.state = 'normal';     // normal | attack | hitstun | dash | down | win | lose
    this.stateT = 0;
    this.attackPhase = 0;      // 0 windup / 1 active / 2 recover
    this.atkCd = 0;
    this.dashCd = 0;
    this.invuln = 0;
    this.noDamageT = 0;
    this.downTimer = 0;
    this.flash = 0;
    this.down = false;
    this.frozen = false;

    this.intent = { mx: 0, my: 0, atk: false, dash: false, guard: false };
    this.onStrike = null;      // (char) => void   攻撃判定発生
    this.onDashPaint = null;   // (char) => void   ダッシュ中の塗り
    this.onKO = null;

    this._phase = 0;
    this._bob = 0;
    this._squash = 1;
    this._lean = 0;
    this._dashTrailT = 0;

    this._build(opts);
  }

  // ---------------- 見た目の生成 ----------------
  _build(opts) {
    const col = TEAM[this.team].hex;
    this._teamCol = new T.Color(col);
    const dark = new T.Color(col).multiplyScalar(0.55).getHex();
    const light = new T.Color(col).lerp(new T.Color(0xffffff), 0.55).getHex();

    this.root = new T.Group();
    this.body = new T.Group();          // 全身の傾き・スカッシュ用
    this.root.add(this.body);
    this.scene.add(this.root);

    const M = (c, e = 0x000000) => new T.MeshLambertMaterial({ color: c, emissive: e });
    this.mats = [];
    const mk = (geo, mat, x, y, z) => {
      const m = new T.Mesh(geo, mat);
      m.position.set(x, y, z);
      this.mats.push(mat);
      return m;
    };

    // 胴体
    this.matBody = M(col);
    this.torso = mk(new T.CapsuleGeometry(0.44, 0.34, 4, 14), this.matBody, 0, 0.86, 0);
    this.body.add(this.torso);

    // 胸のエンブレム
    this.matAccent = M(light, 0x000000);
    const em = mk(new T.OctahedronGeometry(0.2, 0), this.matAccent, 0, 0.94, 0.42);
    em.scale.set(1, 1.2, 0.5);
    this.body.add(em);
    this.emblem = em;

    // 頭
    this.head = new T.Group();
    this.head.position.set(0, 1.58, 0);
    this.body.add(this.head);
    this.matHead = M(0xf2f5ff);
    const headMesh = mk(new T.SphereGeometry(0.63, 20, 16), this.matHead, 0, 0, 0);
    headMesh.scale.set(1, 0.95, 0.98);
    this.head.add(headMesh);

    // バイザー(目)
    this.matVisor = M(0x121826, col);
    const visor = mk(new T.SphereGeometry(0.645, 20, 14, -1.05, 2.1, 0.75, 0.62), this.matVisor, 0, 0.04, 0);
    visor.rotation.y = Math.PI * 0.5;
    this.head.add(visor);
    this.visor = visor;

    // ハイライト(瞳)
    this.matEye = new T.MeshBasicMaterial({ color: 0xffffff });
    const eyeGeo = new T.SphereGeometry(0.085, 10, 8);
    this.eyeL = new T.Mesh(eyeGeo, this.matEye); this.eyeL.position.set(-0.19, 0.1, 0.6);
    this.eyeR = new T.Mesh(eyeGeo, this.matEye); this.eyeR.position.set(0.19, 0.1, 0.6);
    this.head.add(this.eyeL, this.eyeR);

    // 頭の飾り(チームで形を変える)
    this.matCrest = M(col, new T.Color(col).multiplyScalar(0.25).getHex());
    if (this.team === 1) {
      const fin = mk(new T.ConeGeometry(0.22, 0.72, 4), this.matCrest, 0, 0.62, -0.08);
      fin.rotation.x = -0.25;
      this.head.add(fin);
      const sideL = mk(new T.CapsuleGeometry(0.1, 0.3, 3, 8), this.matCrest, -0.6, 0.05, -0.1);
      const sideR = mk(new T.CapsuleGeometry(0.1, 0.3, 3, 8), this.matCrest, 0.6, 0.05, -0.1);
      sideL.rotation.z = 0.5; sideR.rotation.z = -0.5;
      this.head.add(sideL, sideR);
    } else {
      const hornL = mk(new T.ConeGeometry(0.16, 0.62, 5), this.matCrest, -0.36, 0.52, 0.02);
      const hornR = mk(new T.ConeGeometry(0.16, 0.62, 5), this.matCrest, 0.36, 0.52, 0.02);
      hornL.rotation.z = 0.5; hornR.rotation.z = -0.5;
      this.head.add(hornL, hornR);
      const tail = mk(new T.CapsuleGeometry(0.11, 0.5, 3, 8), this.matCrest, 0, 0.3, -0.55);
      tail.rotation.x = 1.1;
      this.head.add(tail);
    }

    // 腕
    this.matLimb = M(dark);
    const armGeo = new T.CapsuleGeometry(0.155, 0.36, 3, 10);
    this.armL = new T.Group(); this.armL.position.set(-0.56, 1.16, 0);
    this.armR = new T.Group(); this.armR.position.set(0.56, 1.16, 0);
    const aL = new T.Mesh(armGeo, this.matLimb); aL.position.y = -0.3;
    const aR = new T.Mesh(armGeo, this.matLimb); aR.position.y = -0.3;
    this.armL.add(aL); this.armR.add(aR);
    const handGeo = new T.SphereGeometry(0.19, 10, 8);
    this.matHand = M(light);
    const hL = new T.Mesh(handGeo, this.matHand); hL.position.y = -0.58;
    const hR = new T.Mesh(handGeo, this.matHand); hR.position.y = -0.58;
    this.armL.add(hL); this.armR.add(hR);
    this.handR = hR;
    this.body.add(this.armL, this.armR);

    // 脚
    const legGeo = new T.CapsuleGeometry(0.185, 0.28, 3, 10);
    this.legL = new T.Group(); this.legL.position.set(-0.25, 0.52, 0);
    this.legR = new T.Group(); this.legR.position.set(0.25, 0.52, 0);
    const lL = new T.Mesh(legGeo, this.matLimb); lL.position.y = -0.26;
    const lR = new T.Mesh(legGeo, this.matLimb); lR.position.y = -0.26;
    this.legL.add(lL); this.legR.add(lR);
    const footGeo = new T.BoxGeometry(0.3, 0.16, 0.42);
    const fL = new T.Mesh(footGeo, this.matHand); fL.position.set(0, -0.48, 0.07);
    const fR = new T.Mesh(footGeo, this.matHand); fR.position.set(0, -0.48, 0.07);
    this.legL.add(fL); this.legR.add(fR);
    this.body.add(this.legL, this.legR);

    // 手に持つ「プリズムブレード」(攻撃時のみ出現)
    this.matBlade = new T.MeshBasicMaterial({ color: light, transparent: true, opacity: 0, blending: T.AdditiveBlending, depthWrite: false });
    this.blade = new T.Mesh(new T.ConeGeometry(0.3, 1.5, 4), this.matBlade);
    this.blade.rotation.x = Math.PI * 0.5;
    this.blade.position.set(0, -0.62, 0.5);
    this.blade.visible = false;
    this.armR.add(this.blade);

    // 足元リング(チーム識別)
    const ringGeo = new T.RingGeometry(0.72, 0.95, 26);
    ringGeo.rotateX(-Math.PI / 2);
    this.matRing = new T.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.75, depthWrite: false, blending: T.AdditiveBlending });
    this.ring = new T.Mesh(ringGeo, this.matRing);
    this.ring.position.y = 0.06;
    this.root.add(this.ring);

    // 影(板)
    const shGeo = new T.CircleGeometry(0.72, 20);
    shGeo.rotateX(-Math.PI / 2);
    this.matShadow = new T.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.32, depthWrite: false });
    this.shadow = new T.Mesh(shGeo, this.matShadow);
    this.shadow.position.y = 0.045;
    this.root.add(this.shadow);

    // シールド球
    this.matShield = new T.MeshBasicMaterial({ color: light, transparent: true, opacity: 0, side: T.DoubleSide, depthWrite: false, blending: T.AdditiveBlending, wireframe: false });
    this.shieldMesh = new T.Mesh(new T.SphereGeometry(1.28, 18, 12), this.matShield);
    this.shieldMesh.position.y = 1.0;
    this.shieldMesh.visible = false;
    this.root.add(this.shieldMesh);

    // オーラ(オーバードライブ)
    this.matAura = new T.MeshBasicMaterial({ color: light, transparent: true, opacity: 0, side: T.BackSide, depthWrite: false, blending: T.AdditiveBlending });
    this.aura = new T.Mesh(new T.SphereGeometry(1.15, 16, 12), this.matAura);
    this.aura.position.y = 1.0;
    this.aura.scale.set(1, 1.35, 1);
    this.aura.visible = false;
    this.root.add(this.aura);

    // プレイヤーマーカー
    {
      this.matMark = new T.MeshBasicMaterial({ color: light, transparent: true, opacity: 0.95, depthWrite: false });
      this.marker = new T.Mesh(new T.ConeGeometry(0.3, 0.5, 4), this.matMark);
      this.marker.rotation.x = Math.PI;
      this.marker.position.y = 3.0;
      this.root.add(this.marker);
    }
  }

  // ---------------- 状態 ----------------
  setState(s) { this.state = s; this.stateT = 0; }

  spawnAt(x, z) {
    this.pos.set(x, 0, z);
    this.vel.set(0, 0, 0);
    this.kb.set(0, 0, 0);
    this.facing = Math.atan2(-x, -z);
    this.setState('normal');
  }

  resetMatch(x, z) {
    this.hp = CH.maxHp;
    this.energy = 0;
    this.od = 0;
    this.shield = CH.shieldMax;
    this.shieldUp = false;
    this.shieldLock = 0;
    this.atkCd = 0; this.dashCd = 0;
    this.invuln = 0; this.noDamageT = 0;
    this.down = false; this.downTimer = 0;
    this.flash = 0;
    this.frozen = false;
    this.spawnAt(x, z);
  }

  get speedMul() { return this.od > 0 ? EN.odSpeedMul : 1; }
  get atkRadius() { return CH.attackRadius * (this.od > 0 ? EN.odRadiusMul : 1); }

  addEnergy(v) {
    if (this.od > 0) return;
    this.energy = clamp(this.energy + v, 0, EN.max);
  }

  canAct() { return !this.frozen && this.state === 'normal' && !this.down; }

  tryAttack() {
    if (!this.canAct() || this.atkCd > 0 || this.shieldUp) return false;
    this.setState('attack');
    this.attackPhase = 0;
    this.atkCd = CH.attackCooldown * (this.od > 0 ? EN.odCooldownMul : 1);
    return true;
  }

  tryDash() {
    if (!this.canAct() || this.dashCd > 0) return false;
    const d = Math.hypot(this.intent.mx, this.intent.my);
    if (d > 0.15) this.facing = Math.atan2(this.intent.mx, this.intent.my);
    this.setState('dash');
    this.dashCd = CH.dashCooldown * (this.od > 0 ? EN.odCooldownMul : 1);
    this.dashDir = new T.Vector3(Math.sin(this.facing), 0, Math.cos(this.facing));
    this.dashHits = new Set();
    return true;
  }

  // 被弾処理。'parry' | 'guard' | 'hit' | 'none' を返す
  takeHit(fromPos, dmg, power, attacker) {
    if (this.down || this.invuln > 0) return 'none';
    const dir = new T.Vector3(this.pos.x - fromPos.x, 0, this.pos.z - fromPos.z);
    if (dir.lengthSq() < 1e-4) dir.set(Math.random() - 0.5, 0, Math.random() - 0.5);
    dir.normalize();

    if (this.shieldUp && this.shield > 0) {
      const perfect = this.shieldTimer <= CH.parryWindow;
      this.flash = 1;
      this.invuln = 0.12;
      if (perfect) {
        this.addEnergy(EN.onParry);
        this.shield = Math.min(CH.shieldMax, this.shield + 0.5);
        return 'parry';
      }
      this.addEnergy(EN.onGuard);
      this.shield = Math.max(0, this.shield - 0.55);
      this.kb.addScaledVector(dir, power * 0.28);
      if (this.shield <= 0) { this.shieldUp = false; this.shieldLock = 1.5; }
      return 'guard';
    }

    this.hp -= dmg;
    this.noDamageT = 0;
    this.flash = 1;
    this.invuln = CH.invulnAfterHit;
    this.kb.addScaledVector(dir, power);
    this.vel.multiplyScalar(0.2);
    if (this.state === 'attack' || this.state === 'dash') this.setState('normal');
    if (this.hp <= 0) {
      this.hp = 0;
      this.down = true;
      this.downTimer = CH.downTime;
      this.setState('down');
      if (this.onKO) this.onKO(this, attacker);
      return 'ko';
    }
    this.setState('hitstun');
    return 'hit';
  }

  // ---------------- 更新 ----------------
  update(dt, arena, spawn) {
    this.stateT += dt;
    this.atkCd = Math.max(0, this.atkCd - dt);
    this.dashCd = Math.max(0, this.dashCd - dt);
    this.invuln = Math.max(0, this.invuln - dt);
    this.shieldLock = Math.max(0, this.shieldLock - dt);
    this.flash = Math.max(0, this.flash - dt * 4.2);
    if (this.od > 0) { this.od -= dt; if (this.od <= 0) { this.od = 0; this.energy = 0; } }

    // HP自然回復
    if (!this.down) {
      this.noDamageT += dt;
      if (this.noDamageT > CH.regenDelay && this.hp < CH.maxHp) {
        this.hp = Math.min(CH.maxHp, this.hp + CH.regenRate * dt);
      }
    }

    // ダウン → 復帰
    if (this.down) {
      this.downTimer -= dt;
      this.vel.multiplyScalar(Math.exp(-6 * dt));
      if (this.downTimer <= 0) {
        this.down = false;
        this.hp = CH.maxHp;
        this.invuln = 1.2;
        this.shield = CH.shieldMax;
        this.spawnAt(spawn.x, spawn.z);
        this.respawned = true;
      }
    }

    // シールド
    const wantGuard = this.intent.guard && this.canAct() && this.shieldLock <= 0 && this.shield > 0;
    if (wantGuard && !this.shieldUp) { this.shieldUp = true; this.shieldTimer = 0; }
    else if (!wantGuard) this.shieldUp = false;
    if (this.shieldUp) {
      this.shieldTimer += dt;
      this.shieldIdle = 0;
      this.shield -= dt;
      if (this.shield <= 0) { this.shield = 0; this.shieldUp = false; this.shieldLock = 1.4; }
    } else {
      this.shieldIdle += dt;
      if (this.shieldIdle > CH.shieldRegenDelay) {
        this.shield = Math.min(CH.shieldMax, this.shield + CH.shieldRegen * dt);
      }
    }

    // ステート処理
    if (this.state === 'attack') this._updateAttack(dt);
    else if (this.state === 'dash') this._updateDash(dt, arena);
    else if (this.state === 'hitstun') { if (this.stateT >= CH.hitstun) this.setState('normal'); }

    this._move(dt, arena);
    this._animate(dt);
  }

  _updateAttack(dt) {
    const t = this.stateT;
    if (this.attackPhase === 0 && t >= CH.attackWindup) {
      this.attackPhase = 1;
      if (this.onStrike) this.onStrike(this);
    } else if (this.attackPhase === 1 && t >= CH.attackWindup + CH.attackActive) {
      this.attackPhase = 2;
    }
    if (t >= CH.attackWindup + CH.attackActive + CH.attackRecover) this.setState('normal');
  }

  _updateDash(dt, arena) {
    const k = this.stateT / CH.dashTime;
    if (k >= 1) { this.setState('normal'); this.vel.multiplyScalar(0.45); return; }
    const sp = CH.dashSpeed * (1 - k * 0.45) * this.speedMul;
    this.vel.copy(this.dashDir).multiplyScalar(sp);
    this._dashTrailT += dt;
    if (this.onDashPaint) this.onDashPaint(this);
  }

  _move(dt, arena) {
    const st = this.state;
    if (st === 'normal' || st === 'attack') {
      let mul = 1;
      if (st === 'attack') mul = 0.28;
      if (this.shieldUp) mul *= CH.shieldMoveMul;
      const ix = this.intent.mx, iy = this.intent.my;
      const mag = Math.min(1, Math.hypot(ix, iy));
      const target = this._tmpV || (this._tmpV = new T.Vector3());
      if (mag > 0.05 && !this.down) {
        target.set(ix / (mag || 1) * mag, 0, iy / (mag || 1) * mag)
          .multiplyScalar(CH.moveSpeed * this.speedMul * mul);
      } else target.set(0, 0, 0);
      const l = mag > 0.05 ? CH.accel / CH.moveSpeed : CH.friction;
      this.vel.x = damp(this.vel.x, target.x, l, dt);
      this.vel.z = damp(this.vel.z, target.z, l, dt);
      // 向き
      if (mag > 0.12 && st === 'normal') {
        const want = Math.atan2(ix, iy);
        let d = want - this.facing;
        while (d > Math.PI) d -= Math.PI * 2;
        while (d < -Math.PI) d += Math.PI * 2;
        this.facing += d * (1 - Math.exp(-16 * dt));
      }
    } else if (st === 'hitstun' || st === 'down') {
      this.vel.multiplyScalar(Math.exp(-5 * dt));
    }

    // ノックバック減衰
    this.kb.multiplyScalar(Math.exp(-7.5 * dt));
    if (this.kb.lengthSq() < 0.02) this.kb.set(0, 0, 0);

    const vx = this.vel.x + this.kb.x;
    const vz = this.vel.z + this.kb.z;
    this.pos.x += vx * dt;
    this.pos.z += vz * dt;

    const hit = arena.contain(this.pos, CH.radius);
    if (hit) {
      const kbSpeed = Math.hypot(this.kb.x, this.kb.z);
      if (kbSpeed > 7) {
        // 壁バウンド → 追加スタン
        const dot = this.kb.x * hit.x + this.kb.z * hit.z;
        this.kb.x -= 2 * dot * hit.x; this.kb.z -= 2 * dot * hit.z;
        this.kb.multiplyScalar(0.45);
        if (!this.down) { this.setState('hitstun'); this.stateT = -CH.wallStun + CH.hitstun; }
        this.wallBounced = true;
      } else {
        this.kb.set(0, 0, 0);
        const dot = this.vel.x * hit.x + this.vel.z * hit.z;
        if (dot < 0) { this.vel.x -= dot * hit.x; this.vel.z -= dot * hit.z; }
      }
    }
  }

  // ---------------- アニメーション ----------------
  _animate(dt) {
    const speed = Math.hypot(this.vel.x, this.vel.z);
    const running = speed > 1.2 && (this.state === 'normal' || this.state === 'attack');
    const t = performance.now() * 0.001;

    this.root.position.copy(this.pos);
    this.root.rotation.y = this.facing;

    let bodyY = 0, bodyPitch = 0, bodyRoll = 0, squash = 1;
    let armLX = 0, armRX = 0, armLZ = 0.14, armRZ = -0.14;
    let legLX = 0, legRX = 0;
    let headPitch = 0, headYaw = 0;

    if (this.state === 'down') {
      // 敗北/ダウン: うつ伏せに倒れる
      const k = clamp(this.stateT * 4, 0, 1);
      bodyPitch = -Math.PI * 0.46 * k;
      bodyY = -0.28 * k;
      armLX = -1.2 * k; armRX = -1.2 * k;
      legLX = 0.3 * k; legRX = -0.3 * k;
      squash = 1 - 0.1 * k;
    } else if (this.state === 'win') {
      const j = Math.max(0, Math.sin(t * 6.2));
      bodyY = j * 0.55;
      armLX = -2.5 - j * 0.5; armRX = -2.5 - j * 0.5;
      armLZ = 0.5; armRZ = -0.5;
      legLX = -0.3 * j; legRX = -0.3 * j;
      headPitch = -0.25;
      squash = 1 + j * 0.12;
    } else if (this.state === 'lose') {
      bodyPitch = 0.34;
      bodyY = -0.16 + Math.sin(t * 1.6) * 0.03;
      armLX = 0.5; armRX = 0.5;
      headPitch = 0.55;
      squash = 0.94;
    } else if (this.state === 'hitstun') {
      const k = clamp(1 - this.stateT / CH.hitstun, 0, 1);
      bodyPitch = 0.62 * k;
      bodyRoll = Math.sin(this.stateT * 34) * 0.28 * k;
      armLX = -1.5 * k; armRX = -1.4 * k;
      armLZ = 0.7 * k; armRZ = -0.7 * k;
      headPitch = 0.5 * k;
      squash = 1 - 0.12 * k;
      bodyY = 0.1 * k;
    } else if (this.state === 'dash') {
      const k = this.stateT / CH.dashTime;
      bodyPitch = -0.62 * (1 - k * 0.4);
      armLX = 2.4; armRX = 2.4;
      armLZ = 0.28; armRZ = -0.28;
      legLX = -0.7; legRX = 0.5;
      squash = 1.12;
      bodyY = 0.12;
      headPitch = -0.2;
    } else if (this.state === 'attack') {
      const w = CH.attackWindup, a = CH.attackActive, r = CH.attackRecover;
      const tt = this.stateT;
      if (tt < w) {
        const k = tt / w;
        armRX = -1.2 - 1.5 * k;
        armRZ = -0.9 * k;
        bodyRoll = 0.25 * k;
        bodyPitch = -0.18 * k;
        headYaw = -0.2 * k;
        squash = 1 + 0.05 * k;
      } else if (tt < w + a) {
        const k = (tt - w) / a;
        armRX = -2.7 + 4.0 * k;
        armRZ = -0.9 + 1.6 * k;
        bodyRoll = 0.25 - 0.7 * k;
        bodyPitch = -0.18 + 0.5 * k;
        headYaw = -0.2 + 0.45 * k;
        squash = 1.06 - 0.14 * k;
      } else {
        const k = clamp((tt - w - a) / r, 0, 1);
        armRX = lerp(1.3, 0, k);
        armRZ = lerp(0.7, -0.14, k);
        bodyRoll = lerp(-0.45, 0, k);
        bodyPitch = lerp(0.32, 0, k);
        headYaw = lerp(0.25, 0, k);
        squash = lerp(0.92, 1, k);
      }
      armLX = -0.5;
    } else if (running) {
      const rate = clamp(speed / CH.moveSpeed, 0.2, 1.6);
      this._phase += dt * (9.5 + rate * 6.5);
      const s = Math.sin(this._phase), c = Math.cos(this._phase * 2);
      legLX = s * 0.95 * rate;
      legRX = -s * 0.95 * rate;
      armLX = -s * 0.8 * rate;
      armRX = s * 0.8 * rate;
      armLZ = 0.2; armRZ = -0.2;
      bodyY = Math.abs(Math.sin(this._phase)) * 0.09 * rate;
      bodyPitch = -0.13 - 0.12 * rate;
      bodyRoll = Math.sin(this._phase) * 0.06;
      squash = 1 - c * 0.045 * rate;
      headPitch = 0.06;
    } else {
      // 待機
      this._phase += dt * 3.4;
      const s = Math.sin(this._phase);
      bodyY = s * 0.045;
      squash = 1 - s * 0.03;
      armLX = s * 0.13; armRX = -s * 0.13;
      armLZ = 0.18 + s * 0.05; armRZ = -0.18 - s * 0.05;
      headPitch = -s * 0.05;
      headYaw = Math.sin(this._phase * 0.31) * 0.28;
    }

    if (this.shieldUp) {
      armLX = lerp(armLX, -1.35, 0.8); armRX = lerp(armRX, -1.35, 0.8);
      armLZ = lerp(armLZ, 0.95, 0.8); armRZ = lerp(armRZ, -0.95, 0.8);
      bodyPitch = lerp(bodyPitch, 0.16, 0.6);
      squash = lerp(squash, 0.93, 0.6);
    }

    this._bob = damp(this._bob, bodyY, 24, dt);
    this._squash = damp(this._squash, squash, 22, dt);
    this._lean = damp(this._lean, bodyPitch, 20, dt);

    this.body.position.y = this._bob;
    this.body.rotation.x = this._lean;
    this.body.rotation.z = damp(this.body.rotation.z, bodyRoll, 20, dt);
    this.body.scale.set(2 - this._squash, this._squash, 2 - this._squash);

    this.armL.rotation.x = damp(this.armL.rotation.x, armLX, 26, dt);
    this.armR.rotation.x = damp(this.armR.rotation.x, armRX, 30, dt);
    this.armL.rotation.z = damp(this.armL.rotation.z, armLZ, 26, dt);
    this.armR.rotation.z = damp(this.armR.rotation.z, armRZ, 30, dt);
    this.legL.rotation.x = damp(this.legL.rotation.x, legLX, 26, dt);
    this.legR.rotation.x = damp(this.legR.rotation.x, legRX, 26, dt);
    this.head.rotation.x = damp(this.head.rotation.x, headPitch, 18, dt);
    this.head.rotation.y = damp(this.head.rotation.y, headYaw, 14, dt);

    // ブレード
    const showBlade = this.state === 'attack';
    this.blade.visible = showBlade;
    if (showBlade) {
      const tt = this.stateT;
      const k = clamp((tt - CH.attackWindup) / (CH.attackActive + CH.attackRecover * 0.6), 0, 1);
      this.matBlade.opacity = this.attackPhase === 0 ? clamp(tt / CH.attackWindup, 0, 1) * 0.7 : 0.95 * (1 - k * 0.9);
      const sc = 0.7 + (this.od > 0 ? 0.45 : 0) + (this.attackPhase >= 1 ? 0.5 : 0);
      this.blade.scale.set(sc, this.atkRadius / CH.attackRadius * sc, sc);
    }

    // ダメージフラッシュ
    const f = this.flash;
    const emi = f * 0.9;
    this.matBody.emissive.setScalar(emi);
    this.matHead.emissive.setScalar(emi);
    this.matLimb.emissive.setScalar(emi);
    this.matHand.emissive.setScalar(emi);

    // 無敵中の点滅
    const blink = this.invuln > 0 && !this.down ? (Math.sin(t * 45) > 0 ? 0.35 : 1) : 1;
    this.matVisor.emissive.copy(this._teamCol)
      .multiplyScalar(this.down ? 0.15 : (0.55 + (this.od > 0 ? 0.45 : 0)) * blink);

    // 足元リング
    this.matRing.opacity = this.down ? 0.15 : 0.5 + (this.od > 0 ? 0.35 : 0.12) * (0.6 + 0.4 * Math.sin(t * 5));
    this.ring.scale.setScalar(1 + (this.od > 0 ? 0.12 * Math.sin(t * 8) : 0));

    // シールド
    if (this.shieldUp) {
      this.shieldMesh.visible = true;
      this.matShield.opacity = 0.14 + (this.shieldTimer < CH.parryWindow ? 0.3 : 0.06) + Math.sin(t * 18) * 0.03;
      const p = 1 + Math.sin(t * 12) * 0.03;
      this.shieldMesh.scale.set(p, p * 0.96, p);
    } else {
      this.shieldMesh.visible = false;
    }

    // オーラ
    if (this.od > 0) {
      this.aura.visible = true;
      this.matAura.opacity = 0.24 + Math.sin(t * 14) * 0.07;
      const p = 1.05 + Math.sin(t * 9) * 0.05;
      this.aura.scale.set(p, p * 1.32, p);
    } else this.aura.visible = false;

    if (this.marker) {
      this.marker.visible = !!this.showMarker && !this.down;
      this.marker.position.y = 3.05 + Math.sin(t * 4.2) * 0.14;
      this.marker.rotation.y = t * 1.6;
    }

    // 影
    this.shadow.scale.setScalar(this.down ? 1.15 : 1 - this._bob * 0.35);
    this.matShadow.opacity = this.down ? 0.2 : 0.34 - this._bob * 0.25;
  }

  dispose() {
    this.scene.remove(this.root);
  }
}
