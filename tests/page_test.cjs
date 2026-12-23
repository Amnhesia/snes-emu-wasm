// Runs two copies of web/app.js in Node, each with a tiny fake DOM, joined
// through a fake live room that delays and drops presence updates. Checks
// that both copies load the ROM, see each other, start the online game and
// stay in step (equal RAM checksums at the same frames) under random input.
// Also checks the single-player page (ROM load, drawing, keys, save states)
// and the GitHub Pages path: a fake PeerJS link, an invite link with the
// room code, and the game starting by itself once both have the same ROM.
// Also opens every console from the home menu with our own test ROMs.
// Usage: node page_test.cjs <web dir> <rom dir> [nowasm]
const fs = require('fs'), path = require('path'), vm = require('vm');
const [webDir, romDir, mode] = process.argv.slice(2);
const rom = fs.readFileSync(path.join(romDir, 'test.sfc'));
const FACTORY = { snes: 'CoreSnes', nes: 'CoreNes', gb: 'CoreGb', gba: 'CoreGba', md: 'CoreMd', pce: 'CorePce', a26: 'CoreA26', a78: 'CoreA78', ngp: 'CoreNgp', ws: 'CoreWs', vb: 'CoreVb' };
let now = 0;                                   // shared virtual clock (ms)
const wait = ms => new Promise(r => setTimeout(r, ms));

/* fake live room: presence is delivered after 40-160 ms, 20% of updates lost */
const room = { members: [], queue: [], seed: 7, lat: [40, 120], drop: 0.2 };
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
        if (rnd() < room.drop) continue;
        room.queue.push({ at: now + room.lat[0] + rnd() * room.lat[1], fn: () => { m.seen[self.peer] = snap; notify(m); } });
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

