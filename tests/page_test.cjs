// Runs two copies of web/app.js in Node, each with a tiny fake DOM, joined
// through a fake live room that delays and drops presence updates. Checks
// that both copies load the ROM, see each other, start the online game and
// stay in step (equal RAM checksums at the same frames) under random input.
// Also checks the single-player page: ROM load, drawing, keys, save states.
// Usage: node page_test.cjs <web dir> <rom> [nowasm]
const fs = require('fs'), path = require('path'), vm = require('vm');
const [webDir, romFile, mode] = process.argv.slice(2);
const rom = fs.readFileSync(romFile);
let now = 0;                                   // shared virtual clock (ms)
const wait = ms => new Promise(r => setTimeout(r, ms));

/* fake live room: presence is delivered after 40-160 ms, 20% of updates lost */
const room = { members: [], queue: [], seed: 7 };
const rnd = () => (room.seed = (room.seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
function roomFor(me) {
  const self = { peer: 'p' + room.members.length, presence: {}, subs: [], name: me };
  room.members.push(self);
  const view = (m) => room.members.filter(x => x.joined).map(x => ({
    peer: x.peer, isMe: x === m, sameTab: x === m, kind: 'viewer', guest: false, presence: m.seen[x.peer] || {} }));
  self.seen = {};
  const ch = {
    async presence(patch) {
      Object.assign(self.presence, patch);
      const snap = JSON.parse(JSON.stringify(self.presence));
      for (const m of room.members) {
        if (m === self) { self.seen[self.peer] = snap; continue; }
        if (rnd() < 0.2) continue;
        room.queue.push({ at: now + 40 + rnd() * 120, fn: () => { m.seen[self.peer] = snap; notify(m); } });
      }
    },
    onPeers(fn) { self.subs.push(fn); setTimeout(() => fn({ peers: view(self), joined: [], left: [], updated: [] })); return () => {}; },
    async leave() { self.joined = false; },
  };
  function notify(m) { m.subs.forEach(f => f({ peers: view(m), joined: [], left: [], updated: [] })); }
  return {
    async join(name) { self.joined = true; self.room = name; return ch; },
    ...ch,
  };
}
function pumpRoom() {
  room.queue.sort((a, b) => a.at - b.at);
  while (room.queue.length && room.queue[0].at <= now) room.queue.shift().fn();
}

function makePage(label, withRoom) {
  const listeners = {}, els = {}, rafs = [];
  const st = { label, frames: 0, lastImg: null, listeners, els, rafs, published: [] };
  const on = (map, t, f) => (map[t] = map[t] || []).push(f);
  function el(id) {
    const ls = {}, attrs = {};
    return { id, ls, value: id === 'vol' ? '70' : id === 'delay' ? '5' : '', disabled: false, textContent: '', innerHTML: '',
      hidden: ['netRoom', 'multiOnline'].includes(id), dataset: {}, width: 256, height: 224, files: [], className: '',
      classList: { add() {}, remove() {}, toggle() {} }, setAttribute: (k, v) => { attrs[k] = String(v); }, getAttribute: k => attrs[k],
      addEventListener: (t, f) => on(ls, t, f), click() {}, focus() {}, closest: () => null,
      getContext: () => ({ putImageData: img => { st.lastImg = img; st.frames++; }, drawImage() {} }),
      toDataURL: () => 'data:image/png;base64,AA', requestFullscreen: () => Promise.resolve(), appendChild() {} };
  }
  const g = {
    console, setTimeout, clearTimeout, setInterval: () => 0, Math, JSON, Promise, Map, Set, Date, Array, Object, String, Number,
    Uint8Array, Uint8ClampedArray, Float32Array, Error, RegExp,
    WebAssembly: mode === 'nowasm' ? undefined : WebAssembly,
    crypto: globalThis.crypto, navigator: { getGamepads: () => [], clipboard: { writeText: async () => {} } },
    performance: { now: () => now },
    localStorage: { _m: {}, getItem(k) { return this._m[k] || null; }, setItem(k, v) { this._m[k] = v; } },
    ImageData: class { constructor(d, w, h) { this.data = d; this.width = w; this.height = h; } },
    indexedDB: { open() { const r = {}; setTimeout(() => { r.error = new Error('no idb'); r.onerror && r.onerror(); }); return r; } },
    fetch: async f => { const b = fs.readFileSync(path.join(webDir, String(f))); return { ok: true, text: async () => b.toString('utf8'), arrayBuffer: async () => b.buffer.slice(b.byteOffset, b.byteOffset + b.length) }; },
    requestAnimationFrame: f => rafs.push(f),
    addEventListener: (t, f) => on(listeners, t, f),
    document: {
      hidden: false, fullscreenElement: null,
      getElementById: id => els[id] || (els[id] = el(id)),
      querySelectorAll: () => [],
      addEventListener() {},
      createElement: () => el('x'),
      body: { appendChild(s) {
        setTimeout(() => {
          try {
            vm.runInContext(fs.readFileSync(path.join(webDir, s.src), 'utf8') + '\n;globalThis.SnesCore = SnesCore;', ctx);
            s.onload();
          } catch (e) { s.onerror(e); }
        });
      } }
    }
  };
  g.window = g; g.globalThis = g;
  if (withRoom) {
    const ns = roomFor(label);
    const orig = ns.presence;
    const wrap = ch => { const p = ch.presence; ch.presence = async patch => { if (patch.np && patch.np.ck) st.published.push(patch.np.ck); return p(patch); }; return ch; };
    const j = ns.join; ns.join = async n => wrap(await j(n));
    g.claude = { use: async name => name === 'room' ? ns : null };
  }
  const ctx = vm.createContext(g);
  vm.runInContext(fs.readFileSync(path.join(webDir, 'app.js'), 'utf8'), ctx);
  st.$ = id => g.document.getElementById(id);
  st.key = (type, code) => (listeners[type] || []).forEach(f => f({ code, preventDefault() {}, target: { closest: () => null } }));
  st.click = id => st.$(id).ls.click[0]({});
  st.loadRom = () => { st.$('file').files = [{ name: 'test.sfc', arrayBuffer: async () => rom.buffer.slice(rom.byteOffset, rom.byteOffset + rom.length) }]; st.$('file').ls.change[0]({ target: st.$('file') }); };
  st.center = () => { const d = st.lastImg.data, w = st.lastImg.width, h = st.lastImg.height, o = ((h >> 1) * w + (w >> 1)) * 4; return [d[o], d[o + 1], d[o + 2]]; };
  return st;
}
async function step(pages, n) {
  for (let i = 0; i < n; i++) {
    now += 1000 / 60; pumpRoom();
    for (const p of pages) p.rafs.splice(0).forEach(fn => fn(now));
    await wait(0);
  }
}
let fail = 0;
const check = (ok, msg) => { console.log((ok ? 'ok   ' : 'FAIL ') + msg); if (!ok) fail++; };

(async () => {
  /* single player */
  const s = makePage('solo', false);
  await wait(1500);
  check(/Listo/.test(s.$('coreNote').textContent), 'core started: ' + s.$('coreNote').textContent);
  s.loadRom(); await wait(400);
  await step([s], 30);
  check(s.$('gameName').textContent === 'test' && s.frames > 20, `game loaded and drawn (${s.frames} frames)`);
  check(s.center()[0] > 200 && s.center()[1] < 50, 'red screen at rest');
  s.key('keydown', 'KeyX'); await step([s], 4);
  check(s.center()[1] > 200, 'green while player 1 holds A (X key)');
  s.key('keyup', 'KeyX'); s.key('keydown', 'KeyN'); await step([s], 4);
  check(s.center()[1] > 200, 'green while player 2 holds A (N key)');
  s.key('keyup', 'KeyN'); await step([s], 4);
  check(s.center()[0] > 200 && s.center()[1] < 50, 'red again after release');
  s.key('keydown', 'F2'); await wait(100);
  check(/ranura 1/i.test(s.$('toast').textContent), 'F2 saves: ' + s.$('toast').textContent);
  s.key('keydown', 'F4'); await wait(100);
  check(/cargada/.test(s.$('toast').textContent), 'F4 loads: ' + s.$('toast').textContent);
  check(/Ranura 1/.test(s.$('slots').innerHTML) && /<img/.test(s.$('slots').innerHTML), 'slot tile shows a picture');
  check(/test/.test(s.$('library').innerHTML), 'game listed in the library');

  /* online */
  const a = makePage('host', true), b = makePage('guest', true);
  await wait(1800);
  check(!a.$('hostBtn').disabled && !b.$('joinBtn').disabled, 'online buttons enabled when the room exists');
  a.loadRom(); b.loadRom(); await wait(400);
  a.$('netName').value = 'Ana'; b.$('netName').value = 'Beto';
  a.click('hostBtn'); await wait(50);
  const code = a.$('roomCode').textContent;
  check(/^[A-Z0-9]{5}$/.test(code), 'room code ' + code);
  b.$('joinCode').value = code.toLowerCase(); b.click('joinBtn'); await wait(50);
  await step([a, b], 40);
  check(/Beto/.test(a.$('netPlayers').innerHTML) && /Mismo juego/.test(a.$('netPlayers').innerHTML), 'host sees the guest with the same game');
  check(!a.$('startNet').disabled, 'host can start');
  a.click('startNet');
  const keys = ['KeyX', 'KeyZ', 'ArrowUp', 'ArrowLeft', 'Enter', 'KeyQ'];
  let greenA = 0;
  for (let i = 0; i < 1500; i++) {
    for (const p of [a, b]) if (rnd() < 0.08) p.key(rnd() < 0.5 ? 'keydown' : 'keyup', keys[Math.floor(rnd() * keys.length)]);
    await step([a, b], 1);
    if (a.lastImg && a.center()[1] > 200) greenA++;
  }
  for (const p of [a, b]) for (const k of keys) p.key('keyup', k);
  await step([a, b], 60);
  const ha = new Map(a.published.map(c => [c[0], c[1]])), hb = new Map(b.published.map(c => [c[0], c[1]]));
  let same = 0, diff = 0;
  for (const [f, h] of ha) if (hb.has(f)) (hb.get(f) === h ? same++ : diff++);
  const fa = Math.max(...ha.keys()), fb = Math.max(...hb.keys());
  check(same >= 8 && diff === 0, `RAM checksums match at ${same} shared checkpoints, ${diff} differ (last frames ${fa}, ${fb})`);
  check(!/desincroniz/.test(a.$('netBadge').textContent + b.$('netBadge').textContent), 'no desync warning: ' + a.$('netBadge').textContent + ' / ' + b.$('netBadge').textContent);
  check(greenA > 50, `inputs reached the game (${greenA} green frames on the host)`);
  /* guest disappears: host carries on alone */
  const gm = room.members.find(m => m.name === 'guest'); gm.joined = false;
  for (const m of room.members) m.subs.forEach(f => f({ peers: [], joined: [], left: [], updated: [] }));
  const before = a.frames; now += 7000; await step([a], 30);
  check(/Sigues jugando solo/.test(a.$('toast').textContent) && a.frames > before, 'host keeps playing when the guest leaves');
  check(!!s.$('netAvail').textContent, 'without the room, online play says it is unavailable');
  console.log(fail ? `${fail} check(s) failed` : 'all checks passed');
  process.exit(fail ? 1 : 0);
})();
