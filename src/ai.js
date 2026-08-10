// ============================================================
//  AI  -  「考えている」と感じるCPU
//  ・陣地を取りに行く / コアを狙う / 攻める / 不利なら逃げる
//  ・終盤は勝敗を意識して動きを変える
// ============================================================
import { GRID, PITCH, CH, CORE, clamp, rnd } from './const.js';

export class AI {
  constructor(char, foe, arena, diff) {
    this.me = char;
    this.foe = foe;
    this.arena = arena;
    this.d = diff;

    this.think = 0;
    this.goal = { x: 0, z: 0, kind: 'paint' };
    this.reactBuf = [];        // 相手の攻撃を「見てから」反応するための遅延
    this.guardUntil = 0;
    this.wander = rnd(0, 6.28);
    this.stuckT = 0;
    this.lastPos = { x: 0, z: 0 };
    this.aimNoise = 0;
    this.evadeT = 0;
    this.hesitateT = 0;

    // 攻撃半径内の近傍タイルを事前計算
    const N = GRID * GRID;
    this.near = new Array(N);
    const R = CH.attackRadius * 1.02;
    for (let k = 0; k < N; k++) {
      if (!arena.exists[k]) { this.near[k] = []; continue; }
      const list = [];
      for (let n = 0; n < N; n++) {
        if (!arena.exists[n]) continue;
        const dx = arena.cx[n] - arena.cx[k];
        const dz = arena.cz[n] - arena.cz[k];
        if (dx * dx + dz * dz <= R * R) list.push(n);
      }
      this.near[k] = list;
    }
  }

  reset() {
    this.think = 0;
    this.guardUntil = 0;
    this.evadeT = 0;
    this.goal = { x: 0, z: 0, kind: 'paint' };
  }

