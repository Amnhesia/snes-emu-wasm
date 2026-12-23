/* Arcade Retro: page logic. Drives the libretro cores built by build.sh
   (cores/<id>.js + .wasm, or cores/<id>-asmjs.js when WebAssembly is blocked).
   Sections: systems, storage, cores, audio, video, input, library and saves,
   online play (lockstep over the page's live room or PeerJS), home menu, UI. */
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
/* the consoles: each one is an open source libretro core built for the web */
const SYSTEMS = {
  snes: { name: 'Super Nintendo', short: 'SNES', year: 1990, maker: 'Nintendo', core: 'Snes9x', repo: 'libretro/snes9x', lic: 'licencia no comercial',
    color: '#9b7bea', exts: ['sfc', 'smc', 'swc', 'fig'], factory: 'CoreSnes', pads: 2, ar: 4 / 3,
    order: ['A', 'B', 'X', 'Y', 'L', 'R', 'START', 'SELECT'], btn: { A: 'A', B: 'B', X: 'X', Y: 'Y', L: 'L', R: 'R', START: 'Start', SELECT: 'Select' } },
  nes: { name: 'Nintendo NES', short: 'NES', year: 1983, maker: 'Nintendo', core: 'FCEUmm', repo: 'libretro/libretro-fceumm', lic: 'GPL v2',
    color: '#e23b4e', exts: ['nes', 'unf', 'unif'], factory: 'CoreNes', pads: 2, ar: 4 / 3,
    order: ['A', 'B', 'START', 'SELECT'], btn: { A: 'A', B: 'B', START: 'Start', SELECT: 'Select' } },
  gb: { name: 'Game Boy y Color', short: 'GB · GBC', year: 1989, maker: 'Nintendo', core: 'Gambatte', repo: 'libretro/Gambatte-libretro', lic: 'GPL v2',
    color: '#9bbc0f', exts: ['gb', 'gbc', 'dmg'], factory: 'CoreGb', pads: 1, ar: 10 / 9,
    order: ['A', 'B', 'START', 'SELECT'], btn: { A: 'A', B: 'B', START: 'Start', SELECT: 'Select' } },
  gba: { name: 'Game Boy Advance', short: 'GBA', year: 2001, maker: 'Nintendo', core: 'VBA-Next', repo: 'libretro/vba-next', lic: 'GPL v2',
    color: '#5b6ee8', exts: ['gba', 'agb'], factory: 'CoreGba', pads: 1, ar: 3 / 2,
    order: ['A', 'B', 'L', 'R', 'START', 'SELECT'], btn: { A: 'A', B: 'B', L: 'L', R: 'R', START: 'Start', SELECT: 'Select' } },
  md: { name: 'Mega Drive y Master System', short: 'MD · SMS · GG', year: 1988, maker: 'Sega', core: 'Genesis Plus GX', repo: 'libretro/Genesis-Plus-GX', lic: 'licencia no comercial',
    color: '#22b5e5', exts: ['md', 'gen', 'smd', 'sms', 'gg', 'sg', 'bin'], factory: 'CoreMd', pads: 2, ar: 4 / 3,
    order: ['Y', 'B', 'A', 'L', 'X', 'R', 'START', 'SELECT'], btn: { Y: 'A', B: 'B', A: 'C', L: 'X', X: 'Y', R: 'Z', START: 'Start', SELECT: 'Mode' } },
  pce: { name: 'PC Engine', short: 'PCE', year: 1987, maker: 'NEC y Hudson', core: 'Beetle PCE Fast', repo: 'libretro/beetle-pce-fast-libretro', lic: 'GPL v2',
    color: '#f2793d', exts: ['pce'], factory: 'CorePce', pads: 2, ar: 4 / 3,
    order: ['A', 'B', 'START', 'SELECT'], btn: { A: 'I', B: 'II', START: 'Run', SELECT: 'Select' } },
  a26: { name: 'Atari 2600', short: '2600', year: 1977, maker: 'Atari', core: 'Stella 2014', repo: 'libretro/stella2014-libretro', lic: 'GPL v2',
    color: '#c8803a', exts: ['a26'], factory: 'CoreA26', pads: 2, ar: 4 / 3,
    order: ['B', 'START', 'SELECT'], btn: { B: 'Disparo', START: 'Reset', SELECT: 'Select' } },
  a78: { name: 'Atari 7800', short: '7800', year: 1986, maker: 'Atari', core: 'ProSystem', repo: 'libretro/prosystem-libretro', lic: 'GPL v2',
    color: '#d94f8a', exts: ['a78'], factory: 'CoreA78', pads: 2, ar: 4 / 3,
    order: ['B', 'A', 'START', 'SELECT', 'X'], btn: { B: '1', A: '2', START: 'Pausa', SELECT: 'Select', X: 'Reset' } },
  ngp: { name: 'Neo Geo Pocket', short: 'NGP', year: 1998, maker: 'SNK', core: 'Beetle NeoPop', repo: 'libretro/beetle-ngp-libretro', lic: 'GPL v2',
    color: '#3fbf9f', exts: ['ngp', 'ngc'], factory: 'CoreNgp', pads: 1, ar: 160 / 152,
    order: ['B', 'A', 'START'], btn: { B: 'A', A: 'B', START: 'Option' } },
  ws: { name: 'WonderSwan', short: 'WS · WSC', year: 1999, maker: 'Bandai', core: 'Beetle Cygne', repo: 'libretro/beetle-wswan-libretro', lic: 'GPL v2',
    color: '#e0b03a', exts: ['ws', 'wsc'], factory: 'CoreWs', pads: 1, ar: 224 / 144,
    order: ['A', 'B', 'START'], btn: { A: 'A', B: 'B', START: 'Start' } },
  vb: { name: 'Virtual Boy', short: 'VB', year: 1995, maker: 'Nintendo', core: 'Beetle VB', repo: 'libretro/beetle-vb-libretro', lic: 'GPL v2',
    color: '#e5322d', exts: ['vb', 'vboy'], factory: 'CoreVb', pads: 1, ar: 384 / 224,
    order: ['A', 'B', 'L', 'R', 'START', 'SELECT'], btn: { A: 'A', B: 'B', L: 'L', R: 'R', START: 'Start', SELECT: 'Select' } }
};
const SYS_IDS = Object.keys(SYSTEMS);
const ALL_EXTS = [...new Set(SYS_IDS.flatMap(id => SYSTEMS[id].exts))];
const extOf = name => ((String(name).match(/\.([a-z0-9]+)$/i) || [])[1] || '').toLowerCase();
/* which console a file is for: its extension first, then the cartridge header */
function detectSys(name, b) {
  const ext = extOf(name);
  if (ext && ext !== 'bin') for (const id of SYS_IDS) if (SYSTEMS[id].exts.includes(ext)) return id;
  const at = (o, bytes) => bytes.every((x, i) => b[o + i] === x);
  if (b.length > 0x110 && (at(0x100, [83, 69, 71, 65]) || at(0x101, [83, 69, 71, 65]))) return 'md';
  if (b.length > 16 && at(0, [78, 69, 83, 26])) return 'nes';
  if (b.length > 0x108 && at(0x104, [0xce, 0xed, 0x66, 0x66])) return 'gb';
  if (b.length > 0xc0 && at(4, [0x24, 0xff, 0xae, 0x51])) return 'gba';
  if (b.length > 0x80 && at(1, [65, 84, 65, 82, 73, 55, 56, 48, 48])) return 'a78';
  if (b.length > 0x40 && (at(0, [67, 79, 80, 89, 82, 73, 71, 72, 84]) || at(0, [32, 76, 73, 67, 69, 78, 83, 69, 68]))) return 'ngp';
  if (ext === 'bin') return 'snes';
  return null;
}
/* little drawings of each console's controller or handheld, for the menu */
const ART = {
  snes: '<svg viewBox="0 0 120 72" aria-hidden="true"><rect x="14" y="11" width="26" height="8" rx="3" fill="#a9a5b5"/><rect x="80" y="11" width="26" height="8" rx="3" fill="#a9a5b5"/><rect x="4" y="16" width="112" height="42" rx="21" fill="#d6d3de"/><path d="M20 33h8v-8h8v8h8v8h-8v8h-8v-8h-8z" fill="#3b3746"/><rect x="50" y="38" width="9" height="4" rx="2" fill="#8d899a" transform="rotate(-28 54 40)"/><rect x="61" y="38" width="9" height="4" rx="2" fill="#8d899a" transform="rotate(-28 65 40)"/><circle cx="90" cy="27" r="5.5" fill="#2f5fc9"/><circle cx="80" cy="37" r="5.5" fill="#2c9a4f"/><circle cx="100" cy="37" r="5.5" fill="#d2283c"/><circle cx="90" cy="47" r="5.5" fill="#e7b416"/></svg>',
  nes: '<svg viewBox="0 0 120 72" aria-hidden="true"><rect x="6" y="18" width="108" height="38" rx="4" fill="#cfcdd3"/><rect x="12" y="24" width="96" height="26" rx="2" fill="#26242b"/><path d="M20 34h6v-6h6v6h6v6h-6v6h-6v-6h-6z" fill="#6b6875"/><rect x="48" y="35" width="9" height="4" rx="2" fill="#cfcdd3"/><rect x="61" y="35" width="9" height="4" rx="2" fill="#cfcdd3"/><circle cx="84" cy="38" r="6" fill="#d2283c"/><circle cx="99" cy="38" r="6" fill="#d2283c"/></svg>',
  gb: '<svg viewBox="0 0 120 72" aria-hidden="true"><path d="M42 3h36a4 4 0 0 1 4 4v53a10 10 0 0 1-10 10H42a4 4 0 0 1-4-4V7a4 4 0 0 1 4-4z" fill="#c9c7c0"/><rect x="43" y="8" width="34" height="28" rx="2" fill="#5a5a6a"/><rect x="49" y="12" width="22" height="20" fill="#9bbc0f"/><path d="M44 48h4v-4h4v4h4v4h-4v4h-4v-4h-4z" fill="#2e2c33"/><circle cx="68" cy="52" r="3.6" fill="#a3245c"/><circle cx="75" cy="47" r="3.6" fill="#a3245c"/></svg>',
  gba: '<svg viewBox="0 0 120 72" aria-hidden="true"><rect x="6" y="14" width="108" height="46" rx="20" fill="#5a4fcf"/><rect x="34" y="18" width="52" height="38" rx="4" fill="#1d1b2b"/><rect x="40" y="23" width="40" height="27" fill="#8fb3ff"/><path d="M13 35h5v-5h5v5h5v5h-5v5h-5v-5h-5z" fill="#2a2550"/><circle cx="101" cy="33" r="4.6" fill="#2a2550"/><circle cx="93" cy="42" r="4.6" fill="#2a2550"/></svg>',
  pce: '<svg viewBox="0 0 120 72" aria-hidden="true"><rect x="10" y="18" width="100" height="38" rx="8" fill="#ecebe6"/><rect x="16" y="24" width="88" height="26" rx="4" fill="#2b2a30"/><path d="M23 34h6v-6h6v6h6v6h-6v6h-6v-6h-6z" fill="#ecebe6"/><rect x="50" y="34" width="8" height="5" rx="1" fill="#8b8a92"/><rect x="62" y="34" width="8" height="5" rx="1" fill="#8b8a92"/><circle cx="84" cy="40" r="5.5" fill="#d43b3b"/><circle cx="97" cy="35" r="5.5" fill="#d43b3b"/><rect x="80" y="26" width="6" height="3" rx="1" fill="#f2793d"/><rect x="93" y="26" width="6" height="3" rx="1" fill="#f2793d"/></svg>',
  a26: '<svg viewBox="0 0 120 72" aria-hidden="true"><rect x="34" y="34" width="52" height="30" rx="6" fill="#1d1c22"/><rect x="34" y="34" width="52" height="8" rx="4" fill="#33323a"/><rect x="57" y="8" width="7" height="34" rx="3.5" fill="#1d1c22"/><circle cx="60.5" cy="9" r="6" fill="#2c2b33"/><circle cx="44" cy="39" r="5" fill="#d2283c"/><path d="M40 64h40" stroke="#c8803a" stroke-width="3"/></svg>',
  a78: '<svg viewBox="0 0 120 72" aria-hidden="true"><path d="M44 10h32c6 0 8 4 8 9v40c0 6-4 9-10 9H46c-6 0-10-3-10-9V19c0-5 2-9 8-9z" fill="#26252c"/><rect x="40" y="14" width="40" height="10" rx="3" fill="#a9a7b0"/><circle cx="60" cy="44" r="12" fill="#3b3a43"/><rect x="56" y="28" width="8" height="18" rx="4" fill="#5a5964"/><circle cx="43" cy="19" r="4" fill="#d94f8a"/><circle cx="77" cy="19" r="4" fill="#d94f8a"/></svg>',
  ngp: '<svg viewBox="0 0 120 72" aria-hidden="true"><rect x="8" y="14" width="104" height="46" rx="18" fill="#2b2a33"/><rect x="38" y="18" width="44" height="38" rx="4" fill="#111"/><rect x="43" y="22" width="34" height="30" fill="#c6e0a8"/><circle cx="22" cy="37" r="8" fill="#4a4955"/><circle cx="22" cy="37" r="3" fill="#77768a"/><circle cx="96" cy="32" r="5" fill="#3fbf9f"/><circle cx="104" cy="42" r="5" fill="#3fbf9f"/></svg>',
  ws: '<svg viewBox="0 0 120 72" aria-hidden="true"><rect x="8" y="16" width="104" height="42" rx="10" fill="#d9d4c4"/><rect x="36" y="20" width="48" height="34" rx="3" fill="#3b3a40"/><rect x="41" y="24" width="38" height="26" fill="#a8b89a"/><circle cx="17" cy="30" r="3" fill="#55545c"/><circle cx="23" cy="36" r="3" fill="#55545c"/><circle cx="17" cy="42" r="3" fill="#55545c"/><circle cx="11" cy="36" r="3" fill="#55545c"/><circle cx="97" cy="40" r="5" fill="#e0b03a"/><circle cx="105" cy="32" r="5" fill="#e0b03a"/></svg>',
  vb: '<svg viewBox="0 0 120 72" aria-hidden="true"><rect x="8" y="10" width="104" height="30" rx="12" fill="#d22d2a"/><rect x="16" y="16" width="88" height="16" rx="8" fill="#1b1a1f"/><circle cx="42" cy="24" r="6" fill="#3a0c0c"/><circle cx="78" cy="24" r="6" fill="#3a0c0c"/><path d="M52 40v14M68 40v14" stroke="#2b2a30" stroke-width="5"/><path d="M42 66l18-12 18 12" stroke="#2b2a30" stroke-width="5" fill="none" stroke-linecap="round"/></svg>',
  md: '<svg viewBox="0 0 120 72" aria-hidden="true"><path d="M18 17h84c10 0 16 8 16 19s-6 22-16 22c-8 0-12-6-20-6H38c-8 0-12 6-20 6C8 58 2 47 2 36s6-19 16-19z" fill="#26252c"/><circle cx="26" cy="36" r="12" fill="#3a3942"/><path d="M22 32v-6h8v6h6v8h-6v6h-8v-6h-6v-8z" fill="#5d5b68"/><rect x="53" y="29" width="14" height="5" rx="2.5" fill="#c4323a"/><circle cx="78" cy="43" r="5.5" fill="#55535f"/><circle cx="91" cy="38" r="5.5" fill="#55535f"/><circle cx="104" cy="33" r="5.5" fill="#55535f"/></svg>'
};
const BIT_NAME = Object.fromEntries(Object.entries(B).map(([k, v]) => [v, k]));
const SHORTCUTS = new Set(['KeyP', 'Tab', 'F2', 'F4', 'F8', 'Digit1', 'Digit2', 'Digit3', 'Digit4', 'Escape']);
/* Standard Gamepad API layout -> SNES (Nintendo positions: right=A, bottom=B) */
const PAD = { 0: B.B, 1: B.A, 2: B.Y, 3: B.X, 4: B.L, 5: B.R, 6: B.L, 7: B.R, 8: B.SELECT, 9: B.START, 12: B.UP, 13: B.DOWN, 14: B.LEFT, 15: B.RIGHT };

