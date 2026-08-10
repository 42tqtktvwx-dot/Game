// ============================================================
//  GAME  -  シーン構築 / 試合進行 / 戦闘解決 / カメラ
// ============================================================
import * as T from '../vendor/three.module.min.js';
import {
  TEAM, CH, EN, CORE, SPAWN, PITCH, GRID, MATCH_TIME, FEVER_TIME,
  DIFFICULTY, clamp, lerp, damp, rnd,
} from './const.js';
import { Arena } from './arena.js';
import { Character } from './character.js';
import { AI } from './ai.js';
import { FX } from './fx.js';
import { audio } from './audio.js';

const CAM_DIR = new T.Vector3(0, 0.775, 0.632).normalize();

export class Game {
  constructor(canvas, input, ui, settings) {
    this.canvas = canvas;
    this.input = input;
    this.ui = ui;
    this.st = settings;

    this.phase = 'boot';
    this.time = 0;
    this.fever = false;
    this.mode = 'cpu';
    this.stats = { ko: [0, 0, 0], paint: [0, 0, 0], parry: [0, 0, 0] };
    this._sfxGate = 0;
    this._partBudget = 0;
    this._lastSec = 99;

    this._initRenderer();
    this._initScene();
    this._initEntities();
    this.resize();
  }

  // ---------------- 初期化 ----------------
  _initRenderer() {
    this.renderer = new T.WebGLRenderer({
      canvas: this.canvas, antialias: true, alpha: false,
      powerPreference: 'high-performance', stencil: false,
    });
    this.renderer.setClearColor(0x05070f, 1);
    this.renderer.shadowMap.enabled = false;
    this.setQuality(this.st.quality);
  }

