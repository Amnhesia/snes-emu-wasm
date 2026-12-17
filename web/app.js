/* Emulador SNES: page logic. Drives the snes9x core built by build.sh
   (snes9x.js + snes9x.wasm, or snes9x-asmjs.js when WebAssembly is blocked).
   Sections: storage, core, audio, video, input, library and saves,
   online play (lockstep over the page's live room), UI. */
{
const $ = id => document.getElementById(id);
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/* libretro joypad bit numbers */
const B = { B: 0, Y: 1, SELECT: 2, START: 3, UP: 4, DOWN: 5, LEFT: 6, RIGHT: 7, A: 8, X: 9, L: 10, R: 11 };
const BTN_ORDER = [
  ['UP', 'Arriba'], ['DOWN', 'Abajo'], ['LEFT', 'Izquierda'], ['RIGHT', 'Derecha'],
  ['A', 'A', 'var(--red)'], ['B', 'B', 'var(--yel)'], ['X', 'X', 'var(--blu)'], ['Y', 'Y', 'var(--grn)'],
  ['L', 'L'], ['R', 'R'], ['START', 'Start'], ['SELECT', 'Select']
];
const DEFAULT_BINDS = {
  1: { UP: 'ArrowUp', DOWN: 'ArrowDown', LEFT: 'ArrowLeft', RIGHT: 'ArrowRight', A: 'KeyX', B: 'KeyZ', X: 'KeyS', Y: 'KeyA', L: 'KeyQ', R: 'KeyW', START: 'Enter', SELECT: 'ShiftRight' },
  2: { UP: 'KeyT', DOWN: 'KeyG', LEFT: 'KeyF', RIGHT: 'KeyH', A: 'KeyN', B: 'KeyB', X: 'KeyJ', Y: 'KeyV', L: 'KeyR', R: 'KeyY', START: 'KeyU', SELECT: 'KeyI' }
};
const SHORTCUTS = new Set(['KeyP', 'Tab', 'F2', 'F4', 'F8', 'Digit1', 'Digit2', 'Digit3', 'Digit4', 'Escape']);
/* Standard Gamepad API layout -> SNES (Nintendo positions: right=A, bottom=B) */
const PAD = { 0: B.B, 1: B.A, 2: B.Y, 3: B.X, 4: B.L, 5: B.R, 6: B.L, 7: B.R, 8: B.SELECT, 9: B.START, 12: B.UP, 13: B.DOWN, 14: B.LEFT, 15: B.RIGHT };

let M = null, engine = '';
let running = false, paused = false, autoPaused = false, fast = false;
let romPtr = 0, romBytes = null, romKey = '', romName = '', slot = 1, fps = 60.0988, inRate = 32040;
const keyMask = { 1: 0, 2: 0 };
let touchMask = 0;
const memStore = new Map();

/* ---------------- storage ---------------- */
let dbp = null;
const openDb = () => dbp || (dbp = new Promise((res, rej) => {
  const r = indexedDB.open('snes-emu', 1);
  r.onupgradeneeded = () => r.result.createObjectStore('kv');
  r.onsuccess = () => res(r.result);
  r.onerror = () => rej(r.error);
}));
async function dbGet(k) {
  try {
    const d = await openDb();
    return await new Promise((res, rej) => {
      const r = d.transaction('kv').objectStore('kv').get(k);
      r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
    });
  } catch (e) { return memStore.get(k); }
}
async function dbSet(k, v) {
  memStore.set(k, v);
  try {
    const d = await openDb();
    await new Promise((res, rej) => {
      const t = d.transaction('kv', 'readwrite');
      if (v === undefined) t.objectStore('kv').delete(k); else t.objectStore('kv').put(v, k);
      t.oncomplete = res; t.onerror = () => rej(t.error);
    });
    return true;
  } catch (e) { return false; }
}
function lsGet(k, d) { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch (e) { return d; } }
function lsSet(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} }

/* ---------------- messages ---------------- */
let toastT = 0;
function toast(text) {
  const b = $('toast');
  b.textContent = text; b.classList.add('on');
  clearTimeout(toastT); toastT = setTimeout(() => b.classList.remove('on'), 2400);
}
function note(text) { $('coreNote').textContent = text; }

/* ---------------- core ---------------- */
function loadScript(src) {
  return new Promise((res, rej) => {
    const s = document.createElement('script');
    s.src = src; s.onload = res; s.onerror = () => rej(new Error('no se pudo cargar ' + src));
    document.body.appendChild(s);
  });
}
function wasmAllowed() {
  try { new WebAssembly.Module(new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0])); return true; }
  catch (e) { return false; }
}
async function startCore(file) {
  await loadScript(file);
  const m = await SnesCore({ locateFile: f => f, print: () => {}, printErr: t => console.warn(t) });
  m._emu_init();
  return m;
}
const coreReady = (async () => {
  try {
    if (typeof WebAssembly === 'object' && wasmAllowed()) {
      try { M = await startCore('snes9x.js'); engine = 'WebAssembly'; }
      catch (e) { console.warn(e); }
    }
    if (!M) {
      note('Cargando la versión en JavaScript…');
      M = await startCore('snes9x-asmjs.js');
      engine = 'JavaScript (este navegador no permite WebAssembly aquí)';
    }
    note('Listo para jugar.');
    $('engine').textContent = 'Motor en uso: ' + engine + '.';
  } catch (e) {
    note('No se pudo iniciar el emulador: ' + e.message);
    throw e;
  }
})();
coreReady.catch(() => {});

fetch('snes9x-LICENSE.txt').then(r => r.ok ? r.text() : Promise.reject()).then(t => { $('lic').textContent = t; })
  .catch(() => { $('lic').textContent = 'Licencia en https://github.com/libretro/snes9x/blob/master/LICENSE'; });