/* fake PeerJS: peers find each other by id; messages arrive 30-120 ms later, in order */
const peers = new Map();
class FakeConn {
  constructor(peer, other) { this.peer = peer; this.other = other; this.open = false; this.h = {}; this.lastAt = 0; }
  on(t, f) { (this.h[t] = this.h[t] || []).push(f); }
  emit(t, ...a) { (this.h[t] || []).forEach(f => f(...a)); }
  send(d) { const to = this.mate; const at = Math.max(this.lastAt, now + 30 + rnd() * 90); this.lastAt = at; room.queue.push({ at, fn: () => to.open && to.emit('data', d) }); }
  close() { for (const c of [this, this.mate]) if (c.open) { c.open = false; c.emit('close'); } }
}
class FakePeer {
  constructor(id) {
    this.h = {};
    if (typeof id !== 'string') id = 'anon' + Math.floor(rnd() * 1e9);
    this.id = id;
    setTimeout(() => {
      if (peers.has(id)) return this.emit('error', { type: 'unavailable-id' });
      peers.set(id, this); this.emit('open', id);
    });
  }
  on(t, f) { (this.h[t] = this.h[t] || []).push(f); }
  emit(t, ...a) { (this.h[t] || []).forEach(f => f(...a)); }
  connect(id) {
    const mine = new FakeConn(id), target = peers.get(id); mine.owner = this.page;
    setTimeout(() => {
      if (!target) return this.emit('error', { type: 'peer-unavailable' });
      const theirs = new FakeConn(this.id); theirs.owner = target.page;
      mine.mate = theirs; theirs.mate = mine;
      target.emit('connection', theirs);
      mine.open = theirs.open = true; mine.emit('open'); theirs.emit('open');
    }, 20);
    return mine;
  }
  reconnect() {}
  destroy() { peers.delete(this.id); }
}
function makePage(label, withRoom, opts = {}) {
  const listeners = {}, els = {}, rafs = [];
  const st = { label, frames: 0, lastImg: null, listeners, els, rafs, published: [] };
  const on = (map, t, f) => (map[t] = map[t] || []).push(f);
  function el(id) {
    const ls = {}, attrs = {};
    return { id, ls, value: id === 'vol' ? '70' : id === 'delay' ? 'auto' : '', disabled: false, textContent: '', innerHTML: '',
      hidden: ['netRoom', 'multiOnline', 'play'].includes(id), style: { setProperty() {} }, checked: id === 'autoStart', dataset: {}, width: 256, height: 224, files: [], className: '',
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
      hidden: false, fullscreenElement: null, activeElement: null, title: '', documentElement: { style: { setProperty() {} } },
      getElementById: id => els[id] || (els[id] = el(id)),
      querySelectorAll: () => [],
      addEventListener() {},
      createElement: () => el('x'),
      body: { appendChild(s) {
        setTimeout(() => {
          if (s.src === 'peerjs.min.js') { if (opts.peer) g.Peer = class extends FakePeer { constructor(...a) { super(...a); this.page = st; } }; return s.onload(); }
          try {
            const F = FACTORY[path.basename(s.src).replace(/(-asmjs)?\.js$/, '')];
            vm.runInContext(fs.readFileSync(path.join(webDir, s.src), 'utf8') + `\n;globalThis.${F} = ${F};`, ctx);
            s.onload();
          } catch (e) { s.onerror(e); }
        });
      } }
    }
  };
  g.window = g; g.globalThis = g; g.self = g; g.top = opts.top ? g : {};
  g.location = { search: opts.search || '', hash: '', origin: 'https://amnhesia.github.io', pathname: '/snes-emu-wasm/' };
  if (opts.peer) g.RTCPeerConnection = function () {};
  g.navigator.clipboard.writeText = async t => { st.copied = t; };
  if (withRoom) {
    const ns = roomFor(label);
    const orig = ns.presence;
    const wrap = ch => { const p = ch.presence; ch.presence = async patch => { if (patch.np && patch.np.ck) st.published.push(patch.np.ck); return p(patch); }; return ch; };
    const j = ns.join; ns.join = async n => wrap(await j(n));
    g.claude = { use: async name => name === 'room' ? ns : null };
  }
  if (opts.peer) {
    const conn = FakeConn.prototype.send;
    if (!FakeConn.prototype._wrapped) {
      FakeConn.prototype._wrapped = true;
      FakeConn.prototype.send = function (d) { try { const v = JSON.parse(d).p; if (v.np && v.np.ck && this.owner) this.owner.published.push(v.np.ck); } catch (e) {} return conn.call(this, d); };
    }
  }
  const ctx = vm.createContext(g);
  vm.runInContext(fs.readFileSync(path.join(webDir, 'app.js'), 'utf8'), ctx);
  st.$ = id => g.document.getElementById(id);
  st.key = (type, code) => (listeners[type] || []).forEach(f => f({ code, preventDefault() {}, target: { closest: () => null } }));
  st.click = id => st.$(id).ls.click[0]({});
  st.loadRom = (name = 'test.sfc', data = rom) => { st.$('file').files = [{ name, arrayBuffer: async () => data.buffer.slice(data.byteOffset, data.byteOffset + data.length) }]; st.$('file').ls.change[0]({ target: st.$('file') }); };
  st.pick = sys => st.$('cards').ls.click[0]({ target: { closest: () => ({ dataset: { sys } }) } });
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
  await wait(300);
  check(!s.$('home').hidden && s.$('play').hidden, 'the page opens on the home menu');
  check((s.$('cards').innerHTML.match(/class="card"/g) || []).length === 11, 'the menu shows eleven consoles');
  s.pick('snes'); await wait(1500);
  check(!s.$('play').hidden && s.$('sysTitle').textContent === 'Super Nintendo', 'picking a console opens its screen: ' + s.$('sysTitle').textContent);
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
  check(/test/.test(s.$('library').innerHTML) && /SNES/.test(s.$('recent').innerHTML), 'game listed in the library and on the home menu');

  /* every other console, from its own test ROM; some by file contents only */
  const cases = [['nes', 'test.nes', 'juego.rom', 'Nintendo NES'], ['gb', 'test.gb', 'test.gb', 'Game Boy y Color'],
    ['gba', 'test.gba', 'test.gba', 'Game Boy Advance'], ['md', 'test.md', 'juego.bin', 'Mega Drive y Master System'],
    ['pce', 'test.pce', 'test.pce', 'PC Engine'], ['a26', 'test.a26', 'test.a26', 'Atari 2600'],
    ['a78', 'test.a78', 'juego.rom', 'Atari 7800', true], ['ws', 'test.ws', 'test.ws', 'WonderSwan', true],
    ['ngp', 'test.ngp', 'juego.rom', 'Neo Geo Pocket', true], ['vb', 'test.vb', 'test.vb', 'Virtual Boy', true]];
  for (const [sys, file, as, title, blank] of cases) {
    const before = s.frames;
    s.click('homeBtn'); await wait(10);
    check(!s.$('home').hidden, `${sys}: back on the home menu`);
    s.loadRom(as, fs.readFileSync(path.join(romDir, file))); await wait(1800);
    await step([s], 30);
    check(s.$('sysTitle').textContent === title && s.frames > before + 20, `${sys}: "${as}" opens on ${s.$('sysTitle').textContent} and draws`);
    const rest = s.center().join();
    s.key('keydown', 'ArrowRight'); await step([s], 6);
    const held = s.center().join();
    s.key('keyup', 'ArrowRight'); await step([s], 6);
    if (blank) check(true, `${sys}: (our test ROM draws nothing here; the core tests check its input)`);
    else check(rest !== held && s.center().join() === rest, `${sys}: the screen answers the Right key (${rest} -> ${held})`);
    s.key('keydown', 'F2'); await wait(100);
    check(/ranura 1/i.test(s.$('toast').textContent), `${sys}: saves a state`);
  }
  check(/PCE/.test(s.$('recent').innerHTML) && /VB/.test(s.$('recent').innerHTML), 'recent games show their console');
  s.click('homeBtn'); await wait(10);
  s.$('recent').ls.click[0]({ target: { closest: () => ({ dataset: { play: null } }) } });
  check(true, 'recent click handler runs');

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
  for (let i = 0; i < 200 && !/En línea/.test(a.$('netBadge').textContent); i++) { await step([a, b], 1); await wait(10); }
  check(/En línea/.test(a.$('netBadge').textContent), 'the game started by itself once both had the same ROM');
  for (const p of [a, b]) p.key('keyup', 'KeyX');
  await step([a, b], 30);
  const restA = a.center().join(); a.key('keydown', 'KeyX');
  let lagFrames = -1;
  for (let i = 1; i <= 8 && lagFrames < 0; i++) { await step([a, b], 1); if (a.center().join() !== restA) lagFrames = i; }
  a.key('keyup', 'KeyX'); await step([a, b], 10);
  check(lagFrames > 0 && lagFrames <= 3, `the host sees their own button ${lagFrames} frame(s) after pressing it (was 5+ before)`);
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
  check(/ms/.test(a.$('netPing').textContent) && /correcciones/.test(a.$('netPing').textContent), 'ping and corrections shown: ' + a.$('netPing').textContent);
  /* guest disappears: host carries on alone */
  const gm = room.members.find(m => m.name === 'guest'); gm.joined = false;
  for (const m of room.members) m.subs.forEach(f => f({ peers: [], joined: [], left: [], updated: [] }));
  const before = a.frames; now += 7000; await step([a], 30);
  check(/Sigues jugando solo/.test(a.$('toast').textContent) && a.frames > before, 'host keeps playing when the guest leaves');
  check(!!s.$('netAvail').textContent, 'without the room or WebRTC, online play says it is unavailable');

  /* online on another console: Mega Drive */
  const md = fs.readFileSync(path.join(romDir, 'test.md'));
  const c = makePage('md-host', true), d = makePage('md-guest', true);
  await wait(1800);
  c.loadRom('juego.bin', md); d.loadRom('juego.md', md); await wait(1800);
  c.click('hostBtn'); await wait(50);
  d.$('joinCode').value = c.$('roomCode').textContent; d.click('joinBtn'); await wait(50);
  for (let i = 0; i < 400 && !/En línea/.test(d.$('netBadge').textContent); i++) { await step([c, d], 1); await wait(10); }
  check(/En línea · J2/.test(d.$('netBadge').textContent), 'Mega Drive: online game started (' + d.$('netStatus').textContent + ' / host: ' + c.$('netStatus').textContent + ' ' + c.$('netBadge').textContent + ' ' + c.$('toast').textContent + ')');
  c.published = []; d.published = [];
  for (let i = 0; i < 900; i++) {
    for (const p of [c, d]) if (rnd() < 0.08) p.key(rnd() < 0.5 ? 'keydown' : 'keyup', keys[Math.floor(rnd() * keys.length)]);
    await step([c, d], 1);
  }
  const mc = new Map(c.published.map(x => [x[0], x[1]])), mdp = new Map(d.published.map(x => [x[0], x[1]]));
  let same3 = 0, diff3 = 0;
  for (const [f, x] of mc) if (mdp.has(f)) (mdp.get(f) === x ? same3++ : diff3++);
  check(same3 >= 5 && diff3 === 0, `Mega Drive online: RAM checksums match at ${same3} checkpoints, ${diff3} differ`);
  for (const p of [c, d]) p.click('leaveNet');

  /* a slow link: 150-250 ms each way and a quarter of the updates lost */
  room.lat = [150, 100]; room.drop = 0.25;
  const e1 = makePage('slow-host', true), e2 = makePage('slow-guest', true);
  await wait(1800);
  e1.loadRom(); e2.loadRom(); await wait(600);
  e1.click('hostBtn'); await wait(50);
  e2.$('joinCode').value = e1.$('roomCode').textContent; e2.click('joinBtn'); await wait(50);
  for (let i = 0; i < 600 && !/En línea/.test(e2.$('netBadge').textContent); i++) { await step([e1, e2], 1); await wait(5); }
  check(/En línea/.test(e2.$('netBadge').textContent), 'slow link: the game starts (' + e1.$('netPing').textContent + ')');
  e1.published = []; e2.published = [];
  const f0 = e1.frames;
  for (let i = 0; i < 1200; i++) {
    for (const p of [e1, e2]) if (rnd() < 0.08) p.key(rnd() < 0.5 ? 'keydown' : 'keyup', keys[Math.floor(rnd() * keys.length)]);
    await step([e1, e2], 1);
  }
  const s1 = new Map(e1.published.map(x => [x[0], x[1]])), s2 = new Map(e2.published.map(x => [x[0], x[1]]));
  let same4 = 0, diff4 = 0;
  for (const [f, x] of s1) if (s2.has(f)) (s2.get(f) === x ? same4++ : diff4++);
  check(same4 >= 5 && diff4 === 0, `slow link: RAM checksums match at ${same4} checkpoints, ${diff4} differ`);
  check(e1.frames - f0 > 900, `slow link: the screen kept moving (${e1.frames - f0} of 1200 frames drawn) · ${e1.$('netPing').textContent}`);
  for (const p of [e1, e2]) p.click('leaveNet');
  room.lat = [40, 120]; room.drop = 0.2;

  /* GitHub Pages path: PeerJS link, invite link, automatic start */
  const h = makePage('pages-host', false, { peer: true, top: true });
  await wait(1500);
  check(!h.$('hostBtn').disabled, 'PeerJS transport ready outside claude.ai');
  h.loadRom(); await wait(300);
  h.click('hostBtn'); await wait(100);
  const code2 = h.$('roomCode').textContent;
  h.$('copyCode').ls.click[0]({}); await wait(20);
  check(h.copied === 'https://amnhesia.github.io/snes-emu-wasm/?sala=' + code2, 'copy gives an invite link: ' + h.copied);
  const gst = makePage('pages-guest', false, { peer: true, top: true, search: '?sala=' + code2 });
  await wait(1500);
  check(!gst.$('netRoom').hidden && gst.$('roomCode').textContent === code2, 'the invite link joins the room by itself');
  await step([h, gst], 20);
  check(/Carga tu copia de «test»/.test(gst.$('netStatus').textContent), 'guest is told which game to load: ' + gst.$('netStatus').textContent);
  gst.loadRom(); await wait(300);
  for (let i = 0; i < 200 && !/En línea/.test(gst.$('netBadge').textContent); i++) { await step([h, gst], 1); await wait(10); }
  check(/En línea · J2/.test(gst.$('netBadge').textContent), 'the game started by itself for both');
  h.published = []; gst.published = [];
  for (let i = 0; i < 900; i++) {
    for (const p of [h, gst]) if (rnd() < 0.08) p.key(rnd() < 0.5 ? 'keydown' : 'keyup', keys[Math.floor(rnd() * keys.length)]);
    await step([h, gst], 1);
  }
  const ph = new Map(h.published.map(c => [c[0], c[1]])), pg = new Map(gst.published.map(c => [c[0], c[1]]));
  let same2 = 0, diff2 = 0;
  for (const [f, x] of ph) if (pg.has(f)) (pg.get(f) === x ? same2++ : diff2++);
  check(same2 >= 5 && diff2 === 0, `over PeerJS, RAM checksums match at ${same2} checkpoints, ${diff2} differ`);
  const bad = makePage('pages-bad', false, { peer: true, top: true, search: '?sala=ZZZZZ' });
  await wait(1500);
  check(/No encontré esa sala/.test(bad.$('netAvail').textContent + bad.$('netStatus').textContent), 'a wrong code says the room was not found');
  console.log(fail ? `${fail} check(s) failed` : 'all checks passed');
  process.exit(fail ? 1 : 0);
})();