  setQuality(q) {
    this.st.quality = q;
    const cap = q === 'low' ? 1.25 : 2;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, cap));
    this.resize();
  }

  _initScene() {
    const scene = new T.Scene();
    scene.background = new T.Color(0x05070f);
    scene.fog = new T.Fog(0x05070f, 46, 108);
    this.scene = scene;

    scene.add(new T.HemisphereLight(0x9fc0ff, 0x121a2e, 1.05));
    const dir = new T.DirectionalLight(0xffffff, 1.25);
    dir.position.set(14, 28, 12);
    scene.add(dir);
    const rim = new T.DirectionalLight(0x5570ff, 0.55);
    rim.position.set(-16, 12, -18);
    scene.add(rim);

    // 背景の浮遊キューブ(奥行き感)
    const g = new T.BoxGeometry(1, 1, 1);
    const m = new T.MeshLambertMaterial({ color: 0x18213c });
    const deco = new T.InstancedMesh(g, m, 60);
    const d = new T.Object3D();
    for (let i = 0; i < 60; i++) {
      const a = (i / 60) * Math.PI * 2 + rnd(-0.05, 0.05);
      const r = rnd(24, 52);
      d.position.set(Math.cos(a) * r, rnd(-16, -2), Math.sin(a) * r);
      d.rotation.set(rnd(0, 6), rnd(0, 6), rnd(0, 6));
      const s = rnd(1.4, 5.5);
      d.scale.set(s, s * rnd(0.4, 1.6), s);
      d.updateMatrix();
      deco.setMatrixAt(i, d.matrix);
    }
    deco.instanceMatrix.needsUpdate = true;
    scene.add(deco);
    this.deco = deco;

    // 星
    const sg = new T.BufferGeometry();
    const pts = new Float32Array(260 * 3);
    for (let i = 0; i < 260; i++) {
      const a = rnd(0, 6.2832), r = rnd(50, 95), y = rnd(-8, 46);
      pts[i * 3] = Math.cos(a) * r; pts[i * 3 + 1] = y; pts[i * 3 + 2] = Math.sin(a) * r;
    }
    sg.setAttribute('position', new T.BufferAttribute(pts, 3));
    this.stars = new T.Points(sg, new T.PointsMaterial({ color: 0x6f8fd0, size: 0.55, sizeAttenuation: true, transparent: true, opacity: 0.75 }));
    scene.add(this.stars);

    this.camera = new T.PerspectiveCamera(44, 1, 0.5, 240);
    this.camTarget = new T.Vector3(0, 0, 0);
    this.camLook = new T.Vector3(0, 0, 0);
    this.camDist = 40;
    this.camOrbit = 0;
    this.lookY = -1.6;
  }

  _initEntities() {
    this.fx = new FX(this.scene);
    this.arena = new Arena(this.scene, this.fx);

    this.chars = {
      1: new Character(this.scene, 1, { human: true, name: 'AXEL' }),
      2: new Character(this.scene, 2, { human: false, name: 'RUBI' }),
    };
    this.list = [this.chars[1], this.chars[2]];

    for (const c of this.list) {
      c.onStrike = (ch) => this._resolveStrike(ch);
      c.onDashPaint = (ch) => this._dashPaint(ch);
      c.onKO = (ch, atk) => this._onKO(ch, atk);
    }

    this.arena.onCapture = (team, x, z, wasEnemy, quiet) => this._onTileCapture(team, x, z, wasEnemy, quiet);
    this.arena.onCoreCapture = (team, core, prev) => this._onCoreCapture(team, core, prev);

    this.ai = {
      1: new AI(this.chars[1], this.chars[2], this.arena, DIFFICULTY.NORMAL),
      2: new AI(this.chars[2], this.chars[1], this.arena, DIFFICULTY.NORMAL),
    };
  }

  // ---------------- レイアウト ----------------
  resize() {
    const w = window.innerWidth, h = window.innerHeight;
    this.renderer.setSize(w, h, false);
    if (!this.camera || !this.arena) return;   // 初期化途中
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    const R = this.arena.outerR * 1.06;
    const vF = (this.camera.fov * Math.PI) / 180;
    const hF = 2 * Math.atan(Math.tan(vF / 2) * this.camera.aspect);
    this.camDist = Math.max(R / Math.tan(vF / 2), R / Math.tan(hF / 2)) * 1.03;
    this.lookY = h < 500 ? -1.0 : -2.0;
  }

  // ---------------- 画面モード ----------------
  enterTitle() {
    this.phase = 'title';
    this.mode = 'demo';
    this.fever = false;
    this.arena.reset();
    this.fx.clear();
    this.ui.setFever(false);
    this.ui.setHudVisible(false);
    this.input.setMode('none');
    // タイトルのデモは組み合わずに広く塗り回るようにする
    this._setupChars(false, { ...DIFFICULTY.NORMAL, aggro: 0.16, need: 3.0, noise: 3.5 });
    // デモ用に少し塗っておく
    this.arena.paintCircle(-6, -6, 5.5, 1, { silent: true });
    this.arena.paintCircle(6, 6, 5.5, 2, { silent: true });
    this.camOrbit = 0;
    audio.setMode('menu');
  }

  startMatch(mode) {
    this.mode = mode;                       // 'cpu' | 'local'
    this.phase = 'intro';
    this.introT = 0;
    this.time = this.st.matchTime;
    this.fever = false;
    this.stats = { ko: [0, 0, 0], paint: [0, 0, 0], parry: [0, 0, 0] };
    this.arena.reset();
    this.fx.clear();
    this.ui.setFever(false);
    this.ui.setHudVisible(true);
    this.ui.setTouchVisible(true);
    this.ui.setNames(mode === 'local' ? 'PLAYER 1' : 'AXEL', mode === 'local' ? 'PLAYER 2' : 'RUBI');
    this.input.setMode(mode === 'local' ? '2p' : '1p');
    this._setupChars(mode === 'local', DIFFICULTY[this.st.difficulty]);
    this._lastSec = 99;
    audio.setMode('battle');
    this.ui.say('READY', mode === 'local' ? '1台で2人対戦' : `VS RUBI &nbsp;/&nbsp; ${this.st.difficulty}`, '#eaf0ff', 1.0);
    audio.countdown(false);
  }

  _setupChars(human2, diff) {
    for (const t of [1, 2]) {
      const c = this.chars[t];
      const [i, j] = SPAWN[t];
      const k = j * GRID + i;
      c.resetMatch(this.arena.cx[k], this.arena.cz[k]);
      c.frozen = true;
      c.isHumanControlled = (t === 1) || human2;
      c.showMarker = c.isHumanControlled;
    }
    this.ai[1].d = diff; this.ai[2].d = diff;
    this.ai[1].reset(); this.ai[2].reset();
    this.human2 = human2;
    this.camTarget.set(0, 0, 0);
    this.camLook.set(0, 0, 0);
  }

  pause() { if (this.phase === 'play') { this.phase = 'paused'; audio.setMode('menu'); } }
  resume() { if (this.phase === 'paused') { this.phase = 'play'; audio.setMode(this.fever ? 'fever' : 'battle'); } }

  // ---------------- 戦闘解決 ----------------
  _resolveStrike(ch) {
    const R = ch.atkRadius;
    audio.swing();
    this.fx.arc(ch.pos, ch.facing, R * 0.95, TEAM[ch.team].hex);
    this.fx.ring(ch.pos, { color: TEAM[ch.team].hex, r0: 0.6, r1: R * 1.1, dur: 0.34, y: 0.35, op: 0.85 });
    this.fx.shake(this.st.shake ? 0.13 : 0);

    const res = this.arena.paintCircle(ch.pos.x, ch.pos.z, R, ch.team);
    this._gainPaint(ch, res);

    for (const o of this.list) {
      if (o === ch || o.down) continue;
      const d = Math.hypot(o.pos.x - ch.pos.x, o.pos.z - ch.pos.z);
      if (d > R + CH.radius * 0.7) continue;
      const kind = o.takeHit(ch.pos, CH.attackDamage, CH.attackKnockback * (ch.od > 0 ? 1.2 : 1), ch);
      this._reactHit(ch, o, kind, 1);
    }
  }

  _dashPaint(ch) {
    const res = this.arena.paintCircle(ch.pos.x, ch.pos.z, CH.dashPaintR, ch.team);
    this._gainPaint(ch, res);
    if (Math.random() < 0.6) {
      this.fx.burst(ch.pos, 2, { color: TEAM[ch.team].hex, speed: 3, up: 3, size: 0.16, life: 0.3, flat: true });
    }
    for (const o of this.list) {
      if (o === ch || o.down || ch.dashHits.has(o)) continue;
      const d = Math.hypot(o.pos.x - ch.pos.x, o.pos.z - ch.pos.z);
      if (d > CH.radius * 2.1) continue;
      ch.dashHits.add(o);
      const kind = o.takeHit(ch.pos, CH.dashDamage, CH.dashKnockback, ch);
      this._reactHit(ch, o, kind, 0.7);
    }
  }

  _reactHit(attacker, victim, kind, power) {
    const cA = TEAM[attacker.team].hex, cV = TEAM[victim.team].hex;
    if (kind === 'none') return;
    if (kind === 'parry') {
      this.stats.parry[victim.team]++;
      audio.parry();
      this.fx.ring(victim.pos, { color: 0xffffff, r0: 0.5, r1: 4.2, dur: 0.42, y: 0.9, op: 1 });
      this.fx.burst(victim.pos, 16, { color: 0xffffff, speed: 12, up: 8, size: 0.24, life: 0.5 });
      this.fx.stop(0.11);
      this.fx.shake(this.st.shake ? 0.5 : 0);
      this.ui.doFlash(0.5, 160);
      // ジャストガードは「押し返す」= まわりの陣地を奪い返す
      this._gainPaint(victim, this.arena.paintCircle(victim.pos.x, victim.pos.z, 3.4, victim.team, { force: true }));
      this.fx.ring(victim.pos, { color: TEAM[victim.team].hex, r0: 0.6, r1: 4.6, dur: 0.5, y: 0.35, op: 0.9 });
      // 攻撃した側が硬直
      attacker.setState('hitstun');
      attacker.stateT = -0.45;
      attacker.kb.set((attacker.pos.x - victim.pos.x), 0, (attacker.pos.z - victim.pos.z)).normalize().multiplyScalar(9);
      this._sayIf(victim, 'JUST GUARD!', '#ffd23d', 0.8);
      return;
    }
    if (kind === 'guard') {
      audio.guard();
      this._gainPaint(victim, this.arena.paintCircle(victim.pos.x, victim.pos.z, 1.9, victim.team, { force: true }));
      this.fx.ring(victim.pos, { color: 0xcfe0ff, r0: 0.6, r1: 2.6, dur: 0.3, y: 0.9, op: 0.8 });
      this.fx.burst(victim.pos, 6, { color: 0xcfe0ff, speed: 6, up: 5, size: 0.16, life: 0.32 });
      this.fx.stop(0.04);
      this.fx.shake(this.st.shake ? 0.16 : 0);
      return;
    }
    // 通常ヒット / KO
    // 「敵を殴る」= その足元の陣地を奪う。戦闘が陣取りに直結する。
    const steal = this.arena.paintCircle(victim.pos.x, victim.pos.z, 2.9 * power, attacker.team, { force: true });
    this._gainPaint(attacker, steal);
    attacker.addEnergy(EN.onHit);
    this._checkOverdrive(attacker);
    audio.hit(power);
    this.fx.stop(kind === 'ko' ? 0.16 : 0.075 * power);
    this.fx.shake(this.st.shake ? 0.42 * power : 0);
    this.fx.punch(0.35 * power);
    this.ui.doFlash(0.22 * power, 110);
    this.fx.ring(victim.pos, { color: cA, r0: 0.5, r1: 4.4 * power, dur: 0.35, y: 0.9, op: 0.95 });
    this.fx.burst(victim.pos, 16, { color: cV, speed: 13 * power, up: 9, size: 0.26, life: 0.55 });
    this.fx.burst(victim.pos, 8, { color: 0xffffff, speed: 16 * power, up: 6, size: 0.2, life: 0.32 });
  }

  _onKO(victim, attacker) {
    audio.ko();
    this.stats.ko[attacker ? attacker.team : 0]++;
    this.fx.stop(0.2);
    this.fx.shake(this.st.shake ? 0.9 : 0);
    this.ui.doFlash(0.55, 220);
    this.fx.ring(victim.pos, { color: 0xffffff, r0: 0.6, r1: 9, dur: 0.6, y: 0.7, op: 1 });
    this.fx.burst(victim.pos, 34, { color: TEAM[victim.team].hex, speed: 17, up: 13, size: 0.3, life: 0.9 });
    if (attacker) {
      const res = this.arena.paintCircle(victim.pos.x, victim.pos.z, 4.2, attacker.team, { fever: false, force: true });
      this._gainPaint(attacker, res);
      attacker.addEnergy(EN.onKO);
      this._checkOverdrive(attacker);
      this.fx.ring(victim.pos, { color: TEAM[attacker.team].hex, r0: 0.8, r1: 5.6, dur: 0.75, y: 0.4, op: 0.9 });
      this._sayIf(attacker, 'K.O.!', '#ffffff', 0.9);
    }
  }

  _gainPaint(ch, res) {
    if (!res || res.total === 0) return;
    let e = res.neutral * EN.perNeutralTile + res.enemy * EN.perEnemyTile;
    // 逆転補正: 終盤に大きく負けている側はエナジーが貯まりやすい
    if (this.phase === 'play' && this.time < 25) {
      const s = this.arena.score();
      const mine = ch.team === 1 ? s.s1 : s.s2;
      const other = ch.team === 1 ? s.s2 : s.s1;
      if (other - mine > 10) e *= 1.55;
    }
    ch.addEnergy(e);
    this.stats.paint[ch.team] += res.total;
    this._checkOverdrive(ch);
  }

  _checkOverdrive(ch) {
    if (ch.energy >= EN.max && ch.od <= 0) {
      ch.od = EN.odTime;
      audio.overdrive();
      this.fx.ring(ch.pos, { color: 0xffd23d, r0: 0.5, r1: 7.5, dur: 0.6, y: 0.5, op: 1 });
      this.fx.burst(ch.pos, 26, { color: 0xffd23d, speed: 11, up: 14, size: 0.26, life: 0.8 });
      this.fx.shake(this.st.shake ? 0.4 : 0);
      this._sayIf(ch, 'OVERDRIVE!', '#ffd23d', 0.9);
    }
  }

  _sayIf(ch, text, color, dur) {
    if (this.phase !== 'play') return;
    if (this.mode === 'cpu' && ch.team !== 1) return;   // CPUの分は出さない
    this.ui.say(text, '', color, dur);
  }

  _onTileCapture(team, x, z, wasEnemy, quiet) {
    if (this._partBudget > 0) {
      this._partBudget--;
      this.fx.burst({ x, y: 0.4, z }, wasEnemy ? 4 : 2, {
        color: TEAM[team].hex, speed: 3.4, up: 5.5, size: 0.19, life: 0.42, spread: 0.9,
      });
    }
    if (!quiet && this._sfxGate <= 0) {
      this._sfxGate = 0.055;
      audio.capture(wasEnemy ? 4 : 0);
    }
  }

  _onCoreCapture(team, core, prev) {
    audio.coreCap();
    this.fx.ring(core, { color: TEAM[team].hex, r0: 1, r1: 11, dur: 0.8, y: 0.5, op: 1 });
    this.fx.burst({ x: core.x, y: 1.4, z: core.z }, 30, { color: TEAM[team].hex, speed: 10, up: 16, size: 0.28, life: 0.9 });
    this.fx.shake(this.st.shake ? 0.45 : 0);
    this.ui.doFlash(0.2, 180);
    if (this.mode !== 'cpu' || team === 1) this.ui.say('CORE!', 'コアを うばった', TEAM[team].ui, 0.85);
  }

  // ---------------- 更新 ----------------
  update(rawDt) {
    const dt = Math.min(rawDt, 1 / 20);
    this._sfxGate = Math.max(0, this._sfxGate - dt);
    this._partBudget = 22;

    // ヒットストップ
    let sim = dt;
    if (this.fx.hitstop > 0) {
      this.fx.hitstop -= dt;
      sim = dt * 0.06;
    }

    const t = performance.now() * 0.001;
    this.stars.rotation.y = t * 0.006;
    this.deco.rotation.y = -t * 0.012;

    if (this.phase === 'title') this._updateTitle(sim, dt);
    else if (this.phase === 'intro') this._updateIntro(sim, dt);
    else if (this.phase === 'play') this._updatePlay(sim, dt);
    else if (this.phase === 'finish') this._updateFinish(sim, dt);
    else if (this.phase === 'paused') { /* 停止 */ }
    else if (this.phase === 'result') this._updateResult(sim, dt);

    this.fx.update(dt);
    this._updateCamera(dt);
  }

  _updateTitle(sim, dt) {
    this.input.update();
    for (const t of [1, 2]) {
      const c = this.chars[t];
      c.frozen = false;
      this.ai[t].update(sim, { timeLeft: 60, myScore: 0, oppScore: 0 });
      this._applyIntentActions(c);
      c.update(sim, this.arena, this._spawnOf(t));
    }
    this._separate(sim);
    this.arena.update(sim, this.list);

    this.camOrbit += dt * 0.09;
    const cx = Math.sin(this.camOrbit) * 3.5, cz = Math.cos(this.camOrbit) * 3.5;
    this.camTarget.set(cx, 0, cz);
  }

  _updateIntro(sim, dt) {
    this.introT += dt;
    for (const c of this.list) { c.frozen = true; c.intent.mx = 0; c.intent.my = 0; c.update(sim, this.arena, this._spawnOf(c.team)); }
    this.arena.update(sim, this.list);
    if (this.introT > 1.05 && !this._saidGo) {
      this._saidGo = true;
      this.ui.say('GO!', '', TEAM[1].ui, 0.7);
      audio.countdown(true);
      this.ui.doFlash(0.3, 200);
      this.fx.shake(this.st.shake ? 0.3 : 0);
    }
    if (this.introT > 1.55) {
      this._saidGo = false;
      this.phase = 'play';
      for (const c of this.list) c.frozen = false;
    }
    this._updateHud();
  }

  _updatePlay(sim, dt) {
    this.time -= dt;
    this.input.update();

    // FEVER
    if (!this.fever && this.time <= FEVER_TIME) {
      this.fever = true;
      this.arena.setFever(true);
      this.ui.setFever(true);
      audio.setMode('fever');
      audio.feverCall();
      this.ui.say('FEVER TIME!', 'ぬり性能 大アップ', '#ff4d7d', 1.3);
      this.ui.doFlash(0.4, 300, '#ff4d7d');
      this.fx.shake(this.st.shake ? 0.5 : 0);
    }
    // カウントダウン音
    const sec = Math.ceil(this.time);
    if (sec !== this._lastSec && sec <= 5 && sec >= 1) { this._lastSec = sec; audio.countdown(sec === 1); }

    const score = this.arena.score();
    for (const t of [1, 2]) {
      const c = this.chars[t];
      if (c.isHumanControlled) {
        const pad = this.input.pads[t];
        c.intent.mx = pad.mx; c.intent.my = pad.my;
        c.intent.guard = pad.shieldHeld;
        if (pad.consumeAtk()) c.intent.atk = true;
        if (pad.consumeDash()) c.intent.dash = true;
      } else {
        this.ai[t].update(sim, {
          timeLeft: this.time,
          myScore: t === 1 ? score.s1 : score.s2,
          oppScore: t === 1 ? score.s2 : score.s1,
        });
      }
      this._applyIntentActions(c);
      c.update(sim, this.arena, this._spawnOf(t));
      if (c.respawned) { this._onRespawn(c); c.respawned = false; }
      if (c.wallBounced) { this._onWallBounce(c); c.wallBounced = false; }
      // 歩いて塗る
      if (!c.down && c.state !== 'down') {
        const sp = Math.hypot(c.vel.x, c.vel.z);
        if (sp > 0.4 || c.state === 'normal') this.arena.walkPaint(c.pos.x, c.pos.z, c.team, sim);
      }
    }
    this._separate(sim);
    this.arena.update(sim, this.list);

    // カメラは2人の中間を少し追う
    const m = this._midpoint();
    this.camTarget.x = damp(this.camTarget.x, m.x * 0.3, 3.2, dt);
    this.camTarget.z = damp(this.camTarget.z, m.z * 0.3, 3.2, dt);

    this._updateHud();

    if (this.time <= 0) this._finish();
  }

  _applyIntentActions(c) {
    if (c.intent.atk) { if (c.tryAttack()) { /* ok */ } c.intent.atk = false; }
    if (c.intent.dash) { if (c.tryDash()) { audio.dash(); this.fx.burst(c.pos, 10, { color: TEAM[c.team].hex, speed: 7, up: 5, size: 0.2, life: 0.35, flat: true }); } c.intent.dash = false; }
  }

  _onRespawn(c) {
    audio.capture(7);
    this.fx.ring(c.pos, { color: TEAM[c.team].hex, r0: 4, r1: 0.6, dur: 0.5, y: 0.6, op: 1 });
    this.fx.burst(c.pos, 18, { color: TEAM[c.team].hex, speed: 6, up: 12, size: 0.24, life: 0.6 });
    this.arena.paintCircle(c.pos.x, c.pos.z, 2.6, c.team, { fever: false, force: true });
  }

  _onWallBounce(c) {
    audio.hit(0.6);
    this.fx.shake(this.st.shake ? 0.3 : 0);
    this.fx.burst(c.pos, 12, { color: 0xcfe0ff, speed: 9, up: 7, size: 0.2, life: 0.4 });
    this.fx.stop(0.05);
  }

  _separate(dt) {
    const a = this.chars[1], b = this.chars[2];
    if (a.down || b.down) return;
    const dx = b.pos.x - a.pos.x, dz = b.pos.z - a.pos.z;
    const d = Math.hypot(dx, dz);
    const min = CH.radius * 1.85;
    if (d > 0.0001 && d < min) {
      const push = (min - d) * 0.5;
      const nx = dx / d, nz = dz / d;
      a.pos.x -= nx * push; a.pos.z -= nz * push;
      b.pos.x += nx * push; b.pos.z += nz * push;
    }
  }

  _midpoint() {
    const a = this.chars[1].pos, b = this.chars[2].pos;
    return { x: (a.x + b.x) * 0.5, z: (a.z + b.z) * 0.5 };
  }

  _spawnOf(t) {
    const [i, j] = SPAWN[t];
    const k = j * GRID + i;
    return { x: this.arena.cx[k], z: this.arena.cz[k] };
  }

  _updateHud() {
    const s = this.arena.score();
    this.ui.updateHud({
      time: this.time, score: s, chars: this.chars,
      coreOwners: this.arena.cores.map((c) => c.owner),
      showP2: this.mode === 'local',
    });
    for (const t of [1, 2]) {
      const c = this.chars[t];
      const pad = this.input.pads[t];
      pad.setCooldowns(
        c.atkCd / (CH.attackCooldown || 1),
        c.dashCd / (CH.dashCooldown || 1),
        c.energy / EN.max, c.od > 0,
      );
      pad.setShieldGauge(c.shield / CH.shieldMax, c.shieldLock > 0);
    }
  }

  // ---------------- 決着 ----------------
  _finish() {
    this.phase = 'finish';
    this.finishT = 0;
    this.time = 0;
    const s = this.arena.score();
    this.finalScore = s;
    const win = s.s1 > s.s2 ? 1 : s.s2 > s.s1 ? 2 : 0;
    this.winner = win;
    for (const c of this.list) {
      c.frozen = true;
      c.intent.mx = 0; c.intent.my = 0; c.intent.guard = false;
      c.shieldUp = false;
      if (c.down) continue;
      c.setState(win === 0 ? 'normal' : (c.team === win ? 'win' : 'lose'));
    }
    this.ui.setTouchVisible(false);
    this.ui.say('TIME UP!', '', '#ffffff', 1.4);
    this.ui.doFlash(0.5, 400);
    this.fx.shake(this.st.shake ? 0.6 : 0);
    audio.setMode('result');
    setTimeout(() => { win === 0 ? audio.ui() : (this._playerWon() ? audio.win() : audio.lose()); }, 700);
  }

  _playerWon() {
    if (this.mode === 'local') return true;      // ローカル対戦は勝者を祝う
    return this.winner === 1;
  }

  _updateFinish(sim, dt) {
    this.finishT += dt;
    for (const c of this.list) c.update(sim * 0.6, this.arena, this._spawnOf(c.team));
    this.arena.update(sim * 0.6, this.list);
    // 勝者に寄る
    const w = this.winner ? this.chars[this.winner] : null;
    if (w) {
      this.camTarget.x = damp(this.camTarget.x, w.pos.x, 2.2, dt);
      this.camTarget.z = damp(this.camTarget.z, w.pos.z, 2.2, dt);
      this._zoom = damp(this._zoom ?? 1, 0.62, 1.6, dt);
    }
    if (this.finishT > 2.0 && this.phase === 'finish') {
      this.phase = 'result';
      this._showResult();
    }
  }

  _updateResult(sim, dt) {
    for (const c of this.list) c.update(sim, this.arena, this._spawnOf(c.team));
    this.arena.update(sim, this.list);
    const w = this.winner ? this.chars[this.winner] : null;
    if (w) {
      this.camTarget.x = damp(this.camTarget.x, w.pos.x, 2.0, dt);
      this.camTarget.z = damp(this.camTarget.z, w.pos.z, 2.0, dt);
      this._zoom = damp(this._zoom ?? 1, 0.62, 1.6, dt);
    }
  }

  _showResult() {
    const s = this.finalScore;
    const tot = Math.max(1, s.s1 + s.s2 + s.neu);
    const p1 = s.s1 / tot, p2 = s.s2 / tot;
    const local = this.mode === 'local';
    let title, kind, sub;
    if (this.winner === 0) { title = 'DRAW'; kind = 'draw'; sub = 'ひきわけ'; }
    else if (local) { title = this.winner === 1 ? 'PLAYER 1 WIN' : 'PLAYER 2 WIN'; kind = 'win'; sub = 'かちぬけ'; }
    else if (this.winner === 1) { title = 'WIN!'; kind = 'win'; sub = 'エリア制圧 せいこう'; }
    else { title = 'LOSE'; kind = 'lose'; sub = 'エリアを うばわれた'; }

    const diff = Math.abs(Math.round(p1 * 100) - Math.round(p2 * 100));
    const close = this.winner !== 0 && diff <= 6 ? '  ＊ 大接戦！' : '';
    this.ui.showResult({
      title, kind, sub,
      n1: local ? 'PLAYER 1' : 'AXEL',
      n2: local ? 'PLAYER 2' : 'RUBI',
      p1, p2,
      stats: `CORE ${s.c1}-${s.c2}   K.O. ${this.stats.ko[1]}-${this.stats.ko[2]}   JUST GUARD ${this.stats.parry[1]}-${this.stats.parry[2]}${close}`,
    });
    this.ui.setHudVisible(false);
    this.input.setMode('none');
  }

  // ---------------- カメラ / 描画 ----------------
  _updateCamera(dt) {
    const zoom = this._zoom ?? 1;
    if (this.phase !== 'finish' && this.phase !== 'result') this._zoom = damp(this._zoom ?? 1, 1, 2.5, dt);
    const punch = 1 - this.fx.zoomPunch * 0.05;
    const dist = this.camDist * zoom * punch;

    this.camLook.x = damp(this.camLook.x, this.camTarget.x, 6, dt);
    this.camLook.z = damp(this.camLook.z, this.camTarget.z, 6, dt);

    let ox = 0, oy = 0, oz = 0;
    const tr = this.fx.trauma;
    if (tr > 0.001) {
      const p = tr * tr;
      const t = performance.now() * 0.06;
      ox = Math.sin(t * 1.7) * p * 1.5;
      oy = Math.sin(t * 2.3 + 1.7) * p * 1.2;
      oz = Math.sin(t * 1.3 + 3.1) * p * 0.9;
    }
    this.camera.position.set(
      this.camLook.x + CAM_DIR.x * dist + ox,
      CAM_DIR.y * dist + oy,
      this.camLook.z + CAM_DIR.z * dist + oz,
    );
    this.camera.lookAt(this.camLook.x, this.lookY, this.camLook.z);
  }

  render() { this.renderer.render(this.scene, this.camera); }
}