  update(dt, ctx) {
    const me = this.me, foe = this.foe, a = this.arena, d = this.d;
    const it = me.intent;
    it.atk = false; it.dash = false;

    if (me.down) { it.mx = 0; it.my = 0; it.guard = false; return; }

    const dx = foe.pos.x - me.pos.x, dz = foe.pos.z - me.pos.z;
    const foeDist = Math.hypot(dx, dz);
    const hpR = me.hp / CH.maxHp;
    const behind = ctx.myScore < ctx.oppScore;
    const diffScore = ctx.oppScore - ctx.myScore;
    const late = ctx.timeLeft < 25;

    // ---- 相手の攻撃を検知(反応遅延あり) ----
    const foeWindup = !foe.down && foe.state === 'attack' && foe.attackPhase === 0;
    this.reactBuf.push({ t: 0, v: foeWindup });
    for (const r of this.reactBuf) r.t += dt;
    while (this.reactBuf.length > 40) this.reactBuf.shift();
    let seenWindup = false;
    for (const r of this.reactBuf) if (r.t >= d.react && r.t < d.react + 0.12 && r.v) seenWindup = true;

    // ---- 目標の再計算 ----
    this.think -= dt;
    if (this.think <= 0) {
      this.think = 0.16 + rnd(0, 0.12) + d.hesitate * 0.9;
      if (Math.random() < d.hesitate) { this.hesitateT = rnd(0.15, 0.4); }
      this._pickGoal(ctx, foeDist, hpR, behind, diffScore, late);
    }

    // ---- 移動 ----
    let tx = this.goal.x, tz = this.goal.z;
    if (this.evadeT > 0) {
      this.evadeT -= dt;
      tx = me.pos.x - dx; tz = me.pos.z - dz;
    }
    let mvx = tx - me.pos.x, mvz = tz - me.pos.z;
    const md = Math.hypot(mvx, mvz);

    // 目標に着いたら即座に次の目標へ(その場で回らない)
    if (md < 0.8 && this.goal.kind === 'paint') {
      this.think = 0;
      this.wander += dt * 3.2;
      mvx = Math.cos(this.wander); mvz = Math.sin(this.wander);
    } else if (md > 0.001) {
      mvx /= md; mvz /= md;
    }

    // スタック検知(壁際でハマった時)
    const moved = Math.hypot(me.pos.x - this.lastPos.x, me.pos.z - this.lastPos.z);
    this.lastPos.x = me.pos.x; this.lastPos.z = me.pos.z;
    if (moved < 0.02 && md > 1.5) {
      this.stuckT += dt;
      if (this.stuckT > 0.4) {
        const a2 = Math.atan2(mvz, mvx) + rnd(-1.6, 1.6);
        mvx = Math.cos(a2); mvz = Math.sin(a2);
        if (this.stuckT > 1.0) { this.think = 0; this.stuckT = 0; }
      }
    } else this.stuckT = 0;

    if (this.hesitateT > 0) { this.hesitateT -= dt; mvx *= 0.15; mvz *= 0.15; }
    it.mx = mvx; it.my = mvz;

    // ---- ガード ----
    let guard = false;
    if (seenWindup && foeDist < CH.attackRadius + 1.4 && Math.random() < d.skill) {
      this.guardUntil = 0.2;
    }
    if (this.guardUntil > 0) { this.guardUntil -= dt; guard = true; }
    if (hpR < 0.22 && foeDist < 3.2 && me.shield > 0.6 && Math.random() < d.skill * 0.5) guard = true;
    it.guard = guard && me.shield > 0.25;

    // ---- ダッシュ ----
    if (me.dashCd <= 0) {
      const wantEscape = (hpR < 0.3 && foeDist < 5.5) || this.goal.kind === 'flee';
      const wantTravel = md > 7.5 && this.goal.kind !== 'fight';
      const wantEngage = this.goal.kind === 'fight' && foeDist > 5 && foeDist < 12 && hpR > 0.45;
      if ((wantEscape || wantTravel || wantEngage) && Math.random() < d.skill * 0.9 + 0.1) {
        it.dash = true;
      }
    }

    // ---- 攻撃 ----
    if (me.atkCd <= 0 && !it.guard) {
      let fire = false;
      // 相手を殴れる
      if (foeDist < me.atkRadius * 0.92 && !foe.down) {
        fire = Math.random() < d.aim * 0.92 + 0.08;
        // ガードを固めている相手には少し待つ
        if (foe.shieldUp && Math.random() < d.skill * 0.6) fire = false;
      }
      // 塗り価値が高い
      if (!fire) {
        const k = a.cellIndexAt(me.pos.x, me.pos.z);
        if (k >= 0) {
          let val = 0;
          for (const n of this.near[k]) {
            const o = a.owner[n];
            if (o === me.team) continue;
            val += o === 0 ? 1 : 1.8;
          }
          const need = (late ? d.need - 1.0 : d.need) * (this.me.od > 0 ? 0.7 : 1);
          if (val >= need) fire = true;
        }
      }
      if (fire) it.atk = true;
    }

    // ---- 相手の攻撃をダッシュで避ける ----
    if (seenWindup && foeDist < CH.attackRadius * 1.1 && !it.guard && me.dashCd <= 0
        && Math.random() < d.skill * 0.16) {
      it.dash = true; this.evadeT = 0.3;
    }
  }

