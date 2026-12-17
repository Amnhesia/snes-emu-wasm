/* Emulador SNES: page logic. Drives the snes9x core built by build.sh
   (snes9x.js + snes9x.wasm, or snes9x-asmjs.js when WebAssembly is blocked). */
{
const $ = id => document.getElementById(id);

/* libretro joypad bit numbers */
const B = { B: 0, Y: 1, SELECT: 2, START: 3, UP: 4, DOWN: 5, LEFT: 6, RIGHT: 7, A: 8, X: 9, L: 10, R: 11 };
const KEYS = {
  ArrowUp: B.UP, ArrowDown: B.DOWN, ArrowLeft: B.LEFT, ArrowRight: B.RIGHT,
  KeyX: B.A, KeyZ: B.B, KeyS: B.X, KeyA: B.Y, KeyQ: B.L, KeyW: B.R,
  Enter: B.START, ShiftRight: B.SELECT, Backspace: B.SELECT
};
/* Standard Gamepad API layout -> SNES (Nintendo positions: right=A, bottom=B) */
const PAD = { 0: B.B, 1: B.A, 2: B.Y, 3: B.X, 4: B.L, 5: B.R, 6: B.L, 7: B.R, 8: B.SELECT, 9: B.START,
  12: B.UP, 13: B.DOWN, 14: B.LEFT, 15: B.RIGHT };
const HELP = [
  ['Cruceta', '<kbd>↑</kbd> <kbd>↓</kbd> <kbd>←</kbd> <kbd>→</kbd>', 'Cruceta o palanca izquierda', null],
  ['A', '<kbd>X</kbd>', 'Botón derecho', 'var(--red)'],
  ['B', '<kbd>Z</kbd>', 'Botón de abajo', 'var(--yel)'],
  ['X', '<kbd>S</kbd>', 'Botón de arriba', 'var(--blu)'],
  ['Y', '<kbd>A</kbd>', 'Botón izquierdo', 'var(--grn)'],
  ['L / R', '<kbd>Q</kbd> / <kbd>W</kbd>', 'Gatillos L y R', null],
  ['Start', '<kbd>Enter</kbd>', 'Start / Menú', null],
  ['Select', '<kbd>Shift</kbd> derecho o <kbd>⌫</kbd>', 'Select / Vista', null]
];
$('keys').innerHTML = HELP.map(([s, k, p, c]) =>
  `<tr><td>${c ? `<span class="pad-dot" style="background:${c}"></span>` : ''}${s}</td><td>${k}</td><td>${p}</td></tr>`).join('');

let M = null, coreReady, running = false, paused = false, autoPaused = false, fast = false;
let romPtr = 0, romKey = '', slot = 1, fps = 60.0988, inRate = 32040;
let keyMask = 0, touchMask = 0;
const memStore = new Map();

/* ---------- storage (IndexedDB, with an in-memory fallback) ---------- */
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
      t.objectStore('kv').put(v, k);
      t.oncomplete = res; t.onerror = () => rej(t.error);
    });
    return true;
  } catch (e) { return false; }
}

/* ---------- messages ---------- */
let badgeT = 0;
function badge(text) {
  const b = $('badge');
  b.textContent = text; b.classList.add('on');
  clearTimeout(badgeT); badgeT = setTimeout(() => b.classList.remove('on'), 2200);
}
function note(text) { $('coreNote').textContent = text; }

/* ---------- core loading ---------- */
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
coreReady = (async () => {
  try {
    if (typeof WebAssembly === 'object' && wasmAllowed()) {
      try { M = await startCore('snes9x.js'); note('Listo. Emulador en WebAssembly.'); return; }
      catch (e) { console.warn(e); }
    }
    note('Cargando la versión en JavaScript…');
    M = await startCore('snes9x-asmjs.js');
    note('Listo. Este navegador no permite WebAssembly aquí, así que uso la versión en JavaScript.');
  } catch (e) {
    note('No se pudo iniciar el emulador: ' + e.message);
    throw e;
  }
})();

fetch('snes9x-LICENSE.txt').then(r => r.ok ? r.text() : Promise.reject()).then(t => { $('lic').textContent = t; })
  .catch(() => { $('lic').textContent = 'Licencia en https://github.com/libretro/snes9x/blob/master/LICENSE'; });

/* ---------- audio ---------- */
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

