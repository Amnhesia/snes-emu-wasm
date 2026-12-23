// Checks that a core can be used for rollback online play: going back to a
// saved state and running the same frames again with the right inputs must
// give exactly what a straight run gives. Two copies of the core run the same
// random inputs for both pads; the second one keeps guessing the remote pad
// wrong, then rolls back up to 8 frames and replays with the real input, as
// the page does when a late input arrives. Also times a save + load.
// Like the page, both copies save and reload the state before every frame, so
// whatever a core keeps outside its save states is reset the same way on both.
// Usage: node rollback_test.cjs <cores/xxx.js> <rom>   (prints "PASS" or "FAIL")
const fs = require('fs');
const path = require('path');
const [coreFile, romFile] = process.argv.slice(2);
const factory = require(path.resolve(coreFile));
const rom = fs.readFileSync(romFile);
async function boot() {
  const M = await factory();
  M._emu_init();
  const p = M._malloc(rom.length); M.HEAPU8.set(rom, p);
  const name = Buffer.from(path.basename(romFile) + '\0');
  const np = M._malloc(name.length); M.HEAPU8.set(name, np);
  if (!M._emu_load(p, rom.length, np)) throw new Error('load failed');
  return M;
}
let seed = 12345;
const rnd = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
(async () => {
  const A = await boot(), Bm = await boot();
  /* only the buttons each console has, as the page sends: Gambatte reads X and Y
     as turbo buttons whose counters are not in its save states */
  const id = (coreFile.match(/([a-z0-9]+)(-asmjs)?\.js$/) || [])[1];
  const MASK = { gb: 0x0FD | 0x100, nes: 0x0FD | 0x100, a26: 0xFFF, a78: 0xFFF }[id] || 0xFFF;
  const N = 600, inA = [], inB = [];
  let a = 0, b = 0;
  for (let f = 0; f < N; f++) {
    if (rnd() < 0.15) a = (rnd() * 4096) & MASK;
    if (rnd() < 0.15) b = (rnd() * 4096) & MASK;
    inA.push(a); inB.push(b);
  }
  const ref = [], szA = A._emu_state_size(), bufA = A._malloc(szA);
  for (let f = 0; f < N; f++) {
    A._emu_state_save(bufA, szA); A._emu_state_load(bufA, szA);
    A._emu_set_pad(0, inA[f]); A._emu_set_pad(1, inB[f]); A._emu_run(); A._emu_audio_clear();
    ref.push(A._emu_ram_hash() >>> 0);
  }
  /* B: pad 2 input arrives 1-8 frames late; until then B guesses the last known one */
  const sz = Bm._emu_state_size(), RING = 10;
  const ring = []; for (let i = 0; i < RING; i++) ring.push(Bm._malloc(sz));
  const got = [];
  let known = -1, rollbacks = 0, replayed = 0, saveMs = 0, loadMs = 0, saves = 0, loads = 0;
  const guess = f => inB[Math.min(f, known)] ?? 0;
  const used = [];
  for (let f = 0; f < N; f++) {
    const lag = 1 + ((rnd() * 8) | 0);
    const newKnown = Math.max(known, f - lag);
    if (newKnown > known) {
      let from = -1;
      for (let g = known + 1; g <= newKnown; g++) if (g < f && used[g] !== inB[g]) { from = g; break; }
      known = newKnown;
      if (from >= 0) {
        rollbacks++;
        let t = performance.now(); Bm._emu_state_load(ring[from % RING], sz); loadMs += performance.now() - t; loads++;
        for (let g = from; g < f; g++) {
          t = performance.now(); Bm._emu_state_save(ring[g % RING], sz); saveMs += performance.now() - t; saves++;
          Bm._emu_state_load(ring[g % RING], sz);
          used[g] = guess(g);
          Bm._emu_set_pad(0, inA[g]); Bm._emu_set_pad(1, used[g]); Bm._emu_run(); Bm._emu_audio_clear();
          got[g] = Bm._emu_ram_hash() >>> 0; replayed++;
        }
      }
    }
    const t = performance.now(); Bm._emu_state_save(ring[f % RING], sz); saveMs += performance.now() - t; saves++;
    Bm._emu_state_load(ring[f % RING], sz);
    used[f] = guess(f);
    Bm._emu_set_pad(0, inA[f]); Bm._emu_set_pad(1, used[f]); Bm._emu_run(); Bm._emu_audio_clear();
    got[f] = Bm._emu_ram_hash() >>> 0;
  }
  /* compare only frames whose inputs were right when they last ran */
  let same = 0, diff = 0, firstDiff = -1;
  for (let f = 0; f < N; f++) {
    if (used[f] !== inB[f]) continue;
    let allRight = true;
    for (let g = 0; g <= f; g++) if (used[g] !== inB[g]) { allRight = false; break; }
    if (!allRight) continue;
    if (got[f] === ref[f]) same++; else { diff++; if (firstDiff < 0) firstDiff = f; }
  }
  const ok = diff === 0 && same > 100 && rollbacks > 20;
  console.log(`${path.basename(coreFile)}: state ${sz} bytes, ${rollbacks} rollbacks, ${replayed} frames replayed; ` +
    `${same} frames match a straight run, ${diff} differ${diff ? ' (first at ' + firstDiff + ')' : ''}; ` +
    `save ${(saveMs / saves).toFixed(3)} ms, load ${(loadMs / Math.max(1, loads)).toFixed(3)} ms`);
  console.log(ok ? '  PASS' : '  FAIL');
  process.exit(ok ? 0 : 1);
})().catch(e => { console.error(e); console.log('  FAIL'); process.exit(1); });
