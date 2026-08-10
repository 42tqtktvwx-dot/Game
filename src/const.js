// ============================================================
//  PRISM RUSH  -  global constants / tuning values
//  すべてのゲームバランス数値はここに集約してあります。
// ============================================================

export const GRID = 9;            // 9 x 9 のマス目
export const TILE = 2.15;         // 1マスの一辺(ワールド単位)
export const GAP = 0.14;          // マス同士の隙間
export const PITCH = TILE + GAP;  // マス中心の間隔
export const OCT_CUT = 6;         // |di|+|dj| > OCT_CUT のマスを削って八角形にする

export const ARENA_HALF = (GRID - 1) * 0.5 * PITCH;
export const WALL_R = ARENA_HALF + TILE * 0.82;  // 外周の壁までの距離(八角形近似)

// チーム色
export const TEAM = {
  0: { name: 'NEUTRAL', hex: 0x4a5474, ui: '#4a5474', glow: 0x1b2136 },
  1: { name: 'AQUA',    hex: 0x1fd8ff, ui: '#1fd8ff', glow: 0x0b6f8c },
  2: { name: 'MAGMA',   hex: 0xff4d7d, ui: '#ff4d7d', glow: 0x8c1436 },
};

// ---- マッチ ----
export const MATCH_TIME = 90;      // 1試合 90秒
export const FEVER_TIME = 15;      // 残り15秒からFEVER
export const CORE_WORTH = 6;       // コア1つ = タイル6枚ぶんのスコア

// ---- キャラクター ----
export const CH = {
  radius: 0.78,
  moveSpeed: 9.4,
  accel: 70,
  friction: 12,
  maxHp: 100,

  attackDamage: 29,
  attackRadius: 3.05,       // 攻撃で塗れる半径
  attackWindup: 0.11,       // 振りかぶり
  attackActive: 0.09,       // 判定が出ている時間
  attackRecover: 0.17,      // 硬直
  attackCooldown: 0.62,
  attackKnockback: 17.5,

  dashSpeed: 26,
  dashTime: 0.28,
  dashCooldown: 4.6,
  dashDamage: 18,
  dashKnockback: 13,
  dashPaintR: 1.9,          // ダッシュ中に塗る半径

  shieldMax: 2.2,           // シールド持続(秒)
  shieldRegen: 0.62,        // 秒あたり回復
  shieldRegenDelay: 0.85,
  shieldMoveMul: 0.42,
  parryWindow: 0.26,        // シールドを張った直後のジャストガード猶予

  hitstun: 0.34,
  wallStun: 0.45,
  downTime: 3.0,            // ダウン(復帰待ち)
  regenDelay: 3.0,
  regenRate: 9,

  invulnAfterHit: 0.30,
};

// ---- エナジー / オーバードライブ ----
export const EN = {
  max: 100,
  perNeutralTile: 2.4,
  perEnemyTile: 5.0,
  onHit: 16,
  onParry: 38,
  onGuard: 12,
  onKO: 30,
  odTime: 6.0,
  odSpeedMul: 1.24,
  odRadiusMul: 1.38,
  odCooldownMul: 0.55,
};

// ---- 塗り ----
export const PAINT = {
  walkNeutral: 0.34,   // 中立マスを歩いて塗るのに必要な秒数
  walkEnemy: 0.44,     // 敵マスを歩いて塗り替える秒数
  feverMul: 0.58,      // FEVER中は塗り時間がこの倍率
  feverRadiusMul: 1.24,
};

// ---- コア ----
export const CORE = {
  radius: 2.05,
  captureTime: 1.9,
  decay: 0.55,         // 誰も乗っていない時に進捗が戻る速度
  pulseInterval: 2.4,  // 所有中に周囲を塗るパルスの間隔
  pulseRadius: 3.0,
};

// コアの位置(グリッド座標) — 180度回転対称
export const CORE_CELLS = [
  [4, 4],
  [2, 6],
  [6, 2],
];

// スポーン位置(グリッド座標)
export const SPAWN = {
  1: [1, 1],
  2: [7, 7],
};

// react     : 相手の攻撃に反応するまでの遅延(秒)
// aim/skill : 攻撃・回避・ガードの精度
// aggro     : 戦闘を選ぶ度合い
// noise     : 目標選択のブレ(大きいほど非効率)
// need      : 攻撃で塗るのに必要なタイル数のしきい値(低いほど効率的)
// hesitate  : 迷って足が止まる確率
export const DIFFICULTY = {
  EASY:   { react: 0.62, aim: 0.42, aggro: 0.38, skill: 0.18, noise: 7.5, need: 6.6, hesitate: 0.42, label: 'EASY' },
  NORMAL: { react: 0.24, aim: 0.80, aggro: 0.58, skill: 0.66, noise: 2.2, need: 3.3, hesitate: 0.09, label: 'NORMAL' },
  HARD:   { react: 0.10, aim: 0.94, aggro: 0.70, skill: 0.90, noise: 0.0, need: 2.5, hesitate: 0.00, label: 'HARD' },
};

export const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
export const lerp = (a, b, t) => a + (b - a) * t;
export const damp = (a, b, l, dt) => lerp(a, b, 1 - Math.exp(-l * dt));
export const rnd = (a, b) => a + Math.random() * (b - a);
