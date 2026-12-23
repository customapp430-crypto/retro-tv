# Retro TV

Emulador de SNES, NES, Game Boy, Game Boy Advance, Mega Drive, Master System, Game Gear y arcade para el navegador de la TV (pensado para VIDAA), manejable con control remoto, gamepad o teléfono.

**App:** https://customapp430-crypto.github.io/retro-tv/

Es una web estática sin compilación: cada push a `main` la publica. Para probarla en local: `python3 -m http.server` y abrir `http://localhost:8000`.

## Cómo está hecha

| Archivo | Qué hace |
|---|---|
| `js/app.js` | pantallas y menús |
| `js/game.js`, `play.html`, `js/play.js` | el juego corre en un iframe; al salir se descarta y libera la memoria |
| `js/input.js` | control remoto, teclado, gamepad y teléfono, convertidos a botones de SNES |
| `js/systems.js` | consolas, extensiones, motores y formato de imagen |
| `data/arcade.json` | juegos arcade que reconoce FBNeo: título, orientación y de qué archivo dependen (sacado de sus `dats`) |
| `js/link.js`, `phone.html`, `js/phone.js` | conexión con el teléfono por WebRTC |
| `js/db.js`, `js/roms.js` | juegos y partidas en IndexedDB; lectura de los archivos y de `.zip` |

Los juegos y las partidas quedan sólo en el navegador de la TV. La conexión con el teléfono usa el servidor público de PeerJS para encontrarse; los archivos viajan por WebRTC.

**No subir ROMs a este repo: es público.** Los juegos libres se descargan de los repositorios de [retrobrews](https://github.com/retrobrews), que tiene permiso de sus autores para distribuirlos.

Los juegos arcade van en su `.zip` con el nombre original (`gridlee.zip`) y en la versión que pide FBNeo; los de Neo Geo necesitan además `neogeo.zip`. [mamedev.org/roms](https://www.mamedev.org/roms/) tiene varios liberados por sus dueños, sólo para descargar desde ese sitio.

PicoDrive no está porque su versión WASM no carga juegos (pide memoria con `mmap` en una dirección fija).

## Teclado

Flechas, Z = B, X = A, A = Y, S = X, Q = L, W = R, Enter = Start, Shift = Select, Esc = menú.
Con gamepad, Start + Select abre el menú.

## Componentes de terceros

- [Nostalgist.js](https://github.com/arianrhodsandlot/nostalgist) 0.23.0 (MIT)
- [RetroArch](https://github.com/libretro/RetroArch) (GPL-3.0), binarios de [retroarch-emscripten-build](https://github.com/arianrhodsandlot/retroarch-emscripten-build) v1.22.2
- [snes9x](https://github.com/libretro/snes9x) y [snes9x2005](https://github.com/libretro/snes9x2005): licencia propia, **sólo uso no comercial**
- [FCEUmm](https://github.com/libretro/libretro-fceumm) y [Gambatte](https://github.com/libretro/gambatte-libretro) (GPL-2.0), [mGBA](https://github.com/libretro/mgba) (MPL-2.0), [VBA Next](https://github.com/libretro/vba-next) (GPL-2.0)
- [Genesis Plus GX](https://github.com/libretro/Genesis-Plus-GX), [FBNeo](https://github.com/libretro/FBNeo) y [MAME 2003-Plus](https://github.com/libretro/mame2003-plus-libretro): **sólo uso no comercial**
- [PeerJS](https://github.com/peers/peerjs) 1.5.5 (MIT)
- [qrcode-generator](https://github.com/kazuhikoarase/qrcode-generator) 2.0.4 (MIT)
- Tipografía [Archivo](https://github.com/Omnibus-Type/Archivo) (OFL 1.1)