/* ---------------- audio ---------------- */
const RING = 1 << 16, MASK = RING - 1;
const ring = new Float32Array(RING * 2);
let wpos = 0, rpos = 0, primed = false, actx = null, gain = null;
function ensureAudio() {
  if (!actx) {
    try {
      actx = new (window.AudioContext || window.webkitAudioContext)();
      gain = actx.createGain();
      gain.gain.value = $('vol').value / 100;
      const sp = actx.createScriptProcessor(2048, 0, 2);
      sp.onaudioprocess = mix;
      sp.connect(gain); gain.connect(actx.destination);
    } catch (e) { actx = null; return; }
  }
  if (actx.state === 'suspended') actx.resume().catch(() => {});
}
function mix(e) {
  const L = e.outputBuffer.getChannelData(0), R = e.outputBuffer.getChannelData(1);
  const target = inRate * 0.07;
  let fill = wpos - rpos;
  if (!primed) {
    if (fill < target) { L.fill(0); R.fill(0); return; }
    primed = true;
  }
  if (fill > inRate * 0.3) { rpos = wpos - target; fill = target; }
  const adj = Math.max(-0.005, Math.min(0.005, (fill - target) / target * 0.005));
  const step = inRate / actx.sampleRate * (1 + adj);
  for (let j = 0; j < L.length; j++) {
    if (rpos + 1 >= wpos) { L[j] = R[j] = 0; primed = false; continue; }
    const i = Math.floor(rpos), f = rpos - i, a = (i & MASK) * 2, b = ((i + 1) & MASK) * 2;
    L[j] = ring[a] + (ring[b] - ring[a]) * f;
    R[j] = ring[a + 1] + (ring[b + 1] - ring[a + 1]) * f;
    rpos += step;
  }
}
function pushAudio(keep) {
  const n = M._emu_audio_frames();
  if (n && keep && actx) {
    const src = M.HEAP16, p = M._emu_audio_ptr() >> 1;
    if (wpos - rpos + n < RING) {
      for (let i = 0; i < n; i++) {
        const o = ((wpos + i) & MASK) * 2;
        ring[o] = src[p + i * 2] / 32768;
        ring[o + 1] = src[p + i * 2 + 1] / 32768;
      }
      wpos += n;
    }
  }
  M._emu_audio_clear();
}
$('vol').addEventListener('input', e => { if (gain) gain.gain.value = e.target.value / 100; });
for (const ev of ['pointerdown', 'keydown']) addEventListener(ev, ensureAudio, { capture: true });

/* ---------------- video ---------------- */
const cv = $('cv'), ctx = cv.getContext('2d', { alpha: false });
function draw() {
  const w = M._emu_video_w(), h = M._emu_video_h();
  if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; }
  const px = new Uint8ClampedArray(M.HEAPU8.buffer, M._emu_video_ptr(), w * h * 4);
  ctx.putImageData(new ImageData(px, w, h), 0, 0);
}
function thumb() {
  try {
    const t = document.createElement('canvas');
    t.width = 128; t.height = 112;
    t.getContext('2d').drawImage(cv, 0, 0, 128, 112);
    return t.toDataURL('image/png');
  } catch (e) { return ''; }
}

