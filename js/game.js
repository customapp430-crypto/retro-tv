import * as db from "./db.js";
import { BUTTONS } from "./input.js";

const root = document.getElementById("game");
const stage = document.getElementById("stage");
const fpsOut = document.getElementById("fps");
const timeout = (p, ms) => Promise.race([p, new Promise((_, no) => setTimeout(() => no(new Error("timeout")), ms))]);

let cur = null;
export const current = () => cur;
export const running = () => !!cur?.ready && !cur.paused;

function layout() {
  const [w, h] = db.settings.aspect === "4:3" ? [4, 3] : [8, 7];
  const k = Math.min(innerWidth / w, innerHeight / h);
  stage.style.width = `${Math.floor(w * k)}px`;
  stage.style.height = `${Math.floor(h * k)}px`;
}
addEventListener("resize", layout);

const stateKey = (slot) => `${cur.game.id}/${cur.core}/${slot}`;

export async function start(game, { resume }) {
  const core = db.settings.core;
  const [rom, sram, auto] = await Promise.all([
    db.get("roms", game.id), db.get("sram", game.id), resume ? db.get("states", `${game.id}/${core}/auto`) : null,
  ]);
  if (!rom) throw new Error("No está el archivo del juego. Agrégalo de nuevo.");
  layout();
  root.hidden = false;
  const frame = document.createElement("iframe");
  frame.allow = "autoplay; gamepad; fullscreen";
  frame.src = "play.html";
  const session = cur = { game, core, frame, paused: false, ready: false, hasSram: true };
  try {
    await new Promise((ok, no) => { frame.onload = ok; frame.onerror = no; stage.replaceChildren(frame); });
    session.win = frame.contentWindow;
    if (!session.win.start) throw new Error("No se pudo cargar el emulador. Revisa la conexión.");
    await session.win.start({ core, rom, sram, state: auto?.state, smooth: db.settings.smooth });
  } catch (e) { stop(); throw e; }
  session.ready = true;
  frame.contentWindow.focus();
  game.lastPlayed = Date.now();
  await db.put("games", game.id, game);
  session.sramTimer = setInterval(() => { if (running()) saveSram().catch(() => {}); }, 20000);
  watchFps(session);
}

let onSlow = () => {};
export function setOnSlow(fn) { onSlow = fn; }
function watchFps(session) {
  let last = session.win.frames(), t = performance.now(), slow = 0, warned = false;
  session.fpsTimer = setInterval(() => {
    const now = performance.now(), n = session.win.frames();
    const fps = Math.round(((n - last) * 1000) / (now - t));
    last = n; t = now;
    fpsOut.hidden = !db.settings.fps || session.paused;
    fpsOut.value = `${fps} fps`;
    session.fps = fps;
    slow = session.paused || document.hidden ? 0 : fps < 50 ? slow + 1 : 0;
    if (slow === 8 && !warned && session.core === "snes9x") { warned = true; onSlow(fps); }
  }, 1000);
}

export function press(button, down, player) {
  if (!running()) return;
  cur.win.press(button, down, player);
}
export function releaseAll() {
  if (cur?.ready) for (const p of [1, 2]) for (const b of BUTTONS) cur.win.press(b, false, p);
}
export function pause() { releaseAll(); cur.paused = true; cur.win.pause(); }
export function resume() { cur.paused = false; cur.win.resume(); cur.win.focus(); }
export function restart() { cur.paused = false; cur.win.restart(); cur.win.focus(); }

async function saveSram() {
  if (!cur.hasSram || cur.savingSram) return;
  const s = cur;
  s.savingSram = true;
  try { await db.put("sram", s.game.id, await timeout(s.win.saveSram(), 3000)); }
  catch (e) { if (e.message === "timeout") s.hasSram = false; }
  finally { s.savingSram = false; }
}

export async function save(slot) {
  if (cur.paused) resume();
  const { state, thumb } = await timeout(cur.win.saveState(), 8000);
  await db.put("states", stateKey(slot), { state, date: Date.now() });
  if (thumb) { cur.game.shot = thumb; await db.put("games", cur.game.id, cur.game); }
}
export async function load(slot) {
  const saved = await db.get("states", stateKey(slot));
  if (!saved) return false;
  if (cur.paused) resume();
  await cur.win.loadState(saved.state);
  return true;
}
export const slotDates = () => Promise.all([1, 2, 3].map(async (n) => (await db.get("states", stateKey(n)))?.date));

export async function quit() {
  let saved = true;
  try { await save("auto"); } catch { saved = false; }
  await saveSram();
  stop();
  return saved;
}
function stop() {
  clearInterval(cur?.sramTimer);
  clearInterval(cur?.fpsTimer);
  stage.replaceChildren();
  fpsOut.hidden = true;
  root.hidden = true;
  cur = null;
}
