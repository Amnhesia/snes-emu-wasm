#!/usr/bin/env bash
# Builds the snes9x libretro core and the browser glue with Emscripten.
# Output: web/snes9x.js + web/snes9x.wasm (WebAssembly build)
#         web/snes9x-asmjs.js            (plain-JS fallback, no WebAssembly)
# Needs: git, make, and an activated Emscripten SDK (emcc on PATH),
#        or EMSDK pointing at an emsdk checkout.
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
SNES9X_REPO="https://github.com/libretro/snes9x.git"
SNES9X_COMMIT="af870e0e46e02c64818d02db221040cc06d4aafc"
WORK="${WORK:-$HERE/.build}"

if ! command -v emcc >/dev/null; then
  if [ -n "${EMSDK:-}" ]; then source "$EMSDK/emsdk_env.sh" >/dev/null; fi
fi
command -v emcc >/dev/null || { echo "emcc not found: install/activate emsdk" >&2; exit 1; }

mkdir -p "$WORK"
if [ ! -d "$WORK/snes9x/.git" ]; then
  git clone https://github.com/libretro/snes9x.git "$WORK/snes9x"
fi
git -C "$WORK/snes9x" fetch --depth 1 origin "$SNES9X_COMMIT" 2>/dev/null || true
git -C "$WORK/snes9x" checkout -q "$SNES9X_COMMIT"

# 1) The core, as a static archive.
emmake make -C "$WORK/snes9x/libretro" platform=emscripten -j"$(nproc)"
# The Makefile names the archive .bc; emcc wants .a for an archive.
CORE="$WORK/libsnes9x_core.a"
cp "$WORK/snes9x/libretro/snes9x_libretro_emscripten.bc" "$CORE"

# 2) The libretro-common pieces a statically linked frontend must supply
#    (Makefile.common leaves them out when STATIC_LINKING=1).
LRC="$WORK/snes9x/libretro/libretro-common"
INC=(-I"$WORK/snes9x/libretro" -I"$LRC/include")
OBJ="$WORK/obj"; mkdir -p "$OBJ"
LRC_SRC=(compat/compat_posix_string.c compat/compat_strcasestr.c compat/compat_snprintf.c
  compat/compat_strl.c compat/fopen_utf8.c encodings/encoding_utf.c encodings/encoding_crc32.c
  encodings/encoding_deflate.c features/features_cpu.c file/file_path.c file/file_path_io.c
  streams/file_stream.c streams/file_stream_transforms.c string/rstrtod.c string/stdstring.c
  time/rtime.c vfs/vfs_implementation.c vfs/vfs_hybrid.c file/retro_dirent.c)
LRC_OBJ=()
for f in "${LRC_SRC[@]}"; do
  o="$OBJ/$(echo "$f" | tr / _).o"
  emcc -O3 "${INC[@]}" -c "$LRC/$f" -o "$o"
  LRC_OBJ+=("$o")
done
# 3) Our glue, compiled as C so its exported names are not mangled.
emcc -O3 "${INC[@]}" -c "$HERE/src/glue.c" -o "$OBJ/glue.o"

EXPORTS='["_emu_init","_emu_load","_emu_run","_emu_reset","_emu_set_pad","_emu_video_ptr","_emu_video_w","_emu_video_h","_emu_audio_ptr","_emu_audio_frames","_emu_audio_clear","_emu_fps","_emu_sample_rate","_emu_aspect","_emu_state_size","_emu_state_save","_emu_state_load","_emu_sram_ptr","_emu_sram_size","_emu_ram_hash","_malloc","_free"]'
COMMON=(-O3 "$OBJ/glue.o" "$CORE" "${LRC_OBJ[@]}"
  -sMODULARIZE=1 -sEXPORT_NAME=SnesCore
  -sEXPORTED_FUNCTIONS="$EXPORTS"
  -sEXPORTED_RUNTIME_METHODS='["HEAPU8","HEAP16","HEAPU32"]'
  -sALLOW_MEMORY_GROWTH=1 -sINITIAL_MEMORY=67108864
  -sDYNAMIC_EXECUTION=0 -sENVIRONMENT=web,worker,node
  -sSTACK_SIZE=1048576)

# 4) WebAssembly build.
em++ "${COMMON[@]}" -o "$HERE/web/snes9x.js"
# 5) Fallback for browsers or pages where WebAssembly is blocked.
em++ "${COMMON[@]}" -sWASM=0 -o "$HERE/web/snes9x-asmjs.js"

cp "$WORK/snes9x/LICENSE" "$HERE/web/snes9x-LICENSE.txt"
ls -l "$HERE/web"