/* ---------- video ---------- */
const cv = $('cv'), ctx = cv.getContext('2d', { alpha: false });
function draw() {
  const w = M._emu_video_w(), h = M._emu_video_h();
  if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; }
  const px = new Uint8ClampedArray(M.HEAPU8.buffer, M._emu_video_ptr(), w * h * 4);
  ctx.putImageData(new ImageData(px, w, h), 0, 0);
}

/* ---------- input ---------- */
function padMasks() {
  const out = [0, 0];
  const pads = navigator.getGamepads ? [...navigator.getGamepads()].filter(Boolean) : [];
  pads.slice(0, 2).forEach((g, n) => {
    let m = 0;
    g.buttons.forEach((b, i) => { if ((b.pressed || b.value > 0.5) && PAD[i] !== undefined) m |= 1 << PAD[i]; });
    const [x = 0, y = 0] = g.axes;
    if (x < -0.5) m |= 1 << B.LEFT; if (x > 0.5) m |= 1 << B.RIGHT;
    if (y < -0.5) m |= 1 << B.UP; if (y > 0.5) m |= 1 << B.DOWN;
    out[n] = m;
  });
  return out;
}
addEventListener('keydown', e => {
  if (e.target.closest && e.target.closest('input[type=range]')) return;
  const bit = KEYS[e.code];
  if (running && bit !== undefined) { keyMask |= 1 << bit; e.preventDefault(); return; }
  if (!running || e.ctrlKey || e.metaKey || e.altKey) return;
  if (e.code === 'Tab') { fast = true; e.preventDefault(); }
  else if (e.code === 'KeyP') togglePause();
  else if (e.code === 'KeyK') saveState();
  else if (e.code === 'KeyJ') loadState();
  else if (e.code === 'KeyF') fullscreen();
  else if (/^Digit[1-4]$/.test(e.code)) { slot = +e.code.slice(5); $('slot').value = slot; badge(`Ranura ${slot}`); }
});
addEventListener('keyup', e => {
  const bit = KEYS[e.code];
  if (bit !== undefined) keyMask &= ~(1 << bit);
  if (e.code === 'Tab') fast = false;
});
addEventListener('blur', () => { keyMask = 0; fast = false; });
for (const b of document.querySelectorAll('#touch button')) {
  const bit = 1 << +b.dataset.b;
  const down = e => { e.preventDefault(); touchMask |= bit; b.classList.add('on'); ensureAudio(); };
  const up = () => { touchMask &= ~bit; b.classList.remove('on'); };
  b.addEventListener('pointerdown', down);
  for (const ev of ['pointerup', 'pointerleave', 'pointercancel']) b.addEventListener(ev, up);
}

/* ---------- main loop ---------- */
let last = 0, acc = 0;
function tick(t) {
  requestAnimationFrame(tick);
  if (!running || paused) { last = t; return; }
  const dt = Math.min(100, t - (last || t)); last = t;
  const [p1, p2] = padMasks();
  M._emu_set_pad(0, keyMask | touchMask | p1);
  M._emu_set_pad(1, p2);
  acc += dt * fps / 1000;
  let n = Math.floor(acc); acc -= n;
  if (fast) n = Math.min(8, Math.max(1, n) * 4); else n = Math.min(3, n);
  for (let i = 0; i < n; i++) { M._emu_run(); pushAudio(!fast); }
  if (n) draw();
}
requestAnimationFrame(tick);

