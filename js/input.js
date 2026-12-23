import { settings } from "./db.js";

export const BUTTONS = ["up", "down", "left", "right", "a", "b", "x", "y", "l", "r", "start", "select"];
export const isTv = /VIDAA|Odin\/|Hisense|Web0S|Tizen|SMART-TV|SmartTV/i.test(navigator.userAgent);

const NAV_KEYS = { 37: "left", 38: "up", 39: "right", 40: "down" };
const BACK_KEYS = new Set([8, 27, 461, 10009]);
const PC_KEYS = { KeyZ: "b", KeyX: "a", KeyA: "y", KeyS: "x", KeyQ: "l", KeyW: "r", ShiftRight: "select", ShiftLeft: "select" };
const TV_KEYS = { 403: "a", 404: "y", 405: "b", 406: "x", 415: "start", 19: "select", 10252: "start" };

const STANDARD = {
  b: [{ b: 0 }], a: [{ b: 1 }], y: [{ b: 2 }], x: [{ b: 3 }], l: [{ b: 4 }, { b: 6 }], r: [{ b: 5 }, { b: 7 }],
  select: [{ b: 8 }], start: [{ b: 9 }], menu: [{ b: 16 }],
  up: [{ b: 12 }, { a: 1, s: -1 }], down: [{ b: 13 }, { a: 1, s: 1 }],
  left: [{ b: 14 }, { a: 0, s: -1 }], right: [{ b: 15 }, { a: 0, s: 1 }],
};
const GENERIC = { ...STANDARD, up: [{ a: 1, s: -1 }, { h: 9, d: "up" }], down: [{ a: 1, s: 1 }, { h: 9, d: "down" }],
  left: [{ a: 0, s: -1 }, { h: 9, d: "left" }], right: [{ a: 0, s: 1 }, { h: 9, d: "right" }], menu: [] };
const HAT = [["up"], ["up", "right"], ["right"], ["down", "right"], ["down"], ["down", "left"], ["left"], ["up", "left"]];

let maps = {};
try { maps = JSON.parse(localStorage.getItem("pads") || "{}"); } catch {}
const KEYBOARD = "keyboard";

export function saveMap(source, map) {
  maps[source] = map;
  localStorage.setItem("pads", JSON.stringify(maps));
}
export function clearMaps() { maps = {}; localStorage.removeItem("pads"); }

/** Receives (button, isDown, player). "ok" and "back" are the TV remote's keys. */
let sink = () => {};
let capture = null;
export function onInput(fn) { sink = fn; }
/** While set, raw input goes here instead of to the app. */
export function setCapture(fn) { capture = fn; }

export const pads = () => Array.from(navigator.getGamepads?.() ?? []).filter((p) => p?.connected);

const hatDirs = (v) => (v >= -1.05 && v <= 1.05 ? HAT[Math.round(((v + 1) * 7) / 2)] ?? [] : []);
const hatAxes = new Map();

function active(pad, bind) {
  if ("b" in bind) return !!pad.buttons[bind.b]?.pressed;
  if ("h" in bind) return hatAxes.has(`${pad.index}/${bind.h}`) && hatDirs(pad.axes[bind.h] ?? 9).includes(bind.d);
  return (pad.axes[bind.a] ?? 0) * bind.s > 0.5;
}

export function rawActive(pad) {
  const out = [];
  pad.buttons.forEach((b, i) => { if (b.pressed) out.push({ b: i }); });
  pad.axes.forEach((v, i) => {
    if (hatAxes.has(`${pad.index}/${i}`)) hatDirs(v).slice(0, 1).forEach((d) => out.push({ h: i, d }));
    else if (Math.abs(v) > 0.6 && Math.abs(v) <= 1.05) out.push({ a: i, s: Math.sign(v) });
  });
  return out;
}

const state = new Map();
function set(source, button, down, player) {
  const key = `${source}/${button}`;
  if (!!state.get(key) === down) return;
  state.set(key, down);
  sink(button, down, player);
}

const phones = new Map();
export function phonePress(id, button, down) {
  if (!BUTTONS.includes(button) && button !== "menu") return;
  phones.set(id, true);
  set(`phone${id}`, button, down, phonePlayer(id));
}
export function phonePlayer(id) {
  const order = [...phones.keys()];
  const at = order.includes(id) ? order.indexOf(id) : order.length;
  return Math.min(2, pads().length + at + 1);
}
export function phoneGone(id) {
  for (const b of [...BUTTONS, "menu"]) set(`phone${id}`, b, false, phonePlayer(id));
  phones.delete(id);
}

const seen = new Map();
function poll() {
  pads().forEach((pad, i) => {
    // Un "hat" en reposo queda fuera del rango -1..1.
    pad.axes.forEach((v, a) => { if (Math.abs(v) > 1.05) hatAxes.set(`${pad.index}/${a}`, true); });
    seen.set(pad.index, i + 1);
    if (capture) { capture({ pad, binds: rawActive(pad) }); return; }
    const map = { ...(pad.mapping === "standard" ? STANDARD : GENERIC), ...maps[pad.id] };
    for (const button in map) set(`pad${pad.index}`, button, map[button].some((b) => active(pad, b)), Math.min(2, i + 1));
  });
  requestAnimationFrame(poll);
}
requestAnimationFrame(poll);
addEventListener("gamepaddisconnected", ({ gamepad }) => {
  for (const b of [...BUTTONS, "menu"]) set(`pad${gamepad.index}`, b, false, seen.get(gamepad.index) ?? 1);
  for (const k of hatAxes.keys()) if (k.startsWith(gamepad.index + "/")) hatAxes.delete(k);
});

export function handleKey(e) {
  const down = e.type === "keydown";
  const typing = e.target?.tagName === "INPUT";
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  if (capture) {
    e.preventDefault();
    if (!e.repeat) capture({ key: e.keyCode, name: e.key, down });
    return;
  }
  const custom = Object.entries(maps[KEYBOARD] ?? {}).find(([, code]) => code === e.keyCode)?.[0];
  if (typing && ![38, 40, 13, 27].includes(e.keyCode)) return;
  const button = (!typing && custom) || NAV_KEYS[e.keyCode] || (e.keyCode === 13 && "ok") ||
    (BACK_KEYS.has(e.keyCode) && "back") || PC_KEYS[e.code] || TV_KEYS[e.keyCode];
  if (!button) return;
  e.preventDefault();
  if (e.repeat) { sink(button, true, 1, true); return; }
  set("key", button, down, 1);
}
addEventListener("keydown", handleKey);
addEventListener("keyup", handleKey);
addEventListener("blur", () => { for (const b of [...BUTTONS, "ok", "back"]) set("key", b, false, 1); });

export const okButton = () => (isTv ? settings.ok : "start");
export { KEYBOARD };
