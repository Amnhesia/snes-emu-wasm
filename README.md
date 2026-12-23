# Arcade Retro: emuladores en el navegador

Once consolas clásicas que corren en el navegador, con un menú de inicio
estilo arcade para elegir consola. Cada una usa un emulador libre de
[libretro](https://github.com/libretro), tomado de su repositorio en GitHub en
un commit fijo y compilado a WebAssembly con Emscripten, sin cambios en su
código:

| Consola | Emulador | Repositorio | Licencia | Archivos |
| --- | --- | --- | --- | --- |
| Super Nintendo | Snes9x | [libretro/snes9x](https://github.com/libretro/snes9x) | No comercial | .sfc .smc .swc .fig |
| NES | FCEUmm | [libretro/libretro-fceumm](https://github.com/libretro/libretro-fceumm) | GPL v2 | .nes .unf |
| Game Boy y Color | Gambatte | [libretro/Gambatte-libretro](https://github.com/libretro/Gambatte-libretro) | GPL v2 | .gb .gbc |
| Game Boy Advance | VBA-Next | [libretro/vba-next](https://github.com/libretro/vba-next) | GPL v2 | .gba |
| Mega Drive, Master System, Game Gear | Genesis Plus GX | [libretro/Genesis-Plus-GX](https://github.com/libretro/Genesis-Plus-GX) | No comercial | .md .gen .smd .bin .sms .gg .sg |
| PC Engine / TurboGrafx-16 | Beetle PCE Fast (Mednafen) | [libretro/beetle-pce-fast-libretro](https://github.com/libretro/beetle-pce-fast-libretro) | GPL v2 | .pce |
| Atari 2600 | Stella 2014 | [libretro/stella2014-libretro](https://github.com/libretro/stella2014-libretro) | GPL v2 | .a26 |
| Atari 7800 | ProSystem | [libretro/prosystem-libretro](https://github.com/libretro/prosystem-libretro) | GPL v2 | .a78 |
| Neo Geo Pocket y Color | Beetle NeoPop (Mednafen) | [libretro/beetle-ngp-libretro](https://github.com/libretro/beetle-ngp-libretro) | GPL v2 | .ngp .ngc |
| WonderSwan y Color | Beetle Cygne (Mednafen) | [libretro/beetle-wswan-libretro](https://github.com/libretro/beetle-wswan-libretro) | GPL v2 | .ws .wsc |
| Virtual Boy | Beetle VB (Mednafen) | [libretro/beetle-vb-libretro](https://github.com/libretro/beetle-vb-libretro) | GPL v2 | .vb .vboy |

Encima hay una página propia con pantalla, sonido, teclado configurable, mandos
(Gamepad API), botones táctiles, cuatro ranuras de estado con miniatura,
biblioteca de juegos recientes, guardado automático de la batería en IndexedDB
y multijugador: dos jugadores en el mismo equipo o en línea. Si sueltas una ROM
en el menú, la página reconoce la consola por la extensión o por la cabecera
del cartucho.

No incluye juegos. Cada persona carga sus propias ROM desde su equipo, y el
archivo nunca sale del navegador.

## Estructura

| Ruta | Qué es |
| --- | --- |
| `src/glue.c` | Frontend libretro mínimo en C que expone `emu_*` a JavaScript (el mismo para todas las consolas) |
| `web/index.html`, `web/app.js` | La página: menú de inicio, video en canvas, audio con Web Audio, controles, guardados, multijugador |
| `web/cores/<id>.js`, `.wasm` | Cada emulador compilado a WebAssembly (`snes`, `nes`, `gb`, `gba`, `md`, `pce`, `a26`, `a78`, `ngp`, `ws`, `vb`); se cargan solo cuando eliges esa consola |
| `web/cores/<id>-asmjs.js` | El mismo emulador en JavaScript puro, por si el navegador bloquea WebAssembly |
| `web/licenses/<id>.txt` | Licencia de cada emulador |
| `web/peerjs.min.js` | [PeerJS](https://peerjs.com) 1.5.5 (MIT), para el juego en línea fuera de claude.ai |
| `deploy-pages.sh` | Copia `web/` a la rama `gh-pages` para GitHub Pages |
| `build.sh` | Descarga cada emulador en su commit fijo y compila todo |
| `tools/make_test_rom.py`, `tools/make_test_roms.py` | Generan ROM de prueba propias para cada consola (un color que cambia al pulsar un botón) |
| `tests/` | Pruebas en Node de cada núcleo, de la página y de dos páginas jugando en línea |

## Compilar

Requiere git, make y [emsdk](https://emscripten.org/docs/getting_started/downloads.html).

```bash
git clone https://github.com/emscripten-core/emsdk.git
./emsdk/emsdk install latest && ./emsdk/emsdk activate latest
EMSDK=$PWD/emsdk bash build.sh            # las cinco consolas
EMSDK=$PWD/emsdk bash build.sh nes gb     # solo algunas
```

El resultado queda en `web/`. Para probarlo sirve la carpeta con cualquier
servidor estático (no funciona abriendo el archivo con `file://`):

```bash
python3 -m http.server -d web 8080
```

## Probar

```bash
mkdir -p /tmp/roms
python3 tools/make_test_rom.py /tmp/roms/test.sfc
python3 tools/make_test_roms.py /tmp/roms          # una ROM de prueba por consola
for c in snes:sfc nes:nes gb:gb gba:gba md:md pce:pce a26:a26 a78:a78 ws:ws ngp:ngp vb:vb; do
  node tests/node_test.cjs web/cores/${c%%:*}.js /tmp/roms/test.${c##*:}       # arranque, botones, estados
  node tests/rollback_test.cjs web/cores/${c%%:*}.js /tmp/roms/test.${c##*:}   # volver atrás da lo mismo
done
node tests/page_test.cjs web /tmp/roms
```

## Controles

Las teclas se cambian en la pestaña Controles y quedan guardadas en el navegador.

Los botones se nombran como en el mando de SNES; cada consola usa los que tiene.
En Mega Drive, A / B / C son Y / B / A del SNES (teclas A / Z / X), y X / Y / Z
son L / X / R.

| SNES | Jugador 1 | Jugador 2 | Mando |
| --- | --- | --- | --- |
| Cruceta | Flechas | T F G H | Cruceta o palanca izquierda |
| A / B / X / Y | X / Z / S / A | N / B / J / V | Derecho / abajo / arriba / izquierdo |
| L / R | Q / W | R / Y | Gatillos |
| Start / Select | Enter / Shift derecho | U / I | Start / Select |

El primer mando conectado es el jugador 1 y el segundo, el jugador 2. En el
menú de inicio, la cruceta del mando y las flechas mueven entre consolas y A o
Enter elige. Game Boy, Game Boy Advance, Neo Geo Pocket, WonderSwan y Virtual
Boy tienen un solo mando: en línea, el
jugador 1 controla el juego y el otro ve la misma partida.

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

Cómo funciona sin esperas (rollback): la consola de cada jugador no espera
los botones del otro. Corre cada cuadro con lo que pulsas tú y, para tu amigo,
los últimos botones que llegaron. Antes de cada cuadro guarda el estado; si
después llegan los botones reales y no coinciden con lo supuesto, vuelve a ese
cuadro y repite los siguientes con los botones correctos (como mucho 10
cuadros). Por eso tus botones responden al instante, y lo de tu amigo se
corrige solo cuando hace falta. Un retardo de entrada pequeño (automático
según el ping, de 1 a 8 cuadros) reduce las correcciones en conexiones lentas.
Cada jugador publica sus últimos 40 cuadros de botones, así que un mensaje
perdido se recupera con el siguiente. Cada 120 cuadros confirmados se compara
una suma de la RAM y, si difiere, la página avisa. Si un jugador va adelantado,
cede un cuadro de vez en cuando para que los dos vayan al mismo ritmo.

Para que volver atrás dé exactamente lo mismo en los dos equipos, antes de cada
cuadro el estado se guarda y se vuelve a cargar (algunos núcleos guardan
contadores fuera de sus estados), y en línea solo viajan los botones que tiene
cada consola. `tests/rollback_test.cjs` comprueba esto en las once.

Durante la partida en línea se desactivan los estados, la pausa y el avance
rápido. Si el otro jugador desaparece más de 6 segundos, la partida sigue en
modo local. Fuera de claude.ai la conexión de PeerJS usa un canal sin orden
para que un paquete perdido no retrase a los siguientes.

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

Cada emulador conserva su licencia, cuyo texto completo está en
`web/licenses/`: Snes9x y Genesis Plus GX son gratis solo para uso no
comercial; los demás son GPL v2 (su código fuente está en los
repositorios enlazados arriba, en el commit que fija `build.sh`). Respeta esas
licencias si distribuyes este proyecto. PeerJS es MIT; su licencia está en
`web/peerjs-LICENSE.txt`.