/* ---------- game loading ---------- */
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
async function loadRom(file) {
  if (!file) return;
  ensureAudio();
  const name = file.name;
  if (/\.(zip|7z|rar)$/i.test(name)) { badge('Descomprime el archivo primero y carga el .sfc o .smc'); return; }
  let buf;
  try { buf = new Uint8Array(await file.arrayBuffer()); } catch (e) { badge('No se pudo leer el archivo'); return; }
  if (buf.length < 0x8000 || buf.length > 16 << 20) { badge('Ese archivo no parece una ROM de SNES'); return; }
  try { await coreReady; } catch (e) { return; }
  await saveSram();
  running = false;
  const p = M._malloc(buf.length);
  M.HEAPU8.set(buf, p);
  const ok = M._emu_load(p, buf.length);
  if (romPtr) M._free(romPtr);
  romPtr = p;
  if (!ok) { romKey = ''; setUi(false); badge('El emulador no pudo abrir esa ROM'); $('gameName').textContent = 'Sin juego'; $('drop').classList.remove('hide'); return; }
  romKey = await hashBytes(buf);
  fps = M._emu_fps() || 60.0988;
  inRate = M._emu_sample_rate() || 32040;
  wpos = rpos = 0; primed = false;
  await loadSram();
  $('gameName').textContent = name.replace(/\.[^.]+$/, '');
  $('drop').classList.add('hide');
  paused = false; $('pauseBtn').textContent = 'Pausa';
  setUi(true);
  running = true; last = 0; acc = 0;
  badge('¡A jugar!');
}
function setUi(on) {
  for (const id of ['pauseBtn', 'resetBtn', 'saveBtn', 'loadStBtn']) $(id).disabled = !on;
  $('led').classList.toggle('on', on);
}
for (const id of ['loadBtn', 'pickBtn']) $(id).addEventListener('click', () => $('file').click());
$('file').addEventListener('change', e => { loadRom(e.target.files[0]); e.target.value = ''; });
const scr = $('screen'), drop = $('drop');
scr.addEventListener('dragover', e => { e.preventDefault(); drop.classList.add('over'); });
scr.addEventListener('dragleave', () => drop.classList.remove('over'));
scr.addEventListener('drop', e => {
  e.preventDefault(); drop.classList.remove('over');
  loadRom(e.dataTransfer.files[0]);
});

/* ---------- battery saves (SRAM) ---------- */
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
  if (saved && saved.length === s.length) { sramBytes().set(saved); }
  sramSum = sum(sramBytes());
}
async function saveSram() {
  if (!M || !romKey) return;
  const s = sramBytes();
  if (!s) return;
  const c = sum(s);
  if (c === sramSum) return;
  sramSum = c;
  await dbSet('sram:' + romKey, s.slice());
}
setInterval(() => { if (running) saveSram(false); }, 3000);
addEventListener('pagehide', () => saveSram(false));
document.addEventListener('visibilitychange', () => {
  if (document.hidden) { saveSram(false); if (running && !paused) { autoPaused = true; paused = true; } }
  else if (autoPaused) { autoPaused = false; paused = false; last = 0; }
});

/* ---------- save states ---------- */
async function saveState() {
  if (!running) return;
  const sz = M._emu_state_size(), p = M._malloc(sz);
  const ok = M._emu_state_save(p, sz);
  const data = M.HEAPU8.slice(p, p + sz);
  M._free(p);
  if (!ok) { badge('No se pudo guardar el estado'); return; }
  const kept = await dbSet(`state:${romKey}:${slot}`, data);
  badge(kept ? `Estado guardado en la ranura ${slot}` : `Estado guardado en la ranura ${slot} solo hasta cerrar la página`);
}
async function loadState() {
  if (!running) return;
  const data = await dbGet(`state:${romKey}:${slot}`);
  if (!data) { badge(`La ranura ${slot} está vacía`); return; }
  const p = M._malloc(data.length);
  M.HEAPU8.set(data, p);
  const ok = M._emu_state_load(p, data.length);
  M._free(p);
  wpos = rpos = 0; primed = false;
  draw();
  badge(ok ? `Estado de la ranura ${slot} cargado` : 'Ese estado no es compatible');
}
$('saveBtn').addEventListener('click', saveState);
$('loadStBtn').addEventListener('click', loadState);
$('slot').addEventListener('change', e => { slot = +e.target.value; });

/* ---------- other controls ---------- */
function togglePause() {
  if (!running) return;
  paused = !paused; autoPaused = false; last = 0;
  $('pauseBtn').textContent = paused ? 'Seguir' : 'Pausa';
  badge(paused ? 'En pausa' : 'Seguimos');
}
$('pauseBtn').addEventListener('click', togglePause);
$('resetBtn').addEventListener('click', () => { if (running) { M._emu_reset(); badge('Reiniciado'); } });
function fullscreen() {
  try {
    if (document.fullscreenElement) document.exitFullscreen();
    else scr.requestFullscreen().catch(() => badge('Este navegador no permite pantalla completa aquí'));
  } catch (e) { badge('Este navegador no permite pantalla completa aquí'); }
}
$('fsBtn').addEventListener('click', fullscreen);
}
