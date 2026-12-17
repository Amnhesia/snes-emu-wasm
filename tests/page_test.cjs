// Runs web/app.js in Node against a tiny fake DOM, to check the page logic:
// core start-up, loading a ROM through the file input, the frame loop,
// keyboard input and save states. Usage: node page_test.cjs <web dir> <rom> [nowasm]
const fs = require('fs'), path = require('path'), vm = require('vm');
const [webDir, romFile, mode] = process.argv.slice(2);
const listeners = {};
const on = (map, t, f) => (map[t] = map[t] || []).push(f);
function el(id) {
  const ls = {};
  return { id, ls, value: id === 'vol' ? '70' : id === 'slot' ? '1' : '', disabled: false, textContent: '', innerHTML: '',
    dataset: {}, width: 256, height: 224, files: [],
    classList: { add() {}, remove() {}, toggle() {} },
    addEventListener: (t, f) => on(ls, t, f), click() {}, closest: () => null,
    getContext: () => ({ putImageData: img => { lastImg = img; frames++; } }),
    requestFullscreen: () => Promise.resolve(), appendChild() {} };
}
let lastImg = null, frames = 0;
const els = {};
const rafs = [];
const g = {
  console, setTimeout, clearTimeout, setInterval: () => 0, Math, Promise, Uint8Array, Uint8ClampedArray, Float32Array,
  WebAssembly: mode === 'nowasm' ? undefined : WebAssembly,
  crypto: globalThis.crypto, navigator: { getGamepads: () => [] },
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
    createElement: () => ({}),
    body: { appendChild(s) {
      setTimeout(() => {
        try {
          const code = fs.readFileSync(path.join(webDir, s.src), 'utf8');
          vm.runInContext(code + '\n;globalThis.SnesCore = SnesCore;', ctx);
          s.onload();
        } catch (e) { s.onerror(e); }
      });
    } }
  }
};
g.window = g; g.globalThis = g;
const ctx = vm.createContext(g);
vm.runInContext(fs.readFileSync(path.join(webDir, 'app.js'), 'utf8'), ctx);
const wait = ms => new Promise(r => setTimeout(r, ms));
let t = 0;
async function runFrames(n) { for (let i = 0; i < n; i++) { t += 1000 / 60; const f = rafs.splice(0); f.forEach(fn => fn(t)); await wait(0); } }
const center = () => { const d = lastImg.data, w = lastImg.width, h = lastImg.height, o = ((h >> 1) * w + (w >> 1)) * 4; return [d[o], d[o + 1], d[o + 2]]; };
const key = (type, code) => (listeners[type] || []).forEach(f => f({ code, preventDefault() {}, target: { closest: () => null } }));
(async () => {
  await wait(1500);
  console.log('note:', els.coreNote.textContent);
  const rom = fs.readFileSync(romFile);
  els.file.files = [{ name: 'test.sfc', arrayBuffer: async () => rom.buffer.slice(rom.byteOffset, rom.byteOffset + rom.length) }];
  els.file.ls.change[0]({ target: els.file });
  await wait(500);
  console.log('game:', els.gameName.textContent, 'buttons enabled:', !els.saveBtn.disabled);
  await runFrames(30);
  console.log('frames drawn', frames, 'size', lastImg.width + 'x' + lastImg.height, 'center', center());
  key('keydown', 'KeyX'); await runFrames(5);
  console.log('X held (A):', center());
  key('keydown', 'KeyK'); await wait(100);
  key('keyup', 'KeyX'); await runFrames(5);
  console.log('released:', center(), 'badge:', els.badge.textContent);
  key('keydown', 'KeyJ'); await wait(100); console.log('badge:', els.badge.textContent);
  await runFrames(1); console.log('frame after loading the state:', center());
  process.exit(0);
})();
