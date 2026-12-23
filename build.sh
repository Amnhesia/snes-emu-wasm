#!/usr/bin/env bash
# Builds the emulator cores (open-source libretro cores from GitHub, each at a
# fixed commit) and links each one with the browser glue (src/glue.c).
# Output, per system id:  web/cores/<id>.js + <id>.wasm   (WebAssembly)
#                         web/cores/<id>-asmjs.js         (plain-JS fallback)
#                         web/licenses/<id>.txt           (the core's license)
# Usage: bash build.sh            (all cores)
#        bash build.sh nes gb     (only some)
# Needs: git, make, and an activated Emscripten SDK (emcc on PATH),
#        or EMSDK pointing at an emsdk checkout.
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
WORK="${WORK:-$HERE/.build}"

# id | repository | commit | makefile | archive the makefile writes | license file | JS factory name
#    | extra C files from the core's tree that its makefile leaves out
CORES=(
  "snes|https://github.com/libretro/snes9x.git|af870e0e46e02c64818d02db221040cc06d4aafc|libretro/Makefile|libretro/snes9x_libretro_emscripten.bc|LICENSE|CoreSnes"
  "nes|https://github.com/libretro/libretro-fceumm.git|fb919fb6fa881aaa6279b765d480220579e5c606|Makefile.libretro|fceumm_libretro_emscripten.bc|Copying|CoreNes"
  "gb|https://github.com/libretro/Gambatte-libretro.git|c29be25df4e65241cb91830f138e2ef93a4cbdbd|Makefile.libretro|gambatte_libretro_emscripten.bc|COPYING|CoreGb"
  "gba|https://github.com/libretro/vba-next.git|3368846492beb2632d8d6b013582abb3b720689e|Makefile.libretro|vba_next_libretro_emscripten.bc|LICENSE|CoreGba|libretro-common/memalign.c"
  "md|https://github.com/libretro/Genesis-Plus-GX.git|51348f65738b0c75f4b8b4488fbc67645e3769af|Makefile.libretro|genesis_plus_gx_libretro_emscripten.bc|LICENSE.txt|CoreMd"
  "pce|https://github.com/libretro/beetle-pce-fast-libretro.git|2e08e70fdb558ad865b738d48ffab5b03c4716e7|Makefile|mednafen_pce_fast_libretro_emscripten.bc|COPYING|CorePce"
  "a26|https://github.com/libretro/stella2014-libretro.git|7d1361e407e63f29e52892655069e5fb4096e691|Makefile|stella2014_libretro_emscripten.bc|stella/license.txt|CoreA26"
  "a78|https://github.com/libretro/prosystem-libretro.git|8a88014287c7a01cd568067e5a557d0a2b2a051f|Makefile|prosystem_libretro_emscripten.bc|License.txt|CoreA78"
  "ngp|https://github.com/libretro/beetle-ngp-libretro.git|a50d5ac288a81f2104ddf43195a4efdd15c72227|Makefile|mednafen_ngp_libretro_emscripten.bc|COPYING|CoreNgp"
  "ws|https://github.com/libretro/beetle-wswan-libretro.git|4b01295838ea89e3f1355bbe4cb5cf98aa6108cd|Makefile|mednafen_wswan_libretro_emscripten.bc|COPYING|CoreWs"
  "vb|https://github.com/libretro/beetle-vb-libretro.git|3d8052cfee21bf3987545edc684c37f150155d4f|Makefile|mednafen_vb_libretro_emscripten.bc|COPYING|CoreVb"
)
WANT=("$@")

if ! command -v emcc >/dev/null; then
  if [ -n "${EMSDK:-}" ]; then source "$EMSDK/emsdk_env.sh" >/dev/null; fi
fi
command -v emcc >/dev/null || { echo "emcc not found: install/activate emsdk" >&2; exit 1; }
mkdir -p "$WORK" "$HERE/web/cores" "$HERE/web/licenses"
OBJ="$WORK/obj"; mkdir -p "$OBJ"

fetch() { # dir repo commit
  if [ ! -d "$WORK/$1/.git" ]; then git clone -q "$2" "$WORK/$1"; fi
  git -C "$WORK/$1" fetch -q --depth 1 origin "$3" 2>/dev/null || true
  git -C "$WORK/$1" checkout -q "$3"
}

# libretro-common pieces a statically linked frontend must supply (the core
# makefiles leave them out with STATIC_LINKING=1), taken from snes9x's copy.
fetch snes "https://github.com/libretro/snes9x.git" af870e0e46e02c64818d02db221040cc06d4aafc
LRC="$WORK/snes/libretro/libretro-common"
INC=(-I"$WORK/snes/libretro" -I"$LRC/include")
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
# The libretro-common objects go in an archive, so a core that brings its
# own copy of a function keeps it and only the missing ones are pulled in.
rm -f "$OBJ/lrc.a"; emar rcs "$OBJ/lrc.a" "${LRC_OBJ[@]}"
# Our glue, compiled as C so its exported names are not mangled.
emcc -O3 "${INC[@]}" -c "$HERE/src/glue.c" -o "$OBJ/glue.o"

EXPORTS='["_emu_init","_emu_load","_emu_run","_emu_reset","_emu_set_pad","_emu_video_ptr","_emu_video_w","_emu_video_h","_emu_audio_ptr","_emu_audio_frames","_emu_audio_clear","_emu_fps","_emu_sample_rate","_emu_aspect","_emu_state_size","_emu_state_save","_emu_state_load","_emu_sram_ptr","_emu_sram_size","_emu_ram_hash","_malloc","_free"]'

for spec in "${CORES[@]}"; do
  IFS='|' read -r id repo commit mk archive lic factory extra <<<"$spec"
  if [ ${#WANT[@]} -gt 0 ] && [[ ! " ${WANT[*]} " =~ " $id " ]]; then continue; fi
  echo "== $id"
  fetch "$id" "$repo" "$commit"
  emmake make -C "$WORK/$id/$(dirname "$mk")" -f "$(basename "$mk")" platform=emscripten -j"$(nproc)"
  cp "$WORK/$id/$archive" "$WORK/core-$id.a"     # emcc wants .a, not .bc, for an archive
  EXTRA_OBJ=()
  for f in ${extra:-}; do
    o="$OBJ/$id-$(basename "$f" .c).o"
    emcc -O3 -I"$WORK/$id/libretro-common/include" -c "$WORK/$id/$f" -o "$o"
    EXTRA_OBJ+=("$o")
  done
  COMMON=(-O3 "$OBJ/glue.o" "${EXTRA_OBJ[@]}" "$WORK/core-$id.a" "$OBJ/lrc.a"
    -sMODULARIZE=1 -sEXPORT_NAME="$factory"
    -sEXPORTED_FUNCTIONS="$EXPORTS"
    -sEXPORTED_RUNTIME_METHODS='["HEAPU8","HEAP16","HEAPU32"]'
    -sALLOW_MEMORY_GROWTH=1 -sINITIAL_MEMORY=67108864
    -sDYNAMIC_EXECUTION=0 -sENVIRONMENT=web,worker,node
    -sSTACK_SIZE=1048576)
  em++ "${COMMON[@]}" -o "$HERE/web/cores/$id.js"
  em++ "${COMMON[@]}" -sWASM=0 -o "$HERE/web/cores/$id-asmjs.js"
  cp "$WORK/$id/$lic" "$HERE/web/licenses/$id.txt"
done
ls -l "$HERE/web/cores"
