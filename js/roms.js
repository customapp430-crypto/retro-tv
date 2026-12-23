import * as db from "./db.js";
import { SYSTEMS, MAX_FILE, MAX_CART, arcadeList, IS_BIOS, HAS_CART } from "./systems.js";

async function inflate(bytes) {
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
  const reader = stream.getReader();
  const parts = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > MAX_CART) { reader.cancel(); throw new Error("El archivo del ZIP es demasiado grande."); }
    parts.push(value);
  }
  return new Uint8Array(await new Blob(parts).arrayBuffer());
}

function zipEntries(bytes) {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let end = bytes.length - 22;
  while (end >= 0 && v.getUint32(end, true) !== 0x06054b50) end--;
  if (end < 0) throw new Error("El ZIP está dañado.");
  const out = [];
  let p = v.getUint32(end + 16, true);
  for (let n = v.getUint16(end + 10, true); n > 0; n--) {
    const nameLen = v.getUint16(p + 28, true);
    const name = new TextDecoder().decode(bytes.subarray(p + 46, p + 46 + nameLen));
    const local = v.getUint32(p + 42, true);
    const start = local + 30 + v.getUint16(local + 26, true) + v.getUint16(local + 28, true);
    out.push({ name, locked: !!(v.getUint16(p + 8, true) & 1), method: v.getUint16(p + 10, true), raw: bytes.subarray(start, start + v.getUint32(p + 20, true)) });
    p += 46 + nameLen + v.getUint16(p + 30, true) + v.getUint16(p + 32, true);
  }
  return out.filter((e) => !/(^|\/)(__MACOSX\/|\._)|\/$/.test(e.name));
}
async function extract({ name, locked, method, raw }) {
  if (locked) throw new Error("El ZIP tiene contraseña. Descomprímelo y envía el juego.");
  if (method === 0) return { name, bytes: raw.slice() };
  if (method === 8) return { name, bytes: await inflate(raw) };
  throw new Error("El ZIP usa una compresión que no se puede abrir.");
}

