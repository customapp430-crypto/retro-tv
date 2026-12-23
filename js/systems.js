/** `cores`: el primero es el que se usa si no se elige otro. `px`: proporción con píxeles cuadrados. */
export const SYSTEMS = {
  snes: { name: "SNES", ext: ["sfc", "smc", "fig", "swc"], cores: [["snes9x", "Preciso"], ["snes9x2005", "Rápido"]], px: "8:7", size: [1024, 896] },
  nes: { name: "NES", ext: ["nes", "unf", "unif"], cores: [["fceumm", "FCEUmm"]], px: "8:7", size: [1024, 896] },
  gb: { name: "Game Boy", ext: ["gb", "gbc"], cores: [["gambatte", "Gambatte"]], tv: "10:9", px: "10:9", size: [960, 864] },
  gba: { name: "Game Boy Advance", short: "GBA", ext: ["gba", "agb"], cores: [["mgba", "Preciso"], ["vba_next", "Rápido"]], tv: "3:2", px: "3:2", size: [960, 640] },
  md: { name: "Mega Drive", ext: ["md", "gen", "smd"], cores: [["genesis_plus_gx", "Genesis Plus GX"]], px: "10:7", size: [1280, 896],
    keys: "En tu control: Y = A, B = B, A = C. En juegos de 6 botones: L = X, X = Y, R = Z.", select: "Mode" },
  sms: { name: "Master System", ext: ["sms"], cores: [["genesis_plus_gx", "Genesis Plus GX"]], px: "4:3", size: [1024, 768],
    keys: "En tu control: B = botón 1, A = botón 2.", start: "Pausa", select: null },
  gg: { name: "Game Gear", ext: ["gg"], cores: [["genesis_plus_gx", "Genesis Plus GX"]], px: "10:9", size: [960, 720],
    keys: "En tu control: B = botón 1, A = botón 2.", select: null },
  arcade: { name: "Arcade", ext: [], cores: [["fbneo", "FBNeo"], ["mame2003_plus", "MAME 2003-Plus"]], size: [1024, 768],
    keys: "Select pone una ficha y Start empieza.", select: "ficha" },
};
export const systemOf = (game) => game.system ?? "snes";
export const shortName = (id) => SYSTEMS[id].short ?? SYSTEMS[id].name;
export const ACCEPT = [...Object.values(SYSTEMS).flatMap((s) => s.ext), "bin", "zip"].map((e) => "." + e).join(",");

const MB = 1024 * 1024;
export const MAX_FILE = 160 * MB;
export const MAX_CART = 33 * MB;

let arcade;
/** Juegos que reconoce FBNeo: nombre del archivo → [título, juego o BIOS del que depende, marcas, proporción]. */
export function arcadeList() {
  arcade ??= fetch(new URL("../data/arcade.json", import.meta.url)).then((r) => { if (!r.ok) throw new Error(); return r.json(); });
  arcade.catch(() => { arcade = null; });
  return arcade.catch(() => { throw new Error("No se pudo cargar la lista de juegos arcade. Revisa la conexión."); });
}
export const IS_BIOS = 1, HAS_CART = 2;
