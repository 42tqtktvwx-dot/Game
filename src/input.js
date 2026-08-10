// ============================================================
//  INPUT  -  フローティング仮想スティック + 3ボタン
//  1P用 / 2P用 のレイアウトを CSS クラスで切り替える
// ============================================================

const KEYMAP = {
  1: { up: 'KeyW', down: 'KeyS', left: 'KeyA', right: 'KeyD', atk: 'KeyJ', dash: 'KeyK', shield: 'KeyL' },
  2: { up: 'ArrowUp', down: 'ArrowDown', left: 'ArrowLeft', right: 'ArrowRight', atk: 'Numpad1', dash: 'Numpad2', shield: 'Numpad3' },
};

export class Pad {
  constructor(id, root) {
    this.id = id;
    this.mx = 0; this.my = 0;         // 移動ベクトル (-1..1)
    this.atkQueued = false;
    this.dashQueued = false;
    this.shieldHeld = false;
    this.stickActive = false;

    const el = document.createElement('div');
    el.className = `pad pad-p${id}`;
    el.innerHTML = `
      <div class="stickzone"></div>
      <div class="stick"><div class="ring"></div><div class="knob"></div></div>
      <div class="btncluster">
        <button class="btn btn-shield" aria-label="GUARD"><span class="ic">⛨</span></button>
        <button class="btn btn-dash" aria-label="DASH"><span class="ic">»</span><i class="cd"></i></button>
        <button class="btn btn-atk" aria-label="ATTACK"><span class="ic">✦</span><i class="cd"></i></button>
      </div>`;
    root.appendChild(el);

    this.el = el;
    this.zone = el.querySelector('.stickzone');
    this.stick = el.querySelector('.stick');
    this.knob = el.querySelector('.knob');
    this.btnAtk = el.querySelector('.btn-atk');
    this.btnDash = el.querySelector('.btn-dash');
    this.btnShield = el.querySelector('.btn-shield');
    this.cdAtk = this.btnAtk.querySelector('.cd');
    this.cdDash = this.btnDash.querySelector('.cd');

    this._pid = null;
    this._ox = 0; this._oy = 0;
    this._bind();
  }

  _bind() {
    const R = 54; // スティック最大移動半径(px)

    const down = (e) => {
      if (this._pid !== null) return;
      this._pid = e.pointerId;
      this._ox = e.clientX; this._oy = e.clientY;
      this.stickActive = true;
      this.stick.style.left = `${this._ox}px`;
      this.stick.style.top = `${this._oy}px`;
      this.stick.classList.add('on');
      this.knob.style.transform = 'translate(-50%,-50%)';
      try { this.zone.setPointerCapture(e.pointerId); } catch (_) {}
      e.preventDefault();
    };
    const move = (e) => {
      if (e.pointerId !== this._pid) return;
      let dx = e.clientX - this._ox;
      let dy = e.clientY - this._oy;
      const d = Math.hypot(dx, dy);
      if (d > R * 1.9) { // 指がずれすぎたら原点を追従させる
        const k = (d - R * 1.9) / d;
        this._ox += dx * k; this._oy += dy * k;
        this.stick.style.left = `${this._ox}px`;
        this.stick.style.top = `${this._oy}px`;
        dx = e.clientX - this._ox; dy = e.clientY - this._oy;
      }
      const dd = Math.hypot(dx, dy);
      const cl = dd > R ? R / dd : 1;
      const kx = dx * cl, ky = dy * cl;
      this.knob.style.transform = `translate(calc(-50% + ${kx}px), calc(-50% + ${ky}px))`;
      const dead = 8;
      if (dd < dead) { this.mx = 0; this.my = 0; }
      else {
        const m = Math.min(1, (dd - dead) / (R - dead));
        this.mx = (dx / dd) * m; this.my = (dy / dd) * m;
      }
      e.preventDefault();
    };
    const up = (e) => {
      if (e.pointerId !== this._pid) return;
      this._pid = null;
      this.mx = 0; this.my = 0;
      this.stickActive = false;
      this.stick.classList.remove('on');
    };

    this.zone.addEventListener('pointerdown', down);
    this.zone.addEventListener('pointermove', move);
    this.zone.addEventListener('pointerup', up);
    this.zone.addEventListener('pointercancel', up);
    this.zone.addEventListener('lostpointercapture', up);

    const hookTap = (btn, fn) => {
      btn.addEventListener('pointerdown', (e) => {
        btn.classList.add('down'); fn(true);
        try { btn.setPointerCapture(e.pointerId); } catch (_) {}
        e.preventDefault(); e.stopPropagation();
      });
      const rel = (e) => { btn.classList.remove('down'); fn(false); if (e) e.preventDefault(); };
      btn.addEventListener('pointerup', rel);
      btn.addEventListener('pointercancel', rel);
      btn.addEventListener('lostpointercapture', rel);
    };
    hookTap(this.btnAtk, (on) => { if (on) this.atkQueued = true; });
    hookTap(this.btnDash, (on) => { if (on) this.dashQueued = true; });
    hookTap(this.btnShield, (on) => { this.shieldHeld = on; });
  }