/* ---------------- input ---------------- */
let binds = lsGet('snes-binds', null) || JSON.parse(JSON.stringify(DEFAULT_BINDS));
let keyLookup = new Map();
function rebuildLookup() {
  keyLookup = new Map();
  for (const p of [1, 2]) for (const [name] of BTN_ORDER) {
    const code = binds[p] && binds[p][name];
    if (code) keyLookup.set(code, [p, B[name]]);
  }
}
rebuildLookup();
let gamepads = [];
function padMasks() {
  const out = [0, 0];
  gamepads = navigator.getGamepads ? [...navigator.getGamepads()].filter(Boolean) : [];
  gamepads.slice(0, 2).forEach((g, n) => {
    let m = 0;
    g.buttons.forEach((b, i) => { if ((b.pressed || b.value > 0.5) && PAD[i] !== undefined) m |= 1 << PAD[i]; });
    const [x = 0, y = 0] = g.axes;
    if (x < -0.5) m |= 1 << B.LEFT; if (x > 0.5) m |= 1 << B.RIGHT;
    if (y < -0.5) m |= 1 << B.UP; if (y > 0.5) m |= 1 << B.DOWN;
    out[n] = m;
  });
  return out;
}
let waitingBind = null;
addEventListener('keydown', e => {
  if (waitingBind) {
    e.preventDefault();
    if (e.code !== 'Escape') setBind(waitingBind.p, waitingBind.name, e.code);
    waitingBind = null; renderBinds();
    return;
  }
  const t = e.target;
  if (t && t.closest && t.closest('input[type=text],input[type=range]')) return;
  const hit = keyLookup.get(e.code);
  if (running && hit) { keyMask[hit[0]] |= 1 << hit[1]; e.preventDefault(); return; }
  if (!running || e.ctrlKey || e.metaKey || e.altKey) return;
  if (e.code === 'Tab' && !net.playing) { fast = true; e.preventDefault(); }
  else if (e.code === 'KeyP' || e.code === 'Escape') togglePause();
  else if (e.code === 'F2') { e.preventDefault(); saveState(slot); }
  else if (e.code === 'F4') { e.preventDefault(); loadState(slot); }
  else if (e.code === 'F8') { e.preventDefault(); fullscreen(); }
  else if (/^Digit[1-4]$/.test(e.code)) { slot = +e.code.slice(5); renderSlots(); toast(`Ranura ${slot}`); }
});
addEventListener('keyup', e => {
  const hit = keyLookup.get(e.code);
  if (hit) keyMask[hit[0]] &= ~(1 << hit[1]);
  if (e.code === 'Tab') fast = false;
});
addEventListener('blur', () => { keyMask[1] = keyMask[2] = 0; fast = false; });
for (const b of document.querySelectorAll('#touch button')) {
  const bit = 1 << +b.dataset.b;
  const down = e => { e.preventDefault(); touchMask |= bit; b.classList.add('on'); ensureAudio(); };
  const up = () => { touchMask &= ~bit; b.classList.remove('on'); };
  b.addEventListener('pointerdown', down);
  for (const ev of ['pointerup', 'pointerleave', 'pointercancel']) b.addEventListener(ev, up);
}
function keyName(code) {
  if (!code) return '—';
  const names = { ArrowUp: '↑', ArrowDown: '↓', ArrowLeft: '←', ArrowRight: '→', Enter: 'Enter', ShiftRight: 'Shift der.', ShiftLeft: 'Shift izq.',
    Space: 'Espacio', Backspace: 'Retroceso', ControlLeft: 'Ctrl izq.', ControlRight: 'Ctrl der.', AltLeft: 'Alt', Tab: 'Tab' };
  if (names[code]) return names[code];
  if (/^Key[A-Z]$/.test(code)) return code.slice(3);
  if (/^Digit\d$/.test(code)) return code.slice(5);
  if (/^Numpad/.test(code)) return 'Num ' + code.slice(6);
  return code;
}
function setBind(p, name, code) {
  if (SHORTCUTS.has(code)) { toast(`${keyName(code)} es un atajo; elige otra tecla`); return; }
  for (const q of [1, 2]) for (const n in binds[q]) if (binds[q][n] === code) binds[q][n] = '';
  binds[p][name] = code;
  lsSet('snes-binds', binds); rebuildLookup();
}
let ctrlPlayer = 1;
function renderBinds() {
  $('binds').innerHTML = BTN_ORDER.map(([name, label, color]) => {
    const w = waitingBind && waitingBind.p === ctrlPlayer && waitingBind.name === name;
    return `<div class="bind"><span>${color ? `<span class="dot" style="background:${color}"></span>` : ''}${label}</span>` +
      `<button data-n="${name}" class="${w ? 'wait' : ''}" aria-label="Tecla para ${label}">${w ? 'Pulsa una tecla' : esc(keyName(binds[ctrlPlayer][name]))}</button></div>`;
  }).join('');
}
$('binds').addEventListener('click', e => {
  const b = e.target.closest('button[data-n]');
  if (!b) return;
  waitingBind = { p: ctrlPlayer, name: b.dataset.n };
  renderBinds();
});
for (const p of [1, 2]) $('c-p' + p).addEventListener('click', () => {
  ctrlPlayer = p; waitingBind = null;
  $('c-p1').setAttribute('aria-pressed', p === 1); $('c-p2').setAttribute('aria-pressed', p === 2);
  renderBinds();
});
$('resetBinds').addEventListener('click', () => {
  binds = JSON.parse(JSON.stringify(DEFAULT_BINDS)); lsSet('snes-binds', binds); rebuildLookup(); renderBinds(); toast('Teclas restauradas');
});
renderBinds();

/* ---------------- main loop ---------------- */
let last = 0, acc = 0, uiTick = 0;
function tick(t) {
  requestAnimationFrame(tick);
  const dt = Math.min(100, t - (last || t)); last = t;
  const [p1, p2] = padMasks();
  if (++uiTick % 30 === 0) renderLocalPlayers();
  if (!running) return;
  if (net.playing) { netTick(dt, keyMask[1] | keyMask[2] | touchMask | p1 | p2); return; }
  if (paused) return;
  M._emu_set_pad(0, keyMask[1] | touchMask | p1);
  M._emu_set_pad(1, keyMask[2] | p2);
  acc += dt * fps / 1000;
  let n = Math.floor(acc); acc -= n;
  if (fast) n = Math.min(8, Math.max(1, n) * 4); else n = Math.min(3, n);
  for (let i = 0; i < n; i++) { M._emu_run(); pushAudio(!fast); }
  if (n) draw();
}
requestAnimationFrame(tick);

