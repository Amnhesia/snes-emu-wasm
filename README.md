# Emulador SNES en el navegador

Emulador de Super Nintendo que corre en el navegador. El núcleo es
[Snes9x (versión libretro)](https://github.com/libretro/snes9x) compilado a
WebAssembly con Emscripten; encima hay una página propia con pantalla, sonido,
teclado, mandos (Gamepad API), botones táctiles, estados de guardado y guardado
automático de la SRAM en IndexedDB.

No incluye juegos. Cada persona carga sus propios archivos `.sfc` / `.smc`
desde su equipo, y el archivo nunca sale del navegador.

## Estructura

| Ruta | Qué es |
| --- | --- |
| `src/glue.c` | Frontend libretro mínimo en C que expone `emu_*` a JavaScript |
| `web/index.html`, `web/app.js` | La página: video en canvas, audio con Web Audio, controles, guardados |
| `web/snes9x.js`, `web/snes9x.wasm` | Núcleo compilado (WebAssembly) |
| `web/snes9x-asmjs.js` | Mismo núcleo en JavaScript puro, por si el navegador bloquea WebAssembly |
| `build.sh` | Descarga Snes9x en un commit fijo y compila todo |
| `tools/make_test_rom.py` | Genera una ROM de prueba propia (pantalla roja, verde al pulsar un botón) |
| `tests/` | Pruebas en Node del núcleo y de la lógica de la página |

## Compilar

Requiere git, make y [emsdk](https://emscripten.org/docs/getting_started/downloads.html).

```bash
git clone https://github.com/emscripten-core/emsdk.git
./emsdk/emsdk install latest && ./emsdk/emsdk activate latest
EMSDK=$PWD/emsdk bash build.sh
```

El resultado queda en `web/`. Para probarlo sirve la carpeta con cualquier
servidor estático (no funciona abriendo el archivo con `file://`):

```bash
python3 -m http.server -d web 8080
```

## Probar

```bash
python3 tools/make_test_rom.py /tmp/test.sfc
node tests/node_test.cjs web/snes9x.js /tmp/test.sfc
node tests/page_test.cjs web /tmp/test.sfc
```

## Controles

| SNES | Teclado | Mando |
| --- | --- | --- |
| Cruceta | Flechas | Cruceta o palanca izquierda |
| A / B / X / Y | X / Z / S / A | Derecho / abajo / arriba / izquierdo |
| L / R | Q / W | Gatillos |
| Start / Select | Enter / Shift derecho o Retroceso | Start / Select |

Atajos: P pausa, Tab (mantener) avance rápido, K guardar estado, J cargar
estado, 1–4 ranura, F pantalla completa. Un segundo mando es el jugador 2.

## Licencia

Snes9x tiene su propia licencia (gratis para uso no comercial); el texto
completo está en `web/snes9x-LICENSE.txt` y se aplica a los archivos
compilados `web/snes9x*`. Respeta esa licencia si distribuyes este proyecto.