  // キーボード状態を反映(PCでの動作確認用)
  applyKeys(keys) {
    const k = KEYMAP[this.id];
    if (!k) return;
    if (this._pid === null) {
      let x = 0, y = 0;
      if (keys.has(k.left)) x -= 1;
      if (keys.has(k.right)) x += 1;
      if (keys.has(k.up)) y -= 1;
      if (keys.has(k.down)) y += 1;
      const d = Math.hypot(x, y);
      if (d > 0) { this.mx = x / d; this.my = y / d; }
      else if (!this.stickActive) { this.mx = 0; this.my = 0; }
    }
    this.shieldHeld = this.shieldHeld || keys.has(k.shield);
  }

  onKeyDown(code) {
    const k = KEYMAP[this.id];
    if (!k) return;
    if (code === k.atk) this.atkQueued = true;
    if (code === k.dash) this.dashQueued = true;
  }

  consumeAtk() { const v = this.atkQueued; this.atkQueued = false; return v; }
  consumeDash() { const v = this.dashQueued; this.dashQueued = false; return v; }

  // クールダウンの視覚表示 (0=使用可 / 1=最大待ち)
  setCooldowns(atk01, dash01, energy01, od) {
    this.cdAtk.style.height = `${Math.round(atk01 * 100)}%`;
    this.cdDash.style.height = `${Math.round(dash01 * 100)}%`;
    this.btnDash.classList.toggle('ready', dash01 <= 0.001);
    this.btnAtk.classList.toggle('od', !!od);
  }
  setShieldGauge(v01, broken) {
    this.btnShield.style.setProperty('--g', `${Math.round(v01 * 100)}%`);
    this.btnShield.classList.toggle('empty', broken);
  }

  reset() {
    this.mx = 0; this.my = 0;
    this.atkQueued = false; this.dashQueued = false; this.shieldHeld = false;
    this._pid = null; this.stickActive = false;
    this.stick.classList.remove('on');
  }
  show(v) { this.el.style.display = v ? '' : 'none'; }
  setColor(css) { this.el.style.setProperty('--pc', css); }
}

export class InputManager {
  constructor(root) {
    this.root = root;
    this.pads = { 1: new Pad(1, root), 2: new Pad(2, root) };
    this.keys = new Set();
    window.addEventListener('keydown', (e) => {
      if (e.repeat) return;
      this.keys.add(e.code);
      this.pads[1].onKeyDown(e.code);
      this.pads[2].onKeyDown(e.code);
    });
    window.addEventListener('keyup', (e) => this.keys.delete(e.code));
    window.addEventListener('blur', () => { this.keys.clear(); this.pads[1].reset(); this.pads[2].reset(); });
  }

  setMode(mode) { // '1p' | '2p' | 'none'
    this.root.classList.toggle('mode-1p', mode === '1p');
    this.root.classList.toggle('mode-2p', mode === '2p');
    this.root.style.display = mode === 'none' ? 'none' : '';
    this.pads[1].show(mode !== 'none');
    this.pads[2].show(mode === '2p');
    this.pads[1].reset(); this.pads[2].reset();
  }

  update() {
    this.pads[1].applyKeys(this.keys);
    this.pads[2].applyKeys(this.keys);
  }
}
