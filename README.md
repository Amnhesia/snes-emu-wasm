# Emulador SNES en el navegador

Emulador de Super Nintendo que corre en el navegador. El núcleo es
[Snes9x (versión libretro)](https://github.com/libretro/snes9x) compilado a
WebAssembly con Emscripten; encima hay una página propia con pantalla, sonido,
teclado configurable, mandos (Gamepad API), botones táctiles, cuatro ranuras de
estado con miniatura, biblioteca de juegos recientes, guardado automático de la
SRAM en IndexedDB y multijugador: dos jugadores en el mismo equipo o en línea.

No incluye juegos. Cada persona carga sus propios archivos `.sfc` / `.smc`
desde su equipo, y el archivo nunca sale del navegador.

## Estructura

| Ruta | Qué es |
| --- | --- |
| `src/glue.c` | Frontend libretro mínimo en C que expone `emu_*` a JavaScript |
| `web/index.html`, `web/app.js` | La página: video en canvas, audio con Web Audio, controles, guardados, multijugador |
| `web/snes9x.js`, `web/snes9x.wasm` | Núcleo compilado (WebAssembly) |
| `web/snes9x-asmjs.js` | Mismo núcleo en JavaScript puro, por si el navegador bloquea WebAssembly |
| `web/peerjs.min.js` | [PeerJS](https://peerjs.com) 1.5.5 (MIT), para el juego en línea fuera de claude.ai |
| `deploy-pages.sh` | Copia `web/` a la rama `gh-pages` para GitHub Pages |
| `build.sh` | Descarga Snes9x en un commit fijo y compila todo |
| `tools/make_test_rom.py` | Genera una ROM de prueba propia (pantalla roja, verde al pulsar un botón del mando 1 o 2) |
| `tests/` | Pruebas en Node del núcleo, de la página y de dos páginas jugando en línea |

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

Las teclas se cambian en la pestaña Controles y quedan guardadas en el navegador.

| SNES | Jugador 1 | Jugador 2 | Mando |
| --- | --- | --- | --- |
| Cruceta | Flechas | T F G H | Cruceta o palanca izquierda |
| A / B / X / Y | X / Z / S / A | N / B / J / V | Derecho / abajo / arriba / izquierdo |
| L / R | Q / W | R / Y | Gatillos |
| Start / Select | Enter / Shift derecho | U / I | Start / Select |

El primer mando conectado es el jugador 1 y el segundo, el jugador 2.

Atajos: P pausa, Tab (mantener) avance rápido, F2 guardar estado, F4 cargar
estado, 1–4 elegir ranura, F8 pantalla completa.

## Multijugador en línea

La página elige sola cómo conectar a los dos jugadores:

- **Como artefacto en claude.ai:** usa la sala en vivo del artefacto
  (`claude.use("room")`). Tu amigo necesita una cuenta de Claude y que le
  compartas la página.
- **En GitHub Pages o cualquier otro sitio:** conexión directa WebRTC entre
  los dos navegadores con PeerJS. Para encontrarse usan el servidor público
  gratuito de PeerJS (`0.peerjs.com`), sin cuentas; si ese servidor no está
  disponible, no se puede crear la sala. Algunas redes de empresa o colegio
  bloquean WebRTC.

Pasos:

1. Uno pulsa **Crear sala** y luego **Copiar enlace**, y se lo envía a su
   amigo. El enlace (`…?sala=CÓDIGO`) entra directamente a la sala; también se
   puede escribir el código a mano. El que crea la sala es el jugador 1.
2. Cada uno carga su propia copia de la misma ROM. La página compara la huella
   SHA-256 de ambas; la ROM nunca se envía, y al invitado se le dice qué juego
   cargar.
3. En cuanto los dos tienen el mismo juego, la partida empieza sola (se puede
   desactivar y usar el botón **Empezar partida**). Ambos reinician el juego
   desde cero, sin la partida guardada de la batería.

Cómo se mantiene la sincronía: cada cuadro se ejecuta solo cuando están los
botones de los dos jugadores para ese cuadro (lockstep con un retraso de
entrada configurable, 5 cuadros por defecto). Cada jugador publica sus últimos
40 cuadros de botones, así que una actualización perdida se recupera con la
siguiente. Cada 120 cuadros se compara una suma de la RAM y, si difiere, la
página avisa. Durante la partida en línea se desactivan los estados, la pausa y
el avance rápido. Si el otro jugador desaparece más de 6 segundos, la partida
sigue en modo local.

## GitHub Pages

```bash
bash deploy-pages.sh        # actualiza la rama gh-pages con el contenido de web/
git push origin gh-pages
```

Luego, en GitHub: Settings → Pages → Build and deployment → Source: *Deploy
from a branch*, rama `gh-pages`, carpeta `/ (root)`. La página queda en
`https://<usuario>.github.io/snes-emu-wasm/`. En una cuenta gratuita, Pages solo
funciona si el repositorio es público.

## Licencia

Snes9x tiene su propia licencia (gratis para uso no comercial); el texto
completo está en `web/snes9x-LICENSE.txt` y se aplica a los archivos
compilados `web/snes9x*`. Respeta esa licencia si distribuyes este proyecto.
PeerJS es MIT; su licencia está en `web/peerjs-LICENSE.txt`.
