// Headless check of the core: boots the test ROM, reads pixels, presses a
// button, round-trips a save state. Usage: node node_test.cjs <core.js> <rom>
const fs = require('fs');
const path = require('path');
const [coreFile, romFile] = process.argv.slice(2);
const SnesCore = require(path.resolve(coreFile));
(async () => {
  const M = await SnesCore();
  M._emu_init();
  const rom = fs.readFileSync(romFile);
  const p = M._malloc(rom.length);
  M.HEAPU8.set(rom, p);
  const ok = M._emu_load(p, rom.length);
  console.log('load', ok, 'fps', M._emu_fps().toFixed(3), 'rate', M._emu_sample_rate());
  const px = () => {
    const w = M._emu_video_w(), h = M._emu_video_h();
    const v = M.HEAPU32[(M._emu_video_ptr() >> 2) + (h >> 1) * w + (w >> 1)];
    return { w, h, rgb: [v & 255, (v >> 8) & 255, (v >> 16) & 255] };
  };
  let samples = 0;
  const t0 = Date.now();
  for (let i = 0; i < 60; i++) { M._emu_run(); samples += M._emu_audio_frames(); M._emu_audio_clear(); }
  console.log('60 frames in', Date.now() - t0, 'ms; audio frames', samples, 'pixel', JSON.stringify(px()));
  M._emu_set_pad(0, 1 << 8); // RETRO_DEVICE_ID_JOYPAD_A
  for (let i = 0; i < 5; i++) M._emu_run();
  console.log('A held: pixel', JSON.stringify(px()));
  const sz = M._emu_state_size();
  const sp = M._malloc(sz);
  console.log('state size', sz, 'save', M._emu_state_save(sp, sz));
  M._emu_set_pad(0, 0);
  for (let i = 0; i < 5; i++) M._emu_run();
  console.log('released: pixel', JSON.stringify(px()));
  console.log('load state', M._emu_state_load(sp, sz));
  M._emu_set_pad(0, 1 << 8);
  M._emu_run(); M._emu_run();
  console.log('after state load + A: pixel', JSON.stringify(px()));
})();
