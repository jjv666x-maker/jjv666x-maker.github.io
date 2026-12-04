import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const TOGGLE_SRC = fs.readFileSync(path.join(ROOT, 'madar', 'owner-toggle.js'), 'utf8');
const INDEX = fs.readFileSync(path.join(ROOT, 'madar', 'index.html'), 'utf8');
const SW = fs.readFileSync(path.join(ROOT, 'service-worker.js'), 'utf8');
const APP = fs.readFileSync(path.join(ROOT, 'madar', 'madar-app.js'), 'utf8');

function makeEnv({ withLogout = true, storedMode = null, outsideBtn = null, insideProfileBtn = null, insideToolsBtn = null } = {}) {
  const all = [];
  class FakeClassList {
    constructor(el) { this.el = el; }
    add(c) { this.el._cls.add(c); }
    contains(c) { return this.el._cls.has(c); }
  }
  class FakeEl {
    constructor(tag) {
      this.tagName = tag.toUpperCase(); this.children = []; this.parent = null;
      this._cls = new Set(); this._attrs = {}; this._listeners = {};
      this.textContent = ''; this.dataset = {}; this.style = {};
      this.classList = new FakeClassList(this);
      this._ownText = '';
    }
    get className() { return [...this._cls].join(' '); }
    set className(v) { this._cls = new Set(String(v || '').split(/\s+/).filter(Boolean)); }
    get id() { return this._attrs.id || ''; }
    set id(v) { this._attrs.id = v; }
    set type(v) { this._attrs.type = v; }
    get type() { return this._attrs.type; }
    setAttribute(k, v) { this._attrs[k] = String(v); }
    getAttribute(k) { return this._attrs[k] ?? null; }
    addEventListener(t, fn) { (this._listeners[t] ||= []).push(fn); }
    _fire(t) { for (const fn of (this._listeners[t] || [])) fn({}); }
    appendChild(c) { c.remove(); c.parent = this; this.children.push(c); all.push(c); return c; }
    after(sib) {
      if (!this.parent) return;
      const i = this.parent.children.indexOf(this);
      this.parent.children.splice(i + 1, 0, sib);
      sib.parent = this.parent; all.push(sib);
    }
    remove() { if (this.parent) { const i = this.parent.children.indexOf(this); if (i >= 0) this.parent.children.splice(i, 1); this.parent = null; } }
    get nextSibling() { if (!this.parent) return null; const i = this.parent.children.indexOf(this); return this.parent.children[i + 1] || null; }
    closest(sel) {
      let el = this;
      while (el) {
        if (sel.startsWith('#') && el.id === sel.slice(1)) return el;
        if (sel === 'main.profile-scope' && el.tagName === 'MAIN' && el.className.includes('profile-scope')) return el;
        el = el.parent;
      }
      return null;
    }
    _matches(sel) {
      if (sel === 'button') return this.tagName === 'BUTTON';
      if (sel.startsWith('button[aria-label=') && this.tagName === 'BUTTON') {
        const label = sel.match(/"([^"]+)"/)?.[1];
        return this.getAttribute('aria-label') === label;
      }
      if (sel === 'main.profile-scope') return this.tagName === 'MAIN' && this.className.includes('profile-scope');
      if (sel.startsWith('#')) return this.id === sel.slice(1);
      return false;
    }
  }
  const store = {};
  if (storedMode) store['madar_view_mode'] = storedMode;
  const localStorage = {
    getItem: (k) => (k in store ? store[k] : null),
    setItem: (k, v) => { store[k] = String(v); },
  };
  const html = new FakeEl('html'); const head = new FakeEl('head'); const body = new FakeEl('body');
  html.appendChild(head); html.appendChild(body);
  const doc = {
    documentElement: html, head, body, readyState: 'complete',
    createElement: (t) => { const el = new FakeEl(t); return el; },
    getElementById: (id) => all.find((e) => e.id === id) || (id === 'root' ? null : null),
    querySelector: (sel) => all.find((e) => e._matches(sel)) || null,
    querySelectorAll: (sel) => all.filter((e) => e._matches(sel)),
    addEventListener: () => {},
  };
  const main = new FakeEl('main'); main.className = 'profile-scope px-3 pt-3 pb-[100px] bg-[#F6F7FB]';
  body.appendChild(main);
  const wrap = new FakeEl('div'); wrap.className = 'space-y-3'; main.appendChild(wrap);
  let logout = null;
  if (withLogout) {
    logout = new FakeEl('button');
    logout.setAttribute('aria-label', 'تسجيل خروج المدير');
    logout.className = 'w-full min-h-[48px] rounded-2xl bg-[#FFF1F2] border-2 border-[#F4C4C8] px-4 text-[#B4232D] font-black flex items-center justify-center gap-2 shadow-sm';
    logout.textContent = 'تسجيل خروج المدير';
    wrap.appendChild(logout);
    const prof = new FakeEl('div'); prof.id = 'madar-manager-profile'; wrap.appendChild(prof);
  }
  const addBtn = (text, { inside = null } = {}) => {
    const b = new FakeEl('button'); b.textContent = text;
    if (inside === 'profile') {
      const p = all.find((e) => e.id === 'madar-manager-profile');
      if (p) p.appendChild(b);
    } else if (inside === 'tools') {
      let t = all.find((e) => e.id === 'madar-manager-tools');
      if (!t) { t = new FakeEl('section'); t.id = 'madar-manager-tools'; main.appendChild(t); }
      t.appendChild(b);
    } else {
      body.appendChild(b);
    }
    return b;
  };
  if (outsideBtn) addBtn(outsideBtn);
  if (insideProfileBtn) addBtn(insideProfileBtn, { inside: 'profile' });
  if (insideToolsBtn) addBtn(insideToolsBtn, { inside: 'tools' });
  const sandbox = { document: doc, localStorage, MutationObserver: class { constructor(cb) {} observe() {} }, console };
  sandbox.window = sandbox; sandbox.globalThis = sandbox;
  sandbox.module = { exports: {} }; sandbox.exports = sandbox.module.exports;
  vm.createContext(sandbox);
  vm.runInContext(TOGGLE_SRC, sandbox, { filename: 'owner-toggle.js' });
  return { sandbox, doc, localStorage, store, logout, all };
}