/* ---------------- games ---------------- */
async function hashBytes(buf) {
  try {
    const d = await crypto.subtle.digest('SHA-256', buf);
    return [...new Uint8Array(d)].slice(0, 12).map(x => x.toString(16).padStart(2, '0')).join('');
  } catch (e) {
    let h = 0x811c9dc5;
    for (let i = 0; i < buf.length; i++) { h ^= buf[i]; h = Math.imul(h, 16777619); }
    return 'f' + (h >>> 0).toString(16) + buf.length.toString(16);
  }
}
/* Put the ROM into the core. fresh=true skips the battery save (online play). */
function bootRom(fresh) {
  running = false;
  const p = M._malloc(romBytes.length);
  M.HEAPU8.set(romBytes, p);
  const ok = M._emu_load(p, romBytes.length);
  if (romPtr) M._free(romPtr);
  romPtr = p;
  if (!ok) return false;
  fps = M._emu_fps() || 60.0988;
  inRate = M._emu_sample_rate() || 32040;
  wpos = rpos = 0; primed = false; acc = 0; last = 0;
  return true;
}
async function openGame(bytes, name) {
  try { await coreReady; } catch (e) { return; }
  if (net.playing) { toast('Sal de la partida en línea para cambiar de juego'); return; }
  ensureAudio();
  await saveSram();
  romBytes = bytes;
  if (!bootRom(false)) {
    romKey = ''; romBytes = null; setUi(false);
    $('gameName').textContent = 'Sin juego'; $('drop').classList.remove('hide');
    toast('El emulador no pudo abrir esa ROM');
    return;
  }
  romKey = await hashBytes(bytes);
  romName = name.replace(/\.[^.]+$/, '');
  await loadSram();
  $('gameName').textContent = romName;
  $('drop').classList.add('hide');
  paused = false; $('pauseBtn').textContent = 'Pausa';
  setUi(true);
  running = true;
  toast('¡A jugar!');
  addToLibrary();
  renderSlots();
  netPublish();
}
async function loadFile(file) {
  if (!file) return;
  if (/\.(zip|7z|rar)$/i.test(file.name)) { toast('Descomprime el archivo y carga el .sfc o .smc'); return; }
  let buf;
  try { buf = new Uint8Array(await file.arrayBuffer()); } catch (e) { toast('No se pudo leer el archivo'); return; }
  if (buf.length < 0x8000 || buf.length > 16 << 20) { toast('Ese archivo no parece una ROM de SNES'); return; }
  openGame(buf, file.name);
}
function setUi(on) {
  for (const id of ['pauseBtn', 'resetBtn']) $(id).disabled = !on || net.playing;
  $('led').classList.toggle('on', on);
}
for (const id of ['loadBtn', 'pickBtn']) $(id).addEventListener('click', () => $('file').click());
$('file').addEventListener('change', e => { loadFile(e.target.files[0]); e.target.value = ''; });
const scr = $('screen'), drop = $('drop');
scr.addEventListener('dragover', e => { e.preventDefault(); drop.classList.add('over'); });
scr.addEventListener('dragleave', () => drop.classList.remove('over'));
scr.addEventListener('drop', e => { e.preventDefault(); drop.classList.remove('over'); loadFile(e.dataTransfer.files[0]); });

/* library: ROMs kept in this browser only */
async function addToLibrary() {
  const lib = (await dbGet('library')) || [];
  const rest = lib.filter(g => g.key !== romKey);
  rest.unshift({ key: romKey, name: romName, size: romBytes.length, last: Date.now() });
  const keep = rest.slice(0, 12);
  for (const g of rest.slice(12)) await dbSet('rom:' + g.key, undefined);
  if (!lib.some(g => g.key === romKey)) await dbSet('rom:' + romKey, romBytes.slice());
  await dbSet('library', keep);
  renderLibrary();
}
async function renderLibrary() {
  const lib = (await dbGet('library')) || [];
  $('library').innerHTML = lib.length ? lib.map(g =>
    `<li><span>${esc(g.name)}<small>${new Date(g.last).toLocaleDateString()} · ${(g.size / 1048576).toFixed(1)} MB</small></span>` +
    `<button data-play="${esc(g.key)}">Jugar</button><button class="ghost" data-del="${esc(g.key)}" aria-label="Quitar ${esc(g.name)}">Quitar</button></li>`).join('')
    : '<li class="empty" style="border:0;background:none;padding:0">Todavía no has abierto ningún juego.</li>';
}
$('library').addEventListener('click', async e => {
  const b = e.target.closest('button');
  if (!b) return;
  const lib = (await dbGet('library')) || [];
  if (b.dataset.play) {
    const g = lib.find(x => x.key === b.dataset.play);
    const bytes = await dbGet('rom:' + b.dataset.play);
    if (!g || !bytes) { toast('Ese juego ya no está guardado; ábrelo otra vez desde tu equipo'); return; }
    openGame(bytes, g.name);
  } else if (b.dataset.del) {
    await dbSet('rom:' + b.dataset.del, undefined);
    await dbSet('library', lib.filter(x => x.key !== b.dataset.del));
    renderLibrary();
  }
});
renderLibrary();

/* battery saves (SRAM) */
let sramSum = -1;
function sramBytes() {
  const n = M._emu_sram_size(), p = M._emu_sram_ptr();
  return n && p ? M.HEAPU8.subarray(p, p + n) : null;
}
function sum(a) { let s = 0; for (let i = 0; i < a.length; i++) s = (s * 31 + a[i]) | 0; return s; }
async function loadSram() {
  sramSum = -1;
  const s = sramBytes();
  if (!s) return;
  const saved = await dbGet('sram:' + romKey);
  if (saved && saved.length === s.length) sramBytes().set(saved);
  sramSum = sum(sramBytes());
}
async function saveSram() {
  if (!M || !romKey || net.playing || !running) return;
  const s = sramBytes();
  if (!s) return;
  const c = sum(s);
  if (c === sramSum) return;
  sramSum = c;
  await dbSet('sram:' + romKey, s.slice());
}
setInterval(() => saveSram(), 3000);
addEventListener('pagehide', () => saveSram());
document.addEventListener('visibilitychange', () => {
  if (document.hidden) { saveSram(); if (running && !paused && !net.playing) { autoPaused = true; paused = true; } }
  else if (autoPaused) { autoPaused = false; paused = false; last = 0; }
});

