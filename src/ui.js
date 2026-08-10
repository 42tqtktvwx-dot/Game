// ============================================================
//  UI  -  画面遷移 / HUD / 演出テキスト
// ============================================================
import { TEAM, clamp } from './const.js';

const $ = (s) => document.querySelector(s);

export class UI {
  constructor() {
    this.screens = {
      title: $('#title'), howto: $('#howto'), settings: $('#settings'),
      pause: $('#pause'), result: $('#result'),
    };
    this.hud = $('#hud');
    this.touch = $('#touch');
    this.callout = $('#callout');
    this.flash = $('#flash');
    this.vig = $('#vig');
    this.timer = $('#timer');
    this.fill1 = $('#fill1'); this.fill2 = $('#fill2');
    this.pct1 = $('#pct1'); this.pct2 = $('#pct2');
    this.coreIcons = [...document.querySelectorAll('#coreicons b')];
    this.cards = {
      1: { root: $('#card1'), name: $('#card1 .pname span'), hp: $('#card1 .hpbar i'), en: $('#card1 .enbar'), enF: $('#card1 .enbar i') },
      2: { root: $('#card2'), name: $('#card2 .pname span'), hp: $('#card2 .hpbar i'), en: $('#card2 .enbar'), enF: $('#card2 .enbar i') },
    };
    this.pauseBtn = $('#pausebtn');
    this.rotate = $('#rotate');
    this.boot = $('#boot');
    this.current = 'title';
    this._calloutT = null;
    this._flashT = null;
  }

  show(name) {
    for (const k in this.screens) this.screens[k].classList.toggle('off', k !== name);
    this.current = name;
  }
  hideAll() { for (const k in this.screens) this.screens[k].classList.add('off'); this.current = null; }

  setHudVisible(v) {
    this.hud.classList.toggle('off', !v);
    this.pauseBtn.style.display = v ? 'block' : 'none';
  }
  setTouchVisible(v) { this.touch.classList.toggle('off', !v); }

  say(text, sub, color, dur = 0.95) {
    this.callout.innerHTML = '';
    const d = document.createElement('div');
    d.className = 'msg';
    d.innerHTML = sub ? `${text}<small>${sub}</small>` : text;
    if (color) d.style.color = color;
    this.callout.appendChild(d);
    clearTimeout(this._calloutT);
    this._calloutT = setTimeout(() => { this.callout.innerHTML = ''; }, dur * 1000 + 60);
  }

  doFlash(alpha = 0.5, ms = 120, color = '#fff') {
    this.flash.style.background = color;
    this.flash.style.transition = 'none';
    this.flash.style.opacity = alpha;
    requestAnimationFrame(() => {
      this.flash.style.transition = `opacity ${ms}ms ease-out`;
      this.flash.style.opacity = 0;
    });
  }

  setFever(on) { this.vig.classList.toggle('fever', on); }

  updateHud(state) {
    const { time, score, chars, showP2 } = state;
    const m = Math.floor(Math.max(0, time) / 60);
    const s = Math.floor(Math.max(0, time) % 60);
    this.timer.textContent = `${m}:${String(s).padStart(2, '0')}`;
    this.timer.classList.toggle('warn', time <= 15);

    const tot = Math.max(1, score.s1 + score.s2 + score.neu);
    const p1 = score.s1 / tot, p2 = score.s2 / tot;
    this.fill1.style.width = `${p1 * 100}%`;
    this.fill2.style.width = `${p2 * 100}%`;
    this.pct1.textContent = `${Math.round(p1 * 100)}%`;
    this.pct2.textContent = `${Math.round(p2 * 100)}%`;

    for (let i = 0; i < this.coreIcons.length; i++) {
      const o = state.coreOwners[i] || 0;
      const el = this.coreIcons[i];
      el.classList.toggle('t1', o === 1);
      el.classList.toggle('t2', o === 2);
    }

    for (const t of [1, 2]) {
      const c = chars[t]; const card = this.cards[t];
      if (!c) continue;
      const hp = clamp(c.hp / 100, 0, 1);
      card.hp.style.width = `${hp * 100}%`;
      card.hp.classList.toggle('low', hp < 0.35);
      const en = c.od > 0 ? 1 : clamp(c.energy / 100, 0, 1);
      card.enF.style.width = `${en * 100}%`;
      card.en.classList.toggle('full', c.energy >= 100 && c.od <= 0);
      card.en.classList.toggle('od', c.od > 0);
      card.root.classList.toggle('down', c.down);
    }
    this.cards[2].name.textContent = showP2 ? 'PLAYER 2' : 'RUBI';
  }

  setNames(n1, n2) {
    this.cards[1].name.textContent = n1;
    this.cards[2].name.textContent = n2;
  }

  showResult(res) {
    const t = $('#resultTitle'), sub = $('#resultSub');
    t.className = res.kind;
    t.textContent = res.title;
    sub.textContent = res.sub;
    const b1 = $('#resultBars .p1'), b2 = $('#resultBars .p2');
    b1.querySelector('.n').textContent = res.n1;
    b2.querySelector('.n').textContent = res.n2;
    b1.querySelector('.b i').style.width = '0%';
    b2.querySelector('.b i').style.width = '0%';
    b1.querySelector('.s').textContent = '0';
    b2.querySelector('.s').textContent = '0';
    $('#resultStats').textContent = res.stats;
    this.show('result');
    setTimeout(() => {
      b1.querySelector('.b i').style.width = `${res.p1 * 100}%`;
      b2.querySelector('.b i').style.width = `${res.p2 * 100}%`;
      this._countUp(b1.querySelector('.s'), Math.round(res.p1 * 100));
      this._countUp(b2.querySelector('.s'), Math.round(res.p2 * 100));
    }, 60);
  }

  _countUp(el, target) {
    const t0 = performance.now();
    const dur = 900;
    const step = (now) => {
      const k = Math.min(1, (now - t0) / dur);
      const e = 1 - Math.pow(1 - k, 3);
      el.textContent = `${Math.round(target * e)}%`;
      if (k < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }

  bootDone() { this.boot.classList.add('gone'); setTimeout(() => this.boot.style.display = 'none', 500); }
}