let M = null, engine = '';
let running = false, paused = false, autoPaused = false, fast = false;
let romPtr = 0, romMod = null, romBytes = null, romKey = '', romName = '', romSys = '', romExt = '', slot = 1, fps = 60.0988, inRate = 32040;
let view = 'home', curSys = null, homePaused = false;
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
async function startCore(file, factory) {
  if (!window[factory]) await loadScript(file);
  const m = await window[factory]({ locateFile: f => 'cores/' + f, print: () => {}, printErr: t => console.warn(t) });
  m._emu_init();
  m.namePtr = m._malloc(64);
  return m;
}
/* cores load one at a time, the first time a console is used */
const cores = {};
function getCore(sys) {
  if (cores[sys]) return cores[sys];
  const S = SYSTEMS[sys];
  const p = (async () => {
    let m = null;
    if (typeof WebAssembly === 'object' && wasmAllowed()) {
      try { m = await startCore(`cores/${sys}.js`, S.factory); m.engine = 'WebAssembly'; }
      catch (e) { console.warn(e); delete window[S.factory]; }
    }
    if (!m) {
      if (curSys === sys) note('Cargando la versión en JavaScript…');
      m = await startCore(`cores/${sys}-asmjs.js`, S.factory);
      m.engine = 'JavaScript (este navegador no permite WebAssembly aquí)';
    }
    return m;
  })();
  cores[sys] = p;
  p.catch(() => { delete cores[sys]; });
  return p;
}
function prepCore(sys) {
  const S = SYSTEMS[sys];
  note(`Preparando el emulador de ${S.name}…`);
  getCore(sys).then(m => {
    if (curSys === sys) { note('Listo para jugar.'); $('engine').textContent = `Motor de ${S.core}: ${m.engine}.`; }
  }, e => { if (curSys === sys) note('No se pudo iniciar el emulador: ' + e.message); });
}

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
    const ar = (SYSTEMS[romSys] && SYSTEMS[romSys].ar) || 4 / 3;
    t.width = 128; t.height = Math.round(128 / ar);
    t.getContext('2d').drawImage(cv, 0, 0, t.width, t.height);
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
  if (running && view === 'play' && hit) { keyMask[hit[0]] |= 1 << hit[1]; e.preventDefault(); return; }
  if (view === 'home') { homeKey(e); return; }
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
  const S = SYSTEMS[curSys];
  const rows = BTN_ORDER.slice(0, 4).concat(S ? S.order.map(n => [n, S.btn[n], curSys === 'snes' ? (BTN_ORDER.find(x => x[0] === n) || [])[2] : '']) : BTN_ORDER.slice(4));
  $('binds').innerHTML = rows.map(([name, label, color]) => {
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
  if (net.ch && !net.playing && uiTick % 30 === 0) { netPublish(); renderConn(); }  // keeps the ping fresh; a lost update is sent again
  if (view === 'home') homePad();
  if (!running || view !== 'play') return;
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
/* Put the ROM into the core. fresh=true skips the battery save (online play).
   The core gets a file name too: some cores read the game from a file and
   Genesis Plus GX picks Mega Drive, Master System or Game Gear by its extension. */
function bootRom(fresh) {
  running = false;
  const p = M._malloc(romBytes.length);
  M.HEAPU8.set(romBytes, p);
  const nm = 'rom.' + (romExt || SYSTEMS[romSys].exts[0]);
  for (let i = 0; i < nm.length; i++) M.HEAPU8[M.namePtr + i] = nm.charCodeAt(i) & 0x7f;
  M.HEAPU8[M.namePtr + nm.length] = 0;
  const ok = M._emu_load(p, romBytes.length, M.namePtr);
  if (romPtr && romMod) romMod._free(romPtr);
  romPtr = p; romMod = M;
  if (!ok) return false;
  fps = M._emu_fps() || 60;
  inRate = M._emu_sample_rate() || 32040;
  const ar = M._emu_aspect();
  setAspect(ar > 0.5 && ar < 3 ? ar : SYSTEMS[romSys].ar);
  wpos = rpos = 0; primed = false; acc = 0; last = 0;
  return true;
}
function setAspect(ar) { scr.style.setProperty('--ar', String(Math.round(ar * 1000) / 1000)); }
function clearGame() {
  running = false; romKey = ''; romBytes = null; romName = ''; romSys = ''; homePaused = false;
  setUi(false); $('gameName').textContent = 'Sin juego'; $('drop').classList.remove('hide');
}
async function openGame(bytes, name, sys) {
  if (net.playing) { toast('Sal de la partida en línea para cambiar de juego'); return; }
  ensureAudio();
  await saveSram();
  running = false;
  enterSystem(sys, true);
  let m;
  try { m = await getCore(sys); } catch (e) { toast('No se pudo iniciar el emulador'); return; }
  M = m;
  romBytes = bytes; romSys = sys;
  const ext = extOf(name);
  romExt = SYSTEMS[sys].exts.includes(ext) ? ext : SYSTEMS[sys].exts[0];
  if (!bootRom(false)) {
    clearGame();
    toast('El emulador no pudo abrir esa ROM');
    return;
  }
  romKey = await hashBytes(bytes);
  romName = name.replace(/\.[^.]+$/, '');
  await loadSram();
  $('gameName').textContent = romName;
  $('drop').classList.add('hide');
  paused = false; homePaused = false; $('pauseBtn').textContent = 'Pausa';
  setUi(true);
  running = true;
  toast('¡A jugar!');
  addToLibrary();
  renderSlots();
  netPublish();
}
async function loadFile(file) {
  if (!file) return;
  if (/\.(zip|7z|rar|gz)$/i.test(file.name)) { toast('Descomprime el archivo y carga la ROM que trae dentro'); return; }
  let buf;
  try { buf = new Uint8Array(await file.arrayBuffer()); } catch (e) { toast('No se pudo leer el archivo'); return; }
  if (buf.length < 1024 || buf.length > 64 << 20) { toast('Ese archivo no parece una ROM'); return; }
  let sys = detectSys(file.name, buf);
  if (!sys && view === 'play' && curSys) sys = curSys;
  if (!sys) { toast('No reconozco ese archivo. Elige primero la consola en el inicio'); return; }
  openGame(buf, file.name, sys);
}
function setUi(on) {
  for (const id of ['pauseBtn', 'resetBtn']) $(id).disabled = !on || net.playing;
  $('led').classList.toggle('on', on);
}
for (const id of ['loadBtn', 'pickBtn', 'hPick']) $(id).addEventListener('click', () => $('file').click());
$('file').setAttribute('accept', ALL_EXTS.map(x => '.' + x).join(','));
$('file').addEventListener('change', e => { loadFile(e.target.files[0]); e.target.value = ''; });
const scr = $('screen'), drop = $('drop');
for (const [zone, mark] of [[scr, drop], [$('hdrop'), $('hdrop')]]) {
  zone.addEventListener('dragover', e => { e.preventDefault(); mark.classList.add('over'); });
  zone.addEventListener('dragleave', () => mark.classList.remove('over'));
  zone.addEventListener('drop', e => { e.preventDefault(); mark.classList.remove('over'); loadFile(e.dataTransfer.files[0]); });
}

/* library: ROMs kept in this browser only */
async function addToLibrary() {
  const lib = (await dbGet('library')) || [];
  const rest = lib.filter(g => g.key !== romKey);
  rest.unshift({ key: romKey, name: romName, size: romBytes.length, last: Date.now(), sys: romSys, ext: romExt });
  const keep = rest.slice(0, 16);
  for (const g of rest.slice(16)) await dbSet('rom:' + g.key, undefined);
  if (!lib.some(g => g.key === romKey)) await dbSet('rom:' + romKey, romBytes.slice());
  await dbSet('library', keep);
  renderLibrary();
}
const badge = sys => { const S = SYSTEMS[sys] || SYSTEMS.snes; return `<span class="badge" style="--c:${S.color}">${esc(S.short)}</span>`; };
async function renderLibrary() {
  const lib = (await dbGet('library')) || [];
  $('library').innerHTML = lib.length ? lib.map(g =>
    `<li>${badge(g.sys)}<span>${esc(g.name)}<small>${new Date(g.last).toLocaleDateString()} · ${(g.size / 1048576).toFixed(1)} MB</small></span>` +
    `<button data-play="${esc(g.key)}">Jugar</button><button class="ghost" data-del="${esc(g.key)}" aria-label="Quitar ${esc(g.name)}">Quitar</button></li>`).join('')
    : '<li class="empty" style="border:0;background:none;padding:0">Todavía no has abierto ningún juego.</li>';
  $('recent').innerHTML = lib.length ? lib.slice(0, 8).map(g => {
    const S = SYSTEMS[g.sys] || SYSTEMS.snes;
    return `<button class="rg" data-play="${esc(g.key)}" style="--c:${S.color}"><span class="rg-art">${ART[g.sys || 'snes']}</span>` +
      `<b>${esc(g.name)}</b><small>${esc(S.short)} · ${new Date(g.last).toLocaleDateString([], { day: 'numeric', month: 'short' })}</small></button>`;
  }).join('') : '<p class="empty">Cuando abras un juego aparecerá aquí para volver con un toque.</p>';
}
async function playFromLibrary(key) {
  const lib = (await dbGet('library')) || [];
  const g = lib.find(x => x.key === key);
  const bytes = await dbGet('rom:' + key);
  if (!g || !bytes) { toast('Ese juego ya no está guardado; ábrelo otra vez desde tu equipo'); return; }
  if (running && romKey === key) { enterSystem(romSys); return; }
  const sys = g.sys || 'snes';
  openGame(bytes, g.name + '.' + (g.ext || SYSTEMS[sys].exts[0]), sys);
}
$('library').addEventListener('click', async e => {
  const b = e.target.closest('button');
  if (!b) return;
  if (b.dataset.play) playFromLibrary(b.dataset.play);
  else if (b.dataset.del) {
    const lib = (await dbGet('library')) || [];
    await dbSet('rom:' + b.dataset.del, undefined);
    await dbSet('library', lib.filter(x => x.key !== b.dataset.del));
    renderLibrary();
  }
});
$('recent').addEventListener('click', e => {
  const b = e.target.closest('button[data-play]');
  if (b) playFromLibrary(b.dataset.play);
});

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
  const one = SYSTEMS[curSys] && SYSTEMS[curSys].pads === 1;
  const html = p(1) + (one ? `<p class="note">${esc(SYSTEMS[curSys].name)} tiene un solo mando, así que aquí juega una persona.</p>` : p(2));
  if ($('localPlayers').innerHTML !== html) $('localPlayers').innerHTML = html;
  const list = pads.length ? 'Conectados: ' + pads.map((x, i) => `${i + 1}. ${x}`).join(', ') : 'No hay mandos conectados. Pulsa un botón del mando para que el navegador lo detecte.';
  if ($('padList').textContent !== list) $('padList').textContent = list;
}

/* ---------------- online play ----------------
   Rollback with a small input delay. Each player publishes, in their
   presence in the room, the last 40 frames of their own buttons. The game
   never waits for the other player's buttons: it guesses them (the last ones
   it saw) and, when the real ones arrive and differ, it goes back to that
   frame from a saved state and runs the frames since then again. Each player
   loads their own copy of the ROM; only button masks travel. Every 120
   confirmed frames both compare a RAM checksum to spot a desync. */
const WIN = 40, MAXRB = 10, SLOTS = MAXRB + 2;
const net = {
  ns: null, ch: null, code: '', role: '', name: '', other: null, otherPeer: '',
  epoch: 0, playing: false, delay: 2, N: 0, recorded: -1,
  local: new Map(), remote: new Map(), used: new Map(), rconf: -1, verified: -1, hashes: new Map(), ck: null,
  stallSince: 0, lastSeen: 0, desync: false, unsub: null,
  rtt: 0, lastOtherT: 0, lastOtherAt: 0, lastEcho: 0, otherN: -1, otherNAt: 0, adv: 0, skipT: 0, uiTick: 0,
  ring: [], scratch: 0, ringSz: 0, ringMod: null, rbCount: 0, rbFrames: 0, rbRecent: 0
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
      let conn = null, other = null, otherId = '', peer, closed = false, lastSent = '', seq = 0, lastSeq = 0;
      const view = () => ({ peers: other ? [{ peer: otherId, isMe: false, sameTab: false, kind: 'viewer', presence: other }] : [], joined: [], left: [], updated: [] });
      const notify = () => subs.forEach(f => { try { f(view()); } catch (e) { console.warn(e); } });
      const fail = msg => errs.forEach(f => f(new Error(msg)));
      const send = () => {
        if (!conn || !conn.open) return;
        const txt = JSON.stringify(mine);
        if (txt === lastSent) return;
        lastSent = txt;
        try { conn.send('{"s":' + (++seq) + ',"p":' + txt + '}'); } catch (e) {}
      };
      const attach = c => {
        if (conn && conn.open && c !== conn) { c.on('open', () => c.close()); return; }
        conn = c; otherId = c.peer; lastSent = ''; lastSeq = 0;
        c.on('open', () => { send(); });
        c.on('data', d => {
          try {   /* the channel is unordered (no waiting for a lost packet): keep only newer messages */
            const v = JSON.parse(typeof d === 'string' ? d : '');
            if (v && typeof v.s === 'number' && v.s > lastSeq && v.p && typeof v.p === 'object') { lastSeq = v.s; other = v.p; notify(); }
          } catch (e) {}
        });
        c.on('close', () => { if (conn === c) { conn = null; other = null; notify(); } });
        c.on('error', () => {});
      };
      return new Promise((resolve, reject) => {
        peer = role === 'host' ? new Peer(id, { debug: 0 }) : new Peer({ debug: 0 });
        let opened = false;
        peer.on('open', () => {
          opened = true;
          if (role !== 'host') attach(peer.connect(id, { reliable: false, serialization: 'raw' }));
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
  $('shareCode').hidden = !(navigator.share && ns && ns.kind === 'peer' && !inFrame);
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
$('shareCode').addEventListener('click', () => {
  const url = inviteLink();
  try {
    navigator.share({ title: 'Arcade Retro', text: `Juega conmigo en Arcade Retro. Sala ${net.code}`, ...(url ? { url } : {}) }).catch(() => {});
  } catch (e) {}
});
$('delay').addEventListener('change', () => { netPublish(); renderConn(); });

function netPublish() {
  if (!net.ch) return;
  const from = Math.max(0, net.recorded - WIN + 1), inp = [];
  if (net.playing) for (let f = from; f <= net.recorded; f++) inp.push(net.local.get(f) | 0);
  const now = Math.round(performance.now());
  const np = { v: 2, code: net.code, role: net.role, name: net.name, hash: romKey || '', title: romName || '', sys: romSys || '',
    epoch: net.epoch, delay: net.playing ? net.delay : chosenDelay(), f: net.playing ? net.recorded : -1, i: inp, ck: net.ck,
    n: net.playing ? net.N : -1, t: now, e: net.lastOtherT ? [net.lastOtherT, Math.round(now - net.lastOtherAt)] : null };
  net.ch.presence({ np }).catch(() => {});
}
function readNp(p) {
  const np = p && p.presence && p.presence.np;
  if (!np || typeof np !== 'object' || np.v !== 2 || np.code !== net.code) return null;
  return np;
}
/* input delay: with rollback a small delay is enough; on a slow link a little
   more keeps corrections short. "auto" picks it from the measured ping. */
function chosenDelay() {
  const v = $('delay').value;
  if (v !== 'auto' && v !== '') return Math.max(0, Math.min(10, +v | 0));
  if (!net.rtt) return 2;
  const oneWay = net.rtt / 2 / (1000 / fps);
  return Math.max(1, Math.min(8, Math.ceil(oneWay) - (MAXRB - 4)));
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
    const now = performance.now(), x = net.other;
    net.lastSeen = now;
    if (x.t && x.t !== net.lastOtherT) { net.lastOtherT = x.t; net.lastOtherAt = now; }
    if (Array.isArray(x.e) && x.e[0] && x.e[0] !== net.lastEcho) {          // ping: our own time, sent back
      net.lastEcho = x.e[0];
      const r = now - x.e[0] - (x.e[1] || 0);
      if (r >= 0 && r < 5000) net.rtt = net.rtt ? net.rtt * 0.8 + r * 0.2 : r;
    }
    ingest(x);
    if (net.role === 'guest' && !net.playing && x.epoch && x.epoch !== net.epoch && x.f >= 0) {
      if (romBytes && x.hash === romKey) startNet(x.epoch, x.delay);
    }
  }
  renderNet();
}
function ingest(o) {
  if (!net.playing || o.epoch !== net.epoch || !Array.isArray(o.i) || typeof o.f !== 'number') return;
  const n = Math.min(o.i.length, 64), start = o.f - n + 1;
  for (let k = 0; k < n; k++) {
    const f = start + k;
    if (f > net.verified && !net.remote.has(f)) net.remote.set(f, (o.i[o.i.length - n + k] | 0) & 0xffff);
  }
  while (net.remote.has(net.rconf + 1)) net.rconf++;
  if (typeof o.n === 'number' && o.n >= 0) { net.otherN = o.n; net.otherNAt = performance.now(); }
  if (Array.isArray(o.ck) && net.hashes.has(o.ck[0]) && net.hashes.get(o.ck[0]) !== (o.ck[1] >>> 0)) net.desync = true;
}
/* the buttons the console has: anything else stays out of online play */
function sysMask() {
  const S = SYSTEMS[romSys];
  return S ? S.order.reduce((m, n) => m | (1 << B[n]), 0xF0) : 0xFFF;
}
function startNet(epoch, delay) {
  if (!romBytes || !bootRom(true)) { toast('No se pudo iniciar la partida en línea'); return; }
  const sz = M._emu_state_size();
  if (net.ringMod !== M || net.ringSz !== sz) {
    if (net.ringMod === M) for (const p of net.ring.concat(net.scratch || [])) M._free(p);
    net.ring = []; for (let i = 0; i < SLOTS; i++) net.ring.push(M._malloc(sz));
    net.scratch = M._malloc(sz); net.ringSz = sz; net.ringMod = M;
  }
  net.epoch = epoch; net.delay = Math.max(0, Math.min(10, delay | 0));
  net.N = 0; net.local.clear(); net.remote.clear(); net.used.clear(); net.hashes.clear(); net.ck = null; net.desync = false;
  for (let f = 0; f < net.delay; f++) net.local.set(f, 0);
  net.recorded = net.delay - 1; net.rconf = -1; net.verified = -1; net.otherN = -1; net.adv = 0;
  net.rbCount = 0; net.rbFrames = 0; net.rbRecent = 0;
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
  startNet(1 + Math.floor(Math.random() * 1e9), chosenDelay());
});
/* One frame of online play. The state at the start of every frame is kept, and
   saved and reloaded before running it (so anything a core keeps outside its
   save states starts the same way on both machines). When the other player's
   buttons for a frame are not here yet, their last known buttons stand in. */
function simFrame(live) {
  const f = net.N, slot = net.ring[f % SLOTS];
  M._emu_state_save(slot, net.ringSz); M._emu_state_load(slot, net.ringSz);
  const known = net.remote.get(f);
  const r = known !== undefined ? known : (net.remote.get(net.rconf) | 0);
  net.used.set(f, r);
  const l = net.local.get(f) | 0;
  M._emu_set_pad(0, net.role === 'host' ? l : r);
  M._emu_set_pad(1, net.role === 'host' ? r : l);
  M._emu_run(); pushAudio(live);
  net.N++;
}
/* rollback: their real buttons differ from the guess, so go back to that
   frame and run the frames since then again, now with the right buttons */
function rollback(from) {
  const end = net.N;
  M._emu_state_load(net.ring[from % SLOTS], net.ringSz);
  net.N = from;
  while (net.N < end) simFrame(false);
  net.rbCount++; net.rbFrames += end - from; net.rbRecent = performance.now();
}
/* frames whose inputs are final on both sides: check guesses, and every 120
   frames publish a checksum of the RAM after that frame */
function verify() {
  const top = Math.min(net.rconf, net.N - 1);
  while (net.verified < top) {
    const g = net.verified + 1;
    if (net.used.get(g) !== net.remote.get(g)) { rollback(g); continue; }
    net.verified = g;
    if (g % 120 === 0) {
      let h;
      if (g + 1 === net.N) h = M._emu_ram_hash() >>> 0;
      else {
        M._emu_state_save(net.scratch, net.ringSz);
        M._emu_state_load(net.ring[(g + 1) % SLOTS], net.ringSz);
        h = M._emu_ram_hash() >>> 0;
        M._emu_state_load(net.scratch, net.ringSz);
      }
      net.hashes.set(g, h); net.ck = [g, h];
      for (const k of net.hashes.keys()) if (k < g - 1200) net.hashes.delete(k);
    }
    net.remote.delete(g - 4); net.used.delete(g - 4); net.local.delete(g - WIN - 4);
  }
}
function netTick(dt, localMask) {
  const now = performance.now();
  if (now - net.lastSeen > 6000) { stopNet('Se perdió la conexión con tu amigo. Sigues jugando solo.'); return; }
  localMask &= sysMask();
  verify();
  acc += dt * fps / 1000;
  let budget = Math.floor(acc);
  /* stay in step with the other player: if we run ahead, give them a frame */
  if (net.otherN >= 0) {
    const theirs = net.otherN + ((now - net.otherNAt) + net.rtt / 2) / (1000 / fps);
    net.adv = net.adv * 0.9 + (net.N - theirs) * 0.1;
    if (net.adv > 1.5 && budget > 0 && now > (net.skipT || 0)) { budget--; net.skipT = now + 250; }
  }
  budget = Math.min(4, budget);
  let ran = 0;
  while (ran < budget) {
    const target = net.N + net.delay;
    while (net.recorded < target) { net.recorded++; net.local.set(net.recorded, localMask); }
    if (net.N > net.rconf + MAXRB) break;          // too far past what we know: wait for them
    simFrame(true); ran++;
  }
  acc = Math.max(0, Math.min(3, acc - ran));
  if (ran) { draw(); net.stallSince = 0; } else if (!net.stallSince) net.stallSince = now;
  netPublish();
  const badge = $('netBadge');
  const waiting = net.stallSince && now - net.stallSince > 400;
  const ping = net.rtt ? ` · ${Math.round(net.rtt)} ms` : '';
  const text = net.desync ? 'La partida se desincronizó: salgan y vuelvan a empezar' : waiting ? 'Esperando a tu amigo…' : `En línea · ${net.role === 'host' ? 'J1' : 'J2'}${ping}`;
  if (badge.textContent !== text) badge.textContent = text;
  badge.className = 'netbadge on' + (net.desync || waiting ? ' warn' : '');
  if (++net.uiTick % 30 === 0) renderConn();
}
/* how good the link is, from the ping */
function quality(rtt) {
  if (!rtt) return ['', 'Midiendo la conexión…'];
  const ms = Math.round(rtt);
  if (rtt < 80) return ['q4', `Conexión excelente · ${ms} ms`];
  if (rtt < 150) return ['q3', `Conexión buena · ${ms} ms`];
  if (rtt < 250) return ['q2', `Conexión regular · ${ms} ms: puede haber pequeños saltos`];
  return ['q1', `Conexión lenta · ${ms} ms: puede haber saltos`];
}
function renderConn() {
  const [cls, text] = net.other ? quality(net.rtt) : ['', 'Sin conectar todavía'];
  const sig = $('netSig'); if (sig.className !== 'sig ' + cls) sig.className = 'sig ' + cls;
  let line = text;
  if (net.playing) line += ` · retardo ${net.delay} ${net.delay === 1 ? 'cuadro' : 'cuadros'}` + (net.rbCount ? ` · ${net.rbCount} correcciones` : '');
  else if ($('delay').value === 'auto' && net.role === 'host') line += ` · retardo automático: ${chosenDelay()}`;
  if ($('netPing').textContent !== line) $('netPing').textContent = line;
}
function renderNet() {
  if ($('netRoom').hidden) return;
  const me = `<div class="player"><span class="n p${net.role === 'host' ? 1 : 2}">${net.role === 'host' ? 1 : 2}</span><div>${esc(net.name)} (tú)<small>${romKey ? esc(romName) : 'Sin juego cargado'}</small></div>${romKey ? '<span class="ready">Listo</span>' : ''}</div>`;
  let them;
  const same = !!(net.other && romKey && net.other.hash === romKey);
  if (net.other) {
    const nm = String(net.other.name || 'Tu amigo').slice(0, 20);
    const what = !net.other.hash ? 'Aún no carga el juego' : same ? '<span class="ok">Mismo juego que tú</span>' : (romKey ? `<span class="bad">Tiene otro juego: ${esc(String(net.other.title || '').slice(0, 40))}</span>` : esc(String(net.other.title || '').slice(0, 40)));
    them = `<div class="player"><span class="n p${net.role === 'host' ? 2 : 1}">${net.role === 'host' ? 2 : 1}</span><div>${esc(nm)}<small>${what}</small></div>${net.other.hash ? '<span class="ready">Listo</span>' : ''}</div>`;
  } else {
    them = `<div class="player wait"><span class="n p${net.role === 'host' ? 2 : 1}">${net.role === 'host' ? 2 : 1}</span><div>Esperando a tu amigo…<small>${inviteLink() ? 'Envíale el enlace de la sala' : 'Pásale el código de la sala'}</small></div></div>`;
  }
  const html = net.role === 'host' ? me + them : them + me;
  if ($('netPlayers').innerHTML !== html) $('netPlayers').innerHTML = html;
  const step = net.playing ? 3 : !net.other ? 1 : !same ? 2 : 3;
  for (let i = 1; i <= 3; i++) {
    const li = $('ns' + i), cls = i < step || (net.playing && i === 3) ? 'done' : i === step ? 'now' : '';
    if (li.className !== cls) li.className = cls;
  }
  let status;
  if (net.playing) status = 'Jugando en línea. Tus botones responden al instante; si la jugada de tu amigo llega tarde, el juego se corrige solo.';
  else if (!romKey && net.other && net.other.title) {
    const os = SYSTEMS[net.other.sys];
    status = `Carga tu copia de «${String(net.other.title).slice(0, 40)}»${os ? ` (${os.name})` : ''} para empezar.`;
  }
  else if (!romKey) status = 'Carga el juego antes de empezar.';
  else if (!net.other) status = inviteLink() ? 'Copia el enlace y envíaselo a tu amigo. Cuando entre, aparecerá aquí.' : 'Cuando tu amigo entre con el código, aparecerá aquí.';
  else if (!same) status = 'Los dos tienen que cargar exactamente la misma ROM.';
  else if (net.role === 'host') status = $('autoStart').checked ? 'Todo listo. La partida empieza en un momento…' : 'Todo listo. Pulsa Empezar partida.';
  else status = 'Todo listo. La partida empieza en un momento…';
  $('netStatus').textContent = status;
  const one = SYSTEMS[romSys || (net.other && net.other.sys)];
  $('netOne').textContent = one && one.pads === 1 ? `${one.name} tiene un solo mando: en línea, el jugador 1 controla el juego y el otro ve la misma partida.` : '';
  if (same && !net.playing && net.role === 'host' && $('autoStart').checked) {
    if (!net.autoT) net.autoT = setTimeout(() => {
      net.autoT = 0;
      if (!net.playing && net.other && romKey && net.other.hash === romKey && $('autoStart').checked) startNet(1 + Math.floor(Math.random() * 1e9), chosenDelay());
    }, 1500);
  } else if (net.autoT) { clearTimeout(net.autoT); net.autoT = 0; }
  $('startNet').hidden = net.role !== 'host';
  $('startNet').disabled = !same || net.playing;
  $('startNet').textContent = net.playing ? 'Jugando' : 'Empezar partida';
  $('delayField').hidden = net.role !== 'host' || net.playing;
  renderConn();
}

/* ---------------- views: home menu and play ---------------- */
function showView(v) {
  if (view === v) return;
  view = v;
  $('home').hidden = v !== 'home'; $('play').hidden = v !== 'play';
  keyMask[1] = keyMask[2] = 0; fast = false; last = 0;
  if (v === 'home') { document.title = 'Arcade Retro'; renderLibrary(); renderCards(); }
  try { scrollTo(0, 0); } catch (e) {}
}
function applySystem() {
  const S = SYSTEMS[curSys];
  document.documentElement.style.setProperty('--sys', S ? S.color : '#9b7bea');
  $('sysTitle').textContent = S ? S.name : 'Elige tu juego';
  $('sysSub').textContent = S ? `${S.core}, de código abierto, en WebAssembly. Tus juegos no salen de tu navegador.` : 'Carga una ROM de cualquier consola y la reconozco sola.';
  $('sysArt').innerHTML = S ? ART[curSys] : '';
  $('dropTitle').textContent = S ? `Inserta un cartucho de ${S.short}` : 'Inserta un cartucho';
  $('dropText').textContent = `Arrastra aquí tu archivo ${(S ? S.exts : ALL_EXTS).map(x => '.' + x).join(' ')} o elígelo desde tu equipo.`;
  if (!running || romSys !== curSys) setAspect(S ? S.ar : 4 / 3);
  document.title = S ? `${S.short} · Arcade Retro` : 'Arcade Retro';
  for (const b of document.querySelectorAll('#touch button[data-b]')) {
    const bit = +b.dataset.b;
    if (bit >= 4 && bit <= 7) continue;
    const name = BIT_NAME[bit], lab = S ? S.btn[name] : (BTN_ORDER.find(x => x[0] === name) || [])[1];
    b.hidden = !lab;
    if (lab) b.textContent = lab;
  }
  renderBinds(); renderLocalPlayers(); renderSlots();
}
/* open a console's screen. loading=true when a game is about to go in */
function enterSystem(sys, loading) {
  if (net.playing && sys !== romSys) { toast('Sal de la partida en línea para cambiar de consola'); return false; }
  if (!loading && romSys && sys !== romSys) { saveSram(); clearGame(); }
  curSys = sys;
  applySystem();
  showView('play');
  if (!(running && sys === romSys)) $('drop').classList.remove('hide');
  if (sys) prepCore(sys); else note('Sirve cualquier consola: reconozco el juego por su archivo.');
  return true;
}
function renderCards() {
  $('cards').innerHTML = SYS_IDS.map(id => {
    const S = SYSTEMS[id], now = romSys === id && romKey;
    return `<li><button class="card" data-sys="${id}" style="--c:${S.color}">` +
      `<span class="art">${ART[id]}</span><span class="cn">${esc(S.name)}</span>` +
      `<span class="cm">${esc(S.maker)} · ${S.year}</span>` +
      `<span class="ce">Emulador ${esc(S.core)} · ${esc(S.lic)}</span>` +
      `<span class="chips">${S.exts.slice(0, 6).map(x => `<i>.${x}</i>`).join('')}</span>` +
      `<span class="go">${now ? 'Seguir con ' + esc(romName.slice(0, 24)) : 'Jugar'} <b aria-hidden="true">▶</b></span></button></li>`;
  }).join('');
}
$('cards').addEventListener('click', e => {
  const b = e.target.closest('[data-sys]');
  if (b) { ensureAudio(); enterSystem(b.dataset.sys); }
});
function cardEls() { return [...document.querySelectorAll('#cards .card')]; }
function focusCard(sys) {
  const c = cardEls(), el = c.find(x => x.dataset.sys === sys) || c[0];
  if (el) el.focus();
}
function moveCard(dir) {
  const c = cardEls();
  if (!c.length) return;
  const cur = c.indexOf(document.activeElement);
  if (cur < 0) { c[0].focus(); return; }
  if (dir === 'l' || dir === 'r') { c[(cur + (dir === 'r' ? 1 : -1) + c.length) % c.length].focus(); return; }
  const r0 = c[cur].getBoundingClientRect();
  let best = null, bd = 1e9;
  for (const el of c) {
    const r = el.getBoundingClientRect(), dy = dir === 'd' ? r.top - r0.top : r0.top - r.top;
    if (dy < 10) continue;
    const d = dy * 3 + Math.abs(r.left - r0.left);
    if (d < bd) { bd = d; best = el; }
  }
  if (best) best.focus();
}
const ARROWS = { ArrowLeft: 'l', ArrowRight: 'r', ArrowUp: 'u', ArrowDown: 'd' };
function homeKey(e) {
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  const t = e.target, onCard = t && t.closest && t.closest('#cards .card');
  const free = !(t && t.closest && t.closest('button,input,a,select,summary'));
  if (ARROWS[e.key] && (onCard || free)) { e.preventDefault(); moveCard(ARROWS[e.key]); }
  else if (e.key === 'Enter' && free) { e.preventDefault(); focusCard(curSys); }
}
/* a gamepad moves through the menu too: stick or cross to move, A or Start to pick */
let padPrev = 0, padHeld = 0;
function homePad() {
  const g = gamepads[0];
  if (!g) { padPrev = 0; return; }
  const bt = i => !!(g.buttons[i] && g.buttons[i].pressed);
  const [x = 0, y = 0] = g.axes;
  let m = 0;
  if (bt(14) || x < -0.5) m |= 1; if (bt(15) || x > 0.5) m |= 2;
  if (bt(12) || y < -0.5) m |= 4; if (bt(13) || y > 0.5) m |= 8;
  if (bt(0) || bt(1) || bt(9)) m |= 16;
  const now = performance.now(), fresh = m & ~padPrev;
  if (fresh) padHeld = now + 380;
  let act = fresh;
  if (!fresh && (m & 15) && now > padHeld) { act = m & 15; padHeld = now + 140; }
  padPrev = m;
  if (act & 1) moveCard('l'); else if (act & 2) moveCard('r'); else if (act & 4) moveCard('u'); else if (act & 8) moveCard('d');
  if (act & 16) {
    const a = document.activeElement;
    if (a && a.classList && a.classList.contains('card')) a.click(); else focusCard(curSys);
  }
}
$('startBtn').addEventListener('click', () => focusCard(curSys));
function openOnline() {
  if (!enterSystem(romSys || curSys || null)) return false;
  selectTab($('t-multi')); setMode(true);
  return true;
}
$('hOnline').addEventListener('click', () => {
  if (!openOnline()) return;
  if (net.ns && !net.ch) netEnter(randCode(), 'host');
});
$('hJoin').addEventListener('click', () => {
  const c = $('hJoinCode').value.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (c.length < 4) { toast('Escribe el código que te pasó tu amigo'); return; }
  if (!openOnline()) return;
  $('joinCode').value = c;
  if (net.ns && !net.ch) netEnter(c, 'guest');
});
$('hJoinCode').addEventListener('keydown', e => { if (e.key === 'Enter') $('hJoin').click(); });
$('homeBtn').addEventListener('click', () => {
  if (net.playing) { toast('Sal de la partida en línea para volver al inicio'); return; }
  showView('home'); setTimeout(() => focusCard(curSys));
});
$('credits').innerHTML = SYS_IDS.map(id => {
  const S = SYSTEMS[id];
  return `<li>${badge(id)}<span><b>${esc(S.core)}</b> para ${esc(S.name)}<small><a href="https://github.com/${S.repo}" target="_blank" rel="noopener">github.com/${S.repo}</a> · ${esc(S.lic)} · <a href="licenses/${id}.txt" target="_blank" rel="noopener">leer la licencia</a></small></span></li>`;
}).join('');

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
renderCards(); renderLibrary(); renderLocalPlayers();
if (invite) enterSystem(null); else $('home').hidden = false;
}