/* save states, four slots per game, with a thumbnail */
async function saveState(n) {
  if (!running) return;
  if (net.playing) { toast('Los estados se desactivan en línea'); return; }
  const sz = M._emu_state_size(), p = M._malloc(sz);
  const ok = M._emu_state_save(p, sz);
  const data = M.HEAPU8.slice(p, p + sz);
  M._free(p);
  if (!ok) { toast('No se pudo guardar el estado'); return; }
  const kept = await dbSet(`state:${romKey}:${n}`, data);
  await dbSet(`smeta:${romKey}:${n}`, { t: Date.now(), img: thumb() });
  slot = n;
  toast(kept ? `Guardado en la ranura ${n}` : `Guardado en la ranura ${n} hasta cerrar la página`);
  renderSlots();
}
async function loadState(n) {
  if (!running) return;
  if (net.playing) { toast('Los estados se desactivan en línea'); return; }
  const data = await dbGet(`state:${romKey}:${n}`);
  if (!data) { toast(`La ranura ${n} está vacía`); return; }
  const p = M._malloc(data.length);
  M.HEAPU8.set(data, p);
  const ok = M._emu_state_load(p, data.length);
  M._free(p);
  wpos = rpos = 0; primed = false;
  slot = n;
  M._emu_run(); M._emu_audio_clear(); draw();
  toast(ok ? `Ranura ${n} cargada` : 'Ese estado no es compatible');
  renderSlots();
}
async function renderSlots() {
  const html = [];
  for (let n = 1; n <= 4; n++) {
    const m = romKey ? await dbGet(`smeta:${romKey}:${n}`) : null;
    const img = m && typeof m.img === 'string' && m.img.startsWith('data:image/png') ? `<img alt="" src="${m.img}">` : (m ? 'Guardado' : 'Vacía');
    const when = m ? new Date(m.t).toLocaleString([], { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : 'Sin guardar';
    const dis = !running || net.playing ? 'disabled' : '';
    html.push(`<div class="slot${n === slot ? ' sel' : ''}"><div class="th">${img}</div><small>Ranura ${n} · ${esc(when)}</small>` +
      `<div class="row"><button data-save="${n}" ${dis}>Guardar</button><button data-load="${n}" ${dis || (m ? '' : 'disabled')}>Cargar</button></div></div>`);
  }
  $('slots').innerHTML = html.join('');
}
$('slots').addEventListener('click', e => {
  const b = e.target.closest('button');
  if (!b) return;
  if (b.dataset.save) saveState(+b.dataset.save);
  if (b.dataset.load) loadState(+b.dataset.load);
});
renderSlots();

/* ---------------- local multiplayer panel ---------------- */
function renderLocalPlayers() {
  const pads = gamepads.map(g => g.id.replace(/\s*\(.*\)\s*/g, ' ').trim() || 'Mando');
  const p = n => {
    const src = [`teclas ${keyName(binds[n].UP)} ${keyName(binds[n].LEFT)} ${keyName(binds[n].DOWN)} ${keyName(binds[n].RIGHT)}`];
    if (pads[n - 1]) src.push(pads[n - 1]);
    if (n === 1) src.push('botones táctiles');
    return `<div class="player"><span class="n p${n}">${n}</span><div>Jugador ${n}<small>${esc(src.join(' · '))}</small></div></div>`;
  };
  const html = p(1) + p(2);
  if ($('localPlayers').innerHTML !== html) $('localPlayers').innerHTML = html;
  const list = pads.length ? 'Conectados: ' + pads.map((x, i) => `${i + 1}. ${x}`).join(', ') : 'No hay mandos conectados. Pulsa un botón del mando para que el navegador lo detecte.';
  if ($('padList').textContent !== list) $('padList').textContent = list;
}

/* ---------------- online play ----------------
   Lockstep with input delay. Each player keeps, in their presence in a
   named room of the page's live room, the last 40 frames of their own
   input. A frame runs only once both players' inputs for it are known, so
   both emulators see exactly the same inputs and stay in step. Each
   player loads their own copy of the ROM; only button masks travel. */
const WIN = 40;
const net = {
  ns: null, ch: null, code: '', role: '', name: '', other: null, otherPeer: '',
  epoch: 0, playing: false, delay: 5, N: 0, recorded: -1,
  local: new Map(), remote: new Map(), remoteMax: -1, hashes: new Map(), ck: null,
  stallSince: 0, lastSeen: 0, desync: false, unsub: null
};
/* Two ways to reach the other player, with the same shape (join, presence,
   onPeers, leave): the live room of a claude.ai artifact, or, on any other
   site such as GitHub Pages, a direct WebRTC link set up through PeerJS and
   its free public broker (0.peerjs.com). */
const inFrame = (() => { try { return window.self !== window.top; } catch (e) { return true; } })();
const PEER_PREFIX = 'snesemu-v1-';
function peerTransport() {
  const Peer = window.Peer;
  return {
    kind: 'peer',
    join(name, role) {
      const id = PEER_PREFIX + name.replace(/^snes-/, '');
      const mine = {}, subs = [], errs = [];
      let conn = null, other = null, otherId = '', peer, closed = false, lastSent = '';
      const view = () => ({ peers: other ? [{ peer: otherId, isMe: false, sameTab: false, kind: 'viewer', presence: other }] : [], joined: [], left: [], updated: [] });
      const notify = () => subs.forEach(f => { try { f(view()); } catch (e) { console.warn(e); } });
      const fail = msg => errs.forEach(f => f(new Error(msg)));
      const send = () => {
        if (!conn || !conn.open) return;
        const txt = JSON.stringify(mine);
        if (txt === lastSent) return;
        lastSent = txt;
        try { conn.send(txt); } catch (e) {}
      };
      const attach = c => {
        if (conn && conn.open && c !== conn) { c.on('open', () => c.close()); return; }
        conn = c; otherId = c.peer; lastSent = '';
        c.on('open', () => { send(); });
        c.on('data', d => {
          try { const v = JSON.parse(typeof d === 'string' ? d : ''); if (v && typeof v === 'object') { other = v; notify(); } } catch (e) {}
        });
        c.on('close', () => { if (conn === c) { conn = null; other = null; notify(); } });
        c.on('error', () => {});
      };
      return new Promise((resolve, reject) => {
        peer = role === 'host' ? new Peer(id, { debug: 0 }) : new Peer({ debug: 0 });
        let opened = false;
        peer.on('open', () => {
          opened = true;
          if (role !== 'host') attach(peer.connect(id, { reliable: true, serialization: 'raw' }));
          resolve(ch);
        });
        peer.on('connection', c => { if (role === 'host') attach(c); else c.close(); });
        peer.on('error', e => {
          const t = e && e.type;
          const msg = t === 'unavailable-id' ? 'taken' : t === 'peer-unavailable' ? 'nohost' : t === 'network' || t === 'server-error' || t === 'socket-error' ? 'network' : 'other';
          if (!opened) reject(new Error(msg)); else fail(msg);
        });
        peer.on('disconnected', () => { if (!closed) try { peer.reconnect(); } catch (e) {} });
        const ch = {
          async presence(patch) { Object.assign(mine, patch); send(); },
          onPeers(fn, onErr) { subs.push(fn); if (onErr) errs.push(onErr); setTimeout(() => fn(view())); return () => { subs.splice(subs.indexOf(fn), 1); }; },
          async leave() { closed = true; try { conn && conn.close(); peer.destroy(); } catch (e) {} }
        };
      });
    }
  };
}
const roomPromise = (async () => {
  if (inFrame) {
    for (let i = 0; i < 50 && !(window.claude && window.claude.use); i++) await new Promise(r => setTimeout(r, 100));
    if (window.claude && window.claude.use) {
      try { const r = await window.claude.use('room'); if (r) return r; } catch (e) {}
    }
  }
  try {
    if (!window.Peer) await loadScript('peerjs.min.js');
    if (window.Peer && window.RTCPeerConnection) return peerTransport();
  } catch (e) {}
  return null;
})();
roomPromise.then(ns => {
  net.ns = ns;
  $('netAvail').textContent = ns ? '' : 'El juego en línea no está disponible en este navegador.';
  $('netHow').textContent = ns && ns.kind === 'peer'
    ? 'Aquí la conexión es directa entre los dos navegadores. Para encontrarse usan el servidor público gratuito de PeerJS, sin cuentas. Algunas redes de empresa o colegio bloquean este tipo de conexión.'
    : 'En claude.ai, tu amigo necesita una cuenta de Claude y que compartas esta página con él desde el menú Compartir.';
  $('copyCode').textContent = ns && ns.kind === 'peer' && !inFrame ? 'Copiar enlace' : 'Copiar código';
  for (const id of ['hostBtn', 'joinBtn']) $(id).disabled = !ns;
  if (ns && invite) netEnter(invite, 'guest');
});
/* an invite link: ?sala=CODE (or #sala=CODE) opens straight into that room */
const invite = (() => {
  try {
    const m = (location.search + '&' + location.hash).match(/[?&#]sala=([A-Za-z0-9]{4,8})/);
    return m ? m[1].toUpperCase() : '';
  } catch (e) { return ''; }
})();
if (invite) {
  $('joinCode').value = invite;
  setTimeout(() => { selectTab($('t-multi')); setMode(true); });
}
$('netName').value = lsGet('snes-net-name', '');
const randCode = () => { const a = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; let s = ''; for (let i = 0; i < 5; i++) s += a[Math.floor(Math.random() * a.length)]; return s; };
let entering = false;
async function netEnter(code, role) {
  if (!net.ns || entering || net.ch) return;
  entering = true;
  net.name = ($('netName').value || '').trim().slice(0, 20) || (role === 'host' ? 'Jugador 1' : 'Jugador 2');
  lsSet('snes-net-name', $('netName').value.trim());
  net.code = code; net.role = role; net.other = null; net.otherPeer = ''; net.epoch = 0; net.playing = false;
  $('netAvail').textContent = 'Conectando…';
  try { net.ch = await net.ns.join('snes-' + code.toLowerCase(), role); }
  catch (e) {
    if (net.ns.kind === 'peer') {
      entering = false;
      const why = { taken: 'Ese código ya está en uso; crea la sala otra vez.', nohost: 'No encontré esa sala. Revisa el código, o pide a tu amigo que la cree de nuevo y te pase el enlace.', network: 'No pude conectar con el servidor que une a los jugadores. Revisa tu conexión a internet.' }[e.message];
      $('netAvail').textContent = why || 'No se pudo abrir la sala.';
      if (e.message === 'taken' && role === 'host') return netEnter(randCode(), 'host');
      return;
    }
    net.ch = net.ns;
  }
  entering = false;
  $('netAvail').textContent = '';
  net.unsub = net.ch.onPeers(onPeers, err => {
    const msg = err && err.message === 'nohost' ? 'No encontré esa sala. Pide a tu amigo que la cree de nuevo.' : 'Se perdió la conexión con la sala.';
    $('netStatus').textContent = msg;
  });
  $('roomCode').textContent = code;
  $('netIdle').hidden = true; $('netRoom').hidden = false;
  $('delayField').hidden = role !== 'host';
  netPublish(); renderNet();
}
async function netLeave() {
  if (net.playing) stopNet('Saliste de la partida en línea.');
  try { net.unsub && net.unsub(); } catch (e) {}
  try { if (net.ch && net.ch !== net.ns) await net.ch.leave(); else if (net.ch) await net.ch.presence({ np: null }); } catch (e) {}
  if (net.autoT) { clearTimeout(net.autoT); net.autoT = 0; }
  net.ch = null; net.code = ''; net.role = ''; net.other = null; entering = false;
  $('netIdle').hidden = false; $('netRoom').hidden = true;
}
$('hostBtn').addEventListener('click', () => netEnter(randCode(), 'host'));
$('joinBtn').addEventListener('click', () => {
  const c = $('joinCode').value.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (c.length < 4) { toast('Escribe el código que te pasó tu amigo'); return; }
  netEnter(c, 'guest');
});
$('leaveNet').addEventListener('click', netLeave);
function inviteLink() {
  if (inFrame || !net.ns || net.ns.kind !== 'peer') return '';
  try { return location.origin + location.pathname + '?sala=' + net.code; } catch (e) { return ''; }
}
$('copyCode').addEventListener('click', () => {
  const link = inviteLink(), text = link || net.code;
  navigator.clipboard.writeText(text).then(() => toast(link ? 'Enlace copiado; envíaselo a tu amigo' : 'Código copiado'),
    () => toast('No se pudo copiar; pásale esto: ' + text));
});
$('autoStart').addEventListener('change', () => renderNet());
$('delay').addEventListener('change', e => { net.delay = +e.target.value; netPublish(); });

function netPublish() {
  if (!net.ch) return;
  const from = Math.max(0, net.recorded - WIN + 1), inp = [];
  if (net.playing) for (let f = from; f <= net.recorded; f++) inp.push(net.local.get(f) | 0);
  const np = { v: 1, code: net.code, role: net.role, name: net.name, hash: romKey || '', title: romName || '',
    epoch: net.epoch, delay: net.delay, f: net.playing ? net.recorded : -1, i: inp, ck: net.ck };
  net.ch.presence({ np }).catch(() => {});
}
function readNp(p) {
  const np = p && p.presence && p.presence.np;
  if (!np || typeof np !== 'object' || np.v !== 1 || np.code !== net.code) return null;
  return np;
}
function onPeers(change) {
  if (!net.ch) return;
  const want = net.role === 'host' ? 'guest' : 'host';
  const others = change.peers.filter(p => !p.sameTab && p.kind === 'viewer' && readNp(p) && readNp(p).role === want);
  let o = others.find(p => p.peer === net.otherPeer) || others[0] || null;
  if (o && !net.otherPeer) net.otherPeer = o.peer;
  if (o && o.peer !== net.otherPeer && !net.playing) net.otherPeer = o.peer;
  if (o && o.peer !== net.otherPeer) o = null;
  net.other = o ? readNp(o) : null;
  if (net.other) {
    net.lastSeen = performance.now();
    ingest(net.other);
    if (net.role === 'guest' && !net.playing && net.other.epoch && net.other.epoch !== net.epoch && net.other.f >= 0) {
      if (romBytes && net.other.hash === romKey) startNet(net.other.epoch, net.other.delay);
    }
  }
  renderNet();
}
function ingest(o) {
  if (!net.playing || o.epoch !== net.epoch || !Array.isArray(o.i) || typeof o.f !== 'number') return;
  const n = Math.min(o.i.length, 64), start = o.f - n + 1;
  for (let k = 0; k < n; k++) {
    const f = start + k;
    if (f >= net.N && !net.remote.has(f)) net.remote.set(f, (o.i[o.i.length - n + k] | 0) & 0xfff);
  }
  if (o.f > net.remoteMax) net.remoteMax = o.f;
  if (Array.isArray(o.ck) && net.hashes.has(o.ck[0]) && net.hashes.get(o.ck[0]) !== (o.ck[1] >>> 0)) net.desync = true;
}
function startNet(epoch, delay) {
  if (!romBytes || !bootRom(true)) { toast('No se pudo iniciar la partida en línea'); return; }
  net.epoch = epoch; net.delay = Math.max(1, Math.min(15, delay | 0)) || 5;
  net.N = 0; net.local.clear(); net.remote.clear(); net.hashes.clear(); net.ck = null; net.desync = false;
  for (let f = 0; f < net.delay; f++) net.local.set(f, 0);
  net.recorded = net.delay - 1; net.remoteMax = -1;
  net.playing = true; net.stallSince = 0; net.lastSeen = performance.now();
  running = true; paused = false; fast = false;
  $('drop').classList.add('hide');
  setUi(true); renderSlots();
  netPublish();
  if (net.other) ingest(net.other);
  toast(net.role === 'host' ? 'Partida en línea: eres el jugador 1' : 'Partida en línea: eres el jugador 2');
  renderNet();
}
function stopNet(msg) {
  net.playing = false; net.epoch = 0;
  $('netBadge').className = 'netbadge';
  setUi(running); renderSlots();
  if (msg) toast(msg);
  netPublish(); renderNet();
}
$('startNet').addEventListener('click', () => {
  if (net.playing || !net.other || !romBytes || net.other.hash !== romKey) return;
  startNet(1 + Math.floor(Math.random() * 1e9), net.delay);
});
function netTick(dt, localMask) {
  const now = performance.now();
  if (now - net.lastSeen > 6000) { stopNet('Se perdió la conexión con tu amigo. Sigues jugando solo.'); return; }
  acc += dt * fps / 1000;
  let budget = Math.floor(acc);
  if (net.remoteMax - net.N > net.delay + 2) budget += 2;
  budget = Math.min(6, budget);
  let ran = 0;
  while (ran < budget) {
    const target = net.N + net.delay;
    while (net.recorded < target) { net.recorded++; net.local.set(net.recorded, localMask & 0xfff); }
    const r = net.remote.get(net.N);
    if (r === undefined) break;
    const l = net.local.get(net.N) | 0;
    M._emu_set_pad(0, net.role === 'host' ? l : r);
    M._emu_set_pad(1, net.role === 'host' ? r : l);
    M._emu_run(); pushAudio(true);
    if (net.N % 120 === 0) {
      const h = M._emu_ram_hash() >>> 0;
      net.hashes.set(net.N, h); net.ck = [net.N, h];
      for (const k of net.hashes.keys()) if (k < net.N - 1200) net.hashes.delete(k);
    }
    net.local.delete(net.N - WIN - 4); net.remote.delete(net.N - 4);
    net.N++; ran++;
  }
  acc = Math.max(0, Math.min(3, acc - ran));
  if (ran) { draw(); net.stallSince = 0; } else if (!net.stallSince) net.stallSince = now;
  netPublish();
  const badge = $('netBadge');
  const waiting = net.stallSince && now - net.stallSince > 400;
  const text = net.desync ? 'La partida se desincronizó: salgan y vuelvan a empezar' : waiting ? 'Esperando a tu amigo…' : `En línea · ${net.role === 'host' ? 'J1' : 'J2'}`;
  if (badge.textContent !== text) badge.textContent = text;
  badge.className = 'netbadge on' + (net.desync || waiting ? ' warn' : '');
}
function renderNet() {
  if ($('netRoom').hidden) return;
  const me = `<div class="player"><span class="n p${net.role === 'host' ? 1 : 2}">${net.role === 'host' ? 1 : 2}</span><div>${esc(net.name)} (tú)<small>${romKey ? esc(romName) : 'Sin juego cargado'}</small></div></div>`;
  let them;
  if (net.other) {
    const same = romKey && net.other.hash === romKey;
    const nm = String(net.other.name || 'Tu amigo').slice(0, 20);
    const what = !net.other.hash ? 'Aún no carga el juego' : same ? '<span class="ok">Mismo juego que tú</span>' : `<span class="bad">Tiene otro juego: ${esc(String(net.other.title || '').slice(0, 40))}</span>`;
    them = `<div class="player"><span class="n p${net.role === 'host' ? 2 : 1}">${net.role === 'host' ? 2 : 1}</span><div>${esc(nm)}<small>${what}</small></div></div>`;
  } else {
    them = `<div class="player"><span class="n p${net.role === 'host' ? 2 : 1}">${net.role === 'host' ? 2 : 1}</span><div>Esperando a tu amigo…<small>Pásale el código de la sala</small></div></div>`;
  }
  const html = net.role === 'host' ? me + them : them + me;
  if ($('netPlayers').innerHTML !== html) $('netPlayers').innerHTML = html;
  const ready = !!(net.other && romKey && net.other.hash === romKey);
  let status;
  if (net.playing) status = 'Jugando en línea.';
  else if (!romKey && net.other && net.other.title) status = `Carga tu copia de «${String(net.other.title).slice(0, 40)}» para empezar.`;
  else if (!romKey) status = 'Carga el juego antes de empezar.';
  else if (!net.other) status = inviteLink() ? 'Copia el enlace y envíaselo a tu amigo. Cuando entre, aparecerá aquí.' : 'Cuando tu amigo entre con el código, aparecerá aquí.';
  else if (!ready) status = 'Los dos tienen que cargar exactamente la misma ROM.';
  else if (net.role === 'host') status = $('autoStart').checked ? 'Todo listo. La partida empieza en un momento…' : 'Todo listo. Pulsa Empezar partida.';
  else status = 'Todo listo. La partida empieza en un momento…';
  $('netStatus').textContent = status;
  if (ready && !net.playing && net.role === 'host' && $('autoStart').checked) {
    if (!net.autoT) net.autoT = setTimeout(() => {
      net.autoT = 0;
      if (!net.playing && net.other && romKey && net.other.hash === romKey && $('autoStart').checked) startNet(1 + Math.floor(Math.random() * 1e9), net.delay);
    }, 1500);
  } else if (net.autoT) { clearTimeout(net.autoT); net.autoT = 0; }
  $('startNet').hidden = net.role !== 'host';
  $('startNet').disabled = !ready || net.playing;
  $('startNet').textContent = net.playing ? 'Jugando' : 'Empezar partida';
}

/* ---------------- tabs and other controls ---------------- */
const tabs = [...document.querySelectorAll('[role=tab]')];
function selectTab(t) {
  for (const x of tabs) {
    const on = x === t;
    x.setAttribute('aria-selected', on); x.tabIndex = on ? 0 : -1;
    $(x.getAttribute('aria-controls')).hidden = !on;
  }
}
tabs.forEach((t, i) => {
  t.addEventListener('click', () => selectTab(t));
  t.addEventListener('keydown', e => {
    if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
    e.preventDefault(); e.stopPropagation();
    const n = tabs[(i + (e.key === 'ArrowRight' ? 1 : tabs.length - 1)) % tabs.length];
    selectTab(n); n.focus();
  });
});
function setMode(online) {
  $('m-local').setAttribute('aria-pressed', !online); $('m-online').setAttribute('aria-pressed', online);
  $('multiLocal').hidden = online; $('multiOnline').hidden = !online;
}
$('m-local').addEventListener('click', () => setMode(false));
$('m-online').addEventListener('click', () => setMode(true));
function togglePause() {
  if (!running || net.playing) return;
  paused = !paused; autoPaused = false; last = 0;
  $('pauseBtn').textContent = paused ? 'Seguir' : 'Pausa';
  toast(paused ? 'En pausa' : 'Seguimos');
}
$('pauseBtn').addEventListener('click', togglePause);
$('resetBtn').addEventListener('click', () => { if (running && !net.playing) { M._emu_reset(); toast('Reiniciado'); } });
function fullscreen() {
  try {
    if (document.fullscreenElement) document.exitFullscreen();
    else scr.requestFullscreen().catch(() => toast('Este navegador no permite pantalla completa aquí'));
  } catch (e) { toast('Este navegador no permite pantalla completa aquí'); }
}
$('fsBtn').addEventListener('click', fullscreen);
renderLocalPlayers();
}
