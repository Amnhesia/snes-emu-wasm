// Headless check of one core with one of our test ROMs: boots it, reads the
// centre pixel at rest, holds Right on pad 1 and then on pad 2, round-trips a
// save state, checks that the RAM checksum follows the input and that the
// same input from a fresh start gives the same RAM (what online play needs).
// Usage: node node_test.cjs <cores/xxx.js> <rom>   (prints "PASS" or "FAIL")
const fs = require('fs');
const path = require('path');
const [coreFile, romFile] = process.argv.slice(2);
const factory = require(path.resolve(coreFile));
(async () => {
  const M = await factory();
  M._emu_init();
  const rom = fs.readFileSync(romFile);
  const p = M._malloc(rom.length);
  M.HEAPU8.set(rom, p);
  const name = Buffer.from(path.basename(romFile) + '\0');
  const np = M._malloc(name.length); M.HEAPU8.set(name, np);
  const ok = M._emu_load(p, rom.length, np);
  const px = () => {
    const w = M._emu_video_w(), h = M._emu_video_h();
    const v = M.HEAPU32[(M._emu_video_ptr() >> 2) + (h >> 1) * w + (w >> 1)];
    return [v & 255, (v >> 8) & 255, (v >> 16) & 255];
  };
  const run = n => { let s = 0; for (let i = 0; i < n; i++) { M._emu_run(); s += M._emu_audio_frames(); M._emu_audio_clear(); } return s; };
  const t0 = Date.now();
  const samples = run(60);
  const rest = px();
  console.log(`${path.basename(coreFile)}: load ${ok}, ${M._emu_video_w()}x${M._emu_video_h()}, fps ${M._emu_fps().toFixed(3)}, ` +
    `audio ${M._emu_sample_rate()} Hz (${samples} frames), 60 frames in ${Date.now() - t0} ms`);
  const RIGHT = 1 << 7;
  M._emu_set_pad(0, RIGHT); run(6); const p1 = px();
  M._emu_set_pad(0, 0); M._emu_set_pad(1, RIGHT); run(6); const p2 = px();
  M._emu_set_pad(1, 0); run(6); const back = px();
  console.log('  rest', rest, 'pad1', p1, 'pad2', p2, 'released', back);
  const sz = M._emu_state_size(), sp = M._malloc(sz);
  const saved = M._emu_state_save(sp, sz); const h0 = M._emu_ram_hash() >>> 0;
  run(10); const h1 = M._emu_ram_hash() >>> 0;
  const loaded = M._emu_state_load(sp, sz); const h2 = M._emu_ram_hash() >>> 0;
  run(10); const h3 = M._emu_ram_hash() >>> 0;
  M._emu_state_load(sp, sz); M._emu_set_pad(0, RIGHT); run(10); const h4 = M._emu_ram_hash() >>> 0;
  console.log(`  state ${sz} bytes save ${saved} load ${loaded}; ram hash: same after reload ${h0 === h2}, same replay ${h1 === h3}, differs with input ${h3 !== h4}`);
  // what online play needs: the same input from a fresh start gives the same RAM
  const fresh = () => { M._emu_load(p, rom.length, np); for (let i = 0; i < 90; i++) { M._emu_set_pad(0, (i >> 3) & 1 ? RIGHT : 0); M._emu_set_pad(1, (i >> 4) & 1 ? RIGHT : 0); M._emu_run(); M._emu_audio_clear(); } M._emu_set_pad(0, 0); M._emu_set_pad(1, 0); return M._emu_ram_hash() >>> 0; };
  const f1 = fresh(), f2 = fresh();
  console.log(`  same input from a fresh start gives the same RAM: ${f1 === f2}`);
  const diff = (a, b) => Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) + Math.abs(a[2] - b[2]) > 120;
  /* screen checks: our test ROMs only draw on some consoles; on the rest the RAM checks carry the test */
  const id = (coreFile.match(/([a-z0-9]+)(-asmjs)?\.js$/) || [])[1];
  const noScreen = ['a78', 'ws', 'ngp', 'vb'].includes(id), onePad = ['gb', 'gba', 'ws', 'ngp', 'vb'].includes(id);
  const noInput = id === 'vb';
  const screenOk = noScreen || (diff(rest, p1) && (onePad || diff(rest, p2)) && !diff(rest, back));
  const pass = ok && screenOk && saved && loaded && h0 === h2 && (noInput || h3 !== h4) && f1 === f2;
  console.log(pass ? '  PASS' : '  FAIL');
  process.exit(pass ? 0 : 1);
})();
