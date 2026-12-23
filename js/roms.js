import * as db from "./db.js";

export const MAX_BYTES = 13 * 1024 * 1024;
const ROM_EXT = /\.(sfc|smc|fig|swc)$/i;

async function inflate(bytes) {
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
  const reader = stream.getReader();
  const parts = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > MAX_BYTES) { reader.cancel(); throw new Error("El archivo del ZIP es demasiado grande para ser de SNES."); }
    parts.push(value);
  }
  return new Uint8Array(await new Blob(parts).arrayBuffer());
}

async function unzip(bytes) {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let end = bytes.length - 22;
  while (end >= 0 && v.getUint32(end, true) !== 0x06054b50) end--;
  if (end < 0) throw new Error("El ZIP está dañado.");
  let p = v.getUint32(end + 16, true);
  for (let n = v.getUint16(end + 10, true); n > 0; n--) {
    const method = v.getUint16(p + 10, true);
    const size = v.getUint32(p + 20, true);
    const nameLen = v.getUint16(p + 28, true);
    const name = new TextDecoder().decode(bytes.subarray(p + 46, p + 46 + nameLen));
    const local = v.getUint32(p + 42, true);
    if (ROM_EXT.test(name)) {
      const start = local + 30 + v.getUint16(local + 26, true) + v.getUint16(local + 28, true);
      const raw = bytes.subarray(start, start + size);
      if (method === 0) return { name, bytes: raw.slice() };
      if (method === 8) return { name, bytes: await inflate(raw) };
      throw new Error("El ZIP usa una compresión que no se puede abrir.");
    }
    p += 46 + nameLen + v.getUint16(p + 30, true) + v.getUint16(p + 32, true);
  }
  throw new Error("El ZIP no trae un juego de SNES (.sfc o .smc).");
}

const cleanTitle = (name) =>
  name.split("/").pop().replace(/\.[^.]+$/, "").replace(/\s*[([][^)\]]*[)\]]/g, "").replace(/_/g, " ").trim() || "Juego sin nombre";

async function hash(bytes) {
  if (crypto.subtle) {
    const d = new Uint8Array(await crypto.subtle.digest("SHA-1", bytes));
    return Array.from(d, (x) => x.toString(16).padStart(2, "0")).join("");
  }
  let h = 0x811c9dc5;
  for (const x of bytes) h = Math.imul(h ^ x, 0x01000193);
  return `f${(h >>> 0).toString(16)}-${bytes.length}`;
}

export async function importRom(name, bytes, extra = {}) {
  if (bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 3 && bytes[3] === 4) ({ name, bytes } = await unzip(bytes));
  else if (!ROM_EXT.test(name)) throw new Error(`${name} no es un juego de SNES. Usa .sfc, .smc o .zip.`);
  if (bytes.length < 32768 || bytes.length > MAX_BYTES) throw new Error(`${name} no tiene el tamaño de un juego de SNES.`);
  const id = extra.id || await hash(bytes);
  const old = await db.get("games", id);
  const game = old || { id, title: cleanTitle(name), added: Date.now(), ...extra };
  await db.put("roms", id, bytes);
  await db.put("games", id, game);
  navigator.storage?.persist?.().catch(() => {});
  return game;
}

export async function download(url, onProgress) {
  let res;
  try { res = await fetch(url); }
  catch { throw new Error("No se pudo descargar. El sitio puede estar caído o no permitir descargas desde otra web."); }
  if (!res.ok) throw new Error(`El sitio respondió con el error ${res.status}.`);
  const total = Number(res.headers.get("content-length")) || 0;
  const reader = res.body.getReader();
  const parts = [];
  let got = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    parts.push(value);
    got += value.length;
    if (got > MAX_BYTES) { reader.cancel(); throw new Error("El archivo es demasiado grande para ser de SNES."); }
    onProgress?.(got, total);
  }
  return new Uint8Array(await new Blob(parts).arrayBuffer());
}

const FREE = "https://cdn.jsdelivr.net/gh/retrobrews/snes-games@master/";
export const freeGames = [
  ["superbossgaiden.sfc", "Super Boss Gaiden", "Chrono Moogle y D4S"],
  ["astrohawk.smc", "Astrohawk", "Paul Lay"],
  ["furryrpg.sfc", "Furry RPG", "Ramsis"],
  ["hilda.sfc", "Hilda", "O_manko"],
  ["jetpilotrising.sfc", "Jet Pilot Rising", "D4S"],
  ["nwarpdaisakusen.smc", "N-Warp Daisakusen", "D4S"],
  ["rockfall.smc", "Rockfall", "Paul Lay y Harvey Kong Tin"],
  ["questformoney.sfc", "Uwol: Quest for Money", "Alekmaul y Mojon Twins"],
  ["saf.smc", "Skipp and Friends", "Mukunda Johnson y equipo"],
  ["bucket.smc", "Bucket", "Sebastian Mihai"],
  ["blt.sfc", "BLT", "Charles Doty"],
  ["tchouv2.smc", "Tchou 2", "Debray Matthieu"],
].map(([file, title, author]) => ({
  id: "free-" + file.replace(/\..*/, ""), title, author, file, url: FREE + file, cover: FREE + file.replace(/\..*/, ".png"),
}));
