// ============================================================
//  MAIN  -  起動 / 設定 / 画面遷移 / メインループ
// ============================================================
import { Game } from './game.js';
import { UI } from './ui.js';
import { InputManager } from './input.js';
import { audio } from './audio.js';
import { DIFFICULTY } from './const.js';

const DEFAULTS = { difficulty: 'NORMAL', matchTime: 90, music: 55, sfx: 85, shake: 1, quality: 'high' };
const KEY = 'prismrush.settings.v1';

function loadSettings() {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) || '{}');
    return { ...DEFAULTS, ...raw };
  } catch (_) { return { ...DEFAULTS }; }
}
function saveSettings(s) {
  try { localStorage.setItem(KEY, JSON.stringify(s)); } catch (_) {}
}

const settings = loadSettings();
const ui = new UI();
const input = new InputManager(document.getElementById('touch'));
const canvas = document.getElementById('gl');

let game;
try {
  game = new Game(canvas, input, ui, settings);
} catch (err) {
  document.getElementById('boot').innerHTML =
    `<div style="padding:30px;text-align:center;line-height:1.8">
       <b style="font-size:20px">3D表示を開始できませんでした</b><br>
       <span style="opacity:.7;font-size:13px">WebGL が使えない環境の可能性があります。<br>Safari の設定 &gt; 詳細 &gt; WebGL を確認してください。</span>
       <div style="opacity:.4;font-size:11px;margin-top:14px">${String(err && err.message || err)}</div>
     </div>`;
  throw err;
}

// ---------------- 設定UIの初期化 ----------------
function setSeg(id, value) {
  document.querySelectorAll(`#${id} button`).forEach((b) => {
    b.classList.toggle('on', b.dataset.v === String(value));
  });
}
function bindSeg(id, apply) {
  document.querySelectorAll(`#${id} button`).forEach((b) => {
    b.addEventListener('click', () => {
      audio.ui();
      setSeg(id, b.dataset.v);
      apply(b.dataset.v);
      saveSettings(settings);
    });
  });
}
bindSeg('segDiff', (v) => { settings.difficulty = v; });
bindSeg('segTime', (v) => { settings.matchTime = parseInt(v, 10); });
bindSeg('segShake', (v) => { settings.shake = parseInt(v, 10); });
bindSeg('segQual', (v) => { settings.quality = v; game.setQuality(v); });
setSeg('segDiff', settings.difficulty);
setSeg('segTime', settings.matchTime);
setSeg('segShake', settings.shake);
setSeg('segQual', settings.quality);

const volMusic = document.getElementById('volMusic');
const volSfx = document.getElementById('volSfx');
volMusic.value = settings.music;
volSfx.value = settings.sfx;
volMusic.addEventListener('input', () => { settings.music = +volMusic.value; audio.setMusicVol(settings.music / 100); });
volMusic.addEventListener('change', () => saveSettings(settings));
volSfx.addEventListener('input', () => { settings.sfx = +volSfx.value; audio.setSfxVol(settings.sfx / 100); });
volSfx.addEventListener('change', () => { saveSettings(settings); audio.ui(); });

// ---------------- 画面遷移 ----------------
function go(where) {
  switch (where) {
    case 'cpu':
      audio.start(); ui.hideAll(); game.startMatch('cpu'); firstHint(); break;
    case 'local':
      audio.start(); ui.hideAll(); game.startMatch('local'); firstHint(); break;
    case 'howto': audio.ui(); ui.show('howto'); break;
    case 'settings': audio.ui(); ui.show('settings'); break;
    case 'title':
      audio.uiBack(); ui.show('title'); game.enterTitle(); ui.setTouchVisible(false); break;
    case 'resume': audio.ui(); ui.hideAll(); ui.setTouchVisible(true); game.resume(); break;
    case 'restart': audio.start(); ui.hideAll(); game.startMatch(game.mode); break;
    case 'quit': audio.uiBack(); ui.show('title'); game.enterTitle(); ui.setTouchVisible(false); break;
    case 'rematch': audio.start(); ui.hideAll(); game.startMatch(game.mode); break;
  }
}