  _pickGoal(ctx, foeDist, hpR, behind, diffScore, late) {
    const me = this.me, foe = this.foe, a = this.arena, d = this.d;

    // --- 逃走 ---
    if (hpR < 0.3 && foeDist < 7 && !foe.down) {
      // 自陣方向へ逃げつつ塗る
      let bx = 0, bz = 0, bs = -1e9;
      for (let k = 0; k < a.owner.length; k++) {
        if (!a.exists[k]) continue;
        const x = a.cx[k], z = a.cz[k];
        const dEnemy = Math.hypot(x - foe.pos.x, z - foe.pos.z);
        const dMe = Math.hypot(x - me.pos.x, z - me.pos.z);
        const s = dEnemy * 1.4 - dMe * 0.9 + (a.owner[k] === me.team ? 2 : 0);
        if (s > bs) { bs = s; bx = x; bz = z; }
      }
      this.goal = { x: bx, z: bz, kind: 'flee' };
      return;
    }

    // --- 戦う価値の判定 ---
    const foeVulnerable = foe.hp < CH.maxHp * 0.45 || foe.state === 'hitstun';
    let fightWeight = d.aggro * (0.5 + (foeVulnerable ? 0.8 : 0)) * (hpR > 0.55 ? 1 : 0.4);
    if (foeDist > 11) fightWeight *= 0.25;
    if (foe.down) fightWeight = 0;
    // 終盤で大きく負けているならKOを狙って一気に塗る
    if (late && behind && diffScore > 8) fightWeight *= 1.7;
    // 相手が自陣を荒らしているなら止めに行く
    const foeCell = a.cellIndexAt(foe.pos.x, foe.pos.z);
    if (foeCell >= 0 && a.owner[foeCell] === me.team) fightWeight *= 1.35;

    // --- コアの価値 ---
    let bestCore = null, bestCoreScore = -1e9;
    for (const c of a.cores) {
      if (c.owner === me.team && c.prog >= 1) continue;
      const dist = Math.hypot(c.x - me.pos.x, c.z - me.pos.z);
      const foeD = Math.hypot(c.x - foe.pos.x, c.z - foe.pos.z);
      let s = 16 - dist * 0.85;
      if (c.owner && c.owner !== me.team) s += 9;       // 敵のコアを奪うのは価値が高い
      if (c.progTeam === me.team) s += c.prog * 6;
      if (foeD < 3 && hpR < 0.5) s -= 8;
      if (late) s += 6;
      if (s > bestCoreScore) { bestCoreScore = s; bestCore = c; }
    }

    // --- 塗り目標 ---
    let bx = me.pos.x, bz = me.pos.z, bs = -1e9;
    const stealBias = late ? (behind ? 2.6 : 1.6) : 1.9;
    for (let k = 0; k < a.owner.length; k++) {
      if (!a.exists[k]) continue;
      let val = 0;
      for (const n of this.near[k]) {
        const o = a.owner[n];
        if (o === me.team) continue;
        val += o === 0 ? 1 : stealBias;
      }
      if (val <= 0) continue;
      const x = a.cx[k], z = a.cz[k];
      const dist = Math.hypot(x - me.pos.x, z - me.pos.z);
      let s = val * 1.35 - dist * 0.62 + (d.noise ? (Math.random() - 0.5) * d.noise : 0);
      if (hpR < 0.55) s -= Math.max(0, 8 - Math.hypot(x - foe.pos.x, z - foe.pos.z)) * 0.9;
      // 中央付近をやや好む(取り返しやすい)
      s -= Math.hypot(x, z) * 0.045;
      s += (this.goal.kind === 'paint' && Math.abs(x - this.goal.x) < 1 && Math.abs(z - this.goal.z) < 1) ? 1.6 : 0;
      if (s > bs) { bs = s; bx = x; bz = z; }
    }
    const paintScore = bs;

    // --- 最終判断 ---
    const coreScore = bestCore ? bestCoreScore * 0.75 : -1e9;
    const fightScore = fightWeight * 13 - foeDist * 0.5;

    if (fightScore > paintScore && fightScore > coreScore) {
      // 相手の少し先を読んで詰める
      const lead = 0.22 * d.aim;
      this.goal = {
        x: foe.pos.x + foe.vel.x * lead,
        z: foe.pos.z + foe.vel.z * lead,
        kind: 'fight',
      };
    } else if (coreScore > paintScore) {
      this.goal = { x: bestCore.x, z: bestCore.z, kind: 'core' };
    } else {
      this.goal = { x: bx, z: bz, kind: 'paint' };
    }
  }
}