test('hidden without owner even with tampered localStorage customer', () => {
  const { doc } = makeEnv({ withLogout: false, storedMode: 'customer' });
  assert.equal(doc.getElementById('madar-view-toggle'), null);
  assert.equal(doc.body.dataset.madarView, 'customer'); // flag still set, but no visible toggle
});

test('shown with owner immediately after logout, same pill classes', () => {
  const { doc, logout } = makeEnv({ withLogout: true });
  const btn = doc.getElementById('madar-view-toggle');
  assert.ok(btn, 'toggle exists');
  assert.equal(btn.parent, logout.parent);
  assert.equal(logout.nextSibling, btn);
  assert.equal(btn.className, logout.className);
  assert.equal(btn.textContent, 'تبديل إلى حساب الزبون');
});

test('click flips to customer, persists, label flips, back to owner', () => {
  const { doc, store } = makeEnv({ withLogout: true });
  const btn = doc.getElementById('madar-view-toggle');
  btn._fire('click');
  assert.equal(store['madar_view_mode'], 'customer');
  assert.equal(btn.textContent, 'تبديل إلى حساب المالك');
  assert.equal(doc.documentElement.dataset.madarView, 'customer');
  btn._fire('click');
  assert.equal(store['madar_view_mode'], 'owner');
  assert.equal(btn.textContent, 'تبديل إلى حساب الزبون');
});

test('customer hides outside controls only; profile and tools untouched', () => {
  const { doc } = makeEnv({ withLogout: true, storedMode: 'customer', outsideBtn: 'تعديل', insideProfileBtn: 'تعديل', insideToolsBtn: 'حذف' });
  const btns = doc.querySelectorAll('button').filter((b) => b.id !== 'madar-view-toggle' && b.textContent === 'تعديل');
  const outside = btns.find((b) => !b.closest('#madar-manager-profile') && !b.closest('#madar-manager-tools') && !b.closest('main.profile-scope'));
  const inside = btns.find((b) => b.closest('#madar-manager-profile'));
  assert.ok(outside.classList.contains('madar-customer-hide'), 'outside hidden class');
  assert.ok(!inside.classList.contains('madar-customer-hide'), 'profile NOT hidden');
  const toolsBtn = doc.querySelectorAll('button').find((b) => b.textContent === 'حذف');
  assert.ok(!toolsBtn.classList.contains('madar-customer-hide'), 'tools NOT hidden');
});

test('no session/auth/data side effects in toggle code', () => {
  for (const bad of ['signOut', 'auth.', 'supabase', 'fetch(', 'XMLHttpRequest', 'window.location']) {
    assert.ok(!TOGGLE_SRC.includes(bad), `toggle must not contain ${bad}`);
  }
});

test('versions bumped to v19 and script loaded by index', () => {
  assert.ok(INDEX.includes('/madar/owner-toggle.js?v=owner-toggle-v19'));
  assert.ok(INDEX.includes('/madar/madar-app.js?v=owner-toggle-v19'));
  assert.ok(SW.includes('madar-pwa-shell-v19'));
  assert.ok(!SW.includes('madar-pwa-shell-v18'));
});

test('profile bundle untouched: original logout markup still present once', () => {
  assert.equal(APP.split('تسجيل خروج المدير').length - 1, 2); // aria-label + visible text
  assert.ok(APP.includes('aria-label":"تسجيل خروج المدير"'));
  assert.ok(APP.includes('id:"madar-manager-profile"'));
});

test('regression: applyMode does not reassign identical textContent (MutationObserver loop)', () => {
  const { doc, sandbox, localStorage } = makeEnv({ withLogout: true });
  const btn = doc.getElementById('madar-view-toggle');
  let sets = 0; let val = btn.textContent;
  Object.defineProperty(btn, 'textContent', {
    configurable: true,
    get() { return val; },
    set(v) { sets++; val = String(v); },
  });
  // Simulate observer callbacks firing repeatedly with unchanged mode.
  for (let i = 0; i < 5; i++) sandbox.window.MadarOwnerToggle.applyMode('owner');
  assert.equal(sets, 0, 'identical label must not be reassigned (would retrigger childList observer forever)');
  assert.equal(btn.textContent, 'تبديل إلى حساب الزبون');
  // A real mode change must still update exactly once.
  localStorage.setItem('madar_view_mode', 'customer');
  sandbox.window.MadarOwnerToggle.applyMode('customer');
  assert.equal(sets, 1);
  assert.equal(btn.textContent, 'تبديل إلى حساب المالك');
  sandbox.window.MadarOwnerToggle.applyMode('customer');
  assert.equal(sets, 1, 'no second assignment for same label');
});