// 初回だけ操作のヒントを出す
function firstHint() {
  try {
    if (localStorage.getItem('prismrush.played')) return;
    localStorage.setItem('prismrush.played', '1');
  } catch (_) {}
  setTimeout(() => {
    if (game.phase !== 'play') return;
    ui.say('スティックで移動', '✦ でまわりを塗る', '#1fd8ff', 2.6);
  }, 1800);
  setTimeout(() => {
    if (game.phase !== 'play') return;
    ui.say('時間切れのとき', 'エリアが多い方の勝ち', '#ffd23d', 2.6);
  }, 5200);
}

document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-go]');
  if (b) { go(b.dataset.go); }
});
document.getElementById('pausebtn').addEventListener('click', () => {
  if (game.phase === 'play') { audio.ui(); game.pause(); ui.show('pause'); ui.setTouchVisible(false); }
});

// ---------------- オーディオ解錠 (iOSはユーザー操作が必須) ----------------
function unlock() {
  audio.unlock();
  audio.setMusicVol(settings.music / 100);
  audio.setSfxVol(settings.sfx / 100);
  const m = audio.mode;
  audio.mode = 'off';
  audio.setMode(m === 'off' ? 'menu' : m);
}
window.addEventListener('pointerdown', unlock, { once: true });
window.addEventListener('touchstart', unlock, { once: true });
window.addEventListener('keydown', unlock, { once: true });

// ---------------- 向き / リサイズ ----------------
let portrait = false;
function checkOrientation() {
  const p = window.innerHeight > window.innerWidth * 1.02;
  if (p !== portrait) {
    portrait = p;
    ui.rotate.classList.toggle('off', !p);
    if (p && game.phase === 'play') { game.pause(); ui.show('pause'); ui.setTouchVisible(false); }
  }
}
function onResize() {
  game.resize();
  checkOrientation();
}
window.addEventListener('resize', onResize);
window.addEventListener('orientationchange', () => setTimeout(onResize, 250));
if (window.visualViewport) window.visualViewport.addEventListener('resize', onResize);

document.addEventListener('visibilitychange', () => {
  if (document.hidden && game.phase === 'play') {
    game.pause(); ui.show('pause'); ui.setTouchVisible(false);
  }
});

// ジェスチャによる拡大縮小を抑止
['gesturestart', 'gesturechange', 'gestureend'].forEach((n) =>
  document.addEventListener(n, (e) => e.preventDefault(), { passive: false }));
document.addEventListener('dblclick', (e) => e.preventDefault(), { passive: false });
document.addEventListener('contextmenu', (e) => e.preventDefault());

// ---------------- インストール案内 ----------------
(function installHint() {
  const el = document.getElementById('installhint');
  const standalone = window.navigator.standalone === true
    || window.matchMedia('(display-mode: standalone)').matches;
  const iOS = /iPad|iPhone|iPod/.test(navigator.userAgent)
    || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  if (standalone) el.textContent = 'PRISM RUSH  v1.0';
  else if (iOS) el.innerHTML = '共有ボタン &#x2934; →「ホーム画面に追加」でアプリとして遊べます';
  else el.textContent = 'PRISM RUSH  v1.0';
})();

// ---------------- メインループ ----------------
let last = performance.now();
let booted = false;
function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  if (!portrait) {
    game.update(dt);
    game.render();
  }
  if (!booted) { booted = true; ui.bootDone(); }
  requestAnimationFrame(frame);
}

game.enterTitle();
ui.show('title');
ui.setTouchVisible(false);
checkOrientation();
requestAnimationFrame(frame);

// デバッグ用
window.__prism = { game, ui, input, settings, audio };