const extOf = (name) => /\.([^./]+)$/.exec(name)?.[1].toLowerCase() ?? "";
const byExt = (name) => Object.keys(SYSTEMS).find((id) => SYSTEMS[id].ext.includes(extOf(name)));
function identify(name, bytes) {
  const system = byExt(name);
  if (system || extOf(name) !== "bin") return system;
  // .bin se usa en varias consolas: se reconoce por la cabecera del cartucho.
  if (new TextDecoder("latin1").decode(bytes.subarray(0x100, 0x110)).includes("SEGA")) return "md";
  if (bytes[0xb2] === 0x96) return "gba";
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

async function store(game, bytes) {
  const old = await db.get("games", game.id);
  const saved = old ? { ...old, system: game.system, file: game.file } : { ...game, added: Date.now() };
  await db.put("roms", game.id, bytes);
  await db.put("games", game.id, saved);
  navigator.storage?.persist?.().catch(() => {});
  return saved;
}

export async function importRom(name, bytes, extra = {}) {
  if (bytes.length > MAX_FILE) throw new Error(`${name} es demasiado grande.`);
  if (bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 3 && bytes[3] === 4) {
    const entries = zipEntries(bytes);
    const cart = entries.find((e) => byExt(e.name));
    const set = name.split("/").pop().replace(/\.zip$/i, "").replace(/\s*\(\d+\)$/, "").toLowerCase();
    const info = !cart || extra.system === "arcade" || /^[a-z0-9_]+$/.test(set) ? Object.entries(await arcadeList()).find(([k]) => k === set)?.[1] : null;
    if (info && (!cart || info[2] & HAS_CART)) {
      if (entries.some((e) => e.locked)) throw new Error("El ZIP tiene contraseña.");
      const [title, parent = "", marks = 0, aspect = "4:3"] = info;
      return store({ id: `arcade-${set}`, system: "arcade", file: `${set}.zip`, title: title.replace(/\s*[([].*$/, "") || title, parent, bios: !!(marks & IS_BIOS), aspect }, bytes);
    }
    const bin = cart ?? entries.find((e) => extOf(e.name) === "bin");
    if (!bin) throw new Error(`${name} no trae un juego conocido. Si es de arcade, tiene que conservar su nombre original, como gridlee.zip.`);
    const zip = name;
    ({ name, bytes } = await extract(bin));
    if (!identify(name, bytes)) throw new Error(`${zip} no trae un juego conocido. Si es de arcade, tiene que conservar su nombre original, como gridlee.zip.`);
  }
  const system = extra.system ?? identify(name, bytes);
  if (!system) throw new Error(`${name} no es de una consola compatible.`);
  if (bytes.length < 1024 || bytes.length > MAX_CART) throw new Error(`${name} no tiene el tamaño de un juego de ${SYSTEMS[system].name}.`);
  const ext = extOf(name);
  return store({ id: extra.id || await hash(bytes), title: extra.title || cleanTitle(name), system, file: `game.${ext}` }, bytes);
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
    if (got > MAX_FILE) { reader.cancel(); throw new Error("El archivo es demasiado grande."); }
    onProgress?.(got, total);
  }
  return new Uint8Array(await new Blob(parts).arrayBuffer());
}

const CDN = "https://cdn.jsdelivr.net/gh/retrobrews/", RAW = "https://raw.githubusercontent.com/retrobrews/";
// jsDelivr no sirve repositorios de más de 50 MB; esos salen directo de GitHub.
const FREE = {
  snes: [`${CDN}snes-games@master/`, [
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
  ]],
  nes: [`${CDN}nes-games@master/`, [
    ["novathesquirrel.nes", "Nova the Squirrel", "NovaSquirrel"],
    ["owlia.nes", "The Legends of Owlia", "Gradual Games"],
    ["super-tilt-bro.nes", "Super Tilt Bro.", "Sylvain Gadrat"],
    ["twindragons.nes", "Twin Dragons", "Antoine Gohin"],
    ["filthykitchen.nes", "Filthy Kitchen", "dustmop"],
    ["thwaite.nes", "Thwaite", "Damian Yerrick"],
  ]],
  gb: [`${CDN}gbc-games@master/`, [
    ["ucity.gbc", "uCity", "Antonio Niño Díaz"],
    ["geometrix.gbc", "Geometrix", "Antonio Niño Díaz"],
    ["burly.gbc", "Burly Bear vs. The Mean Foxes", "Sebastian Mihai"],
    ["blastah.gb", "Blastah", "Black Box"],
    ["brickster.gbc", "Brickster", "Stephane Hockenhull"],
    ["combatsoccer.gbc", "Combat Soccer", "Mike Kasprzak"],
  ]],
  gba: [`${RAW}gba-games/master/`, [
    ["anguna.gba", "Anguna", "Nathan Tolbert y Chris Hildenbrand"],
    ["goodboyadvance.gba", "Goodboy Advance", "Exelotl"],
    ["superwings.gba", "Super Wings", "Mukunda Johnson"],
    ["blastarenaadvance.gba", "Blast Arena Advance", "Mathew Carr"],
    ["hexavirus.gba", "Hexavirus", "Alekmaul y Mollusk"],
    ["spout.gba", "Spout", "Alekmaul"],
  ]],
  md: [`${RAW}md-games/master/`, [
    ["miniplanets.bin", "Miniplanets", "Javier Degirolmo"],
    ["dragonscastle.bin", "Dragon's Castle", "Javier Degirolmo"],
    ["oldtowers.bin", "Old Towers", "RetroSouls"],
    ["xump2.bin", "Xump 2: Back in Space", "Retroguru"],
    ["goplanes.bin", "Goplanes", "DjCouchyCouch"],
    ["grielsquest.bin", "Griel's Quest for the Holy Porron", "MoonWatcherMD"],
  ]],
  sms: [`${CDN}sms-games@master/`, [
    ["astroforce.sms", "Astro Force", "Eruiz00"],
    ["silvervalley.sms", "Silver Valley", "Eruiz00"],
    ["lander2.sms", "Lander 2", "Jmimu"],
    ["moggymaster.sms", "Moggy Master", "Na_th_an, Anjuel y Davidian"],
    ["kunkunkokokun2.sms", "KunKun & KokoKun 2", "Omar Cornut"],
    ["waimanu.sms", "Waimanu", "Disjointed Studio"],
  ]],
};
export const freeGames = Object.entries(FREE).flatMap(([system, [base, list]]) => list.map(([file, title, author]) => {
  const name = file.replace(/\..*/, "");
  return { id: system === "snes" ? `free-${name}` : `free-${system}-${name}`, system, title, author, file, url: base + file, cover: `${base}${name}.png` };
}));
