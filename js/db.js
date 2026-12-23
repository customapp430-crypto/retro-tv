import { SYSTEMS } from "./systems.js";

const STORES = ["games", "roms", "sram", "states"];
let opening;

function open() {
  opening ??= new Promise((resolve, reject) => {
    const rq = indexedDB.open("retro-tv", 1);
    rq.onupgradeneeded = () => {
      for (const s of STORES) rq.result.createObjectStore(s);
    };
    rq.onsuccess = () => resolve(rq.result);
    rq.onerror = () => reject(rq.error);
  });
  return opening;
}

async function run(store, mode, fn) {
  const db = await open();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(store, mode);
    const rq = fn(tx.objectStore(store));
    tx.oncomplete = () => resolve(rq?.result);
    tx.onabort = tx.onerror = () => reject(tx.error);
  });
}

export const get = (store, key) => run(store, "readonly", (s) => s.get(key));
export const all = (store) => run(store, "readonly", (s) => s.getAll());
export const put = (store, key, value) => run(store, "readwrite", (s) => s.put(value, key));
export const del = (store, key) => run(store, "readwrite", (s) => s.delete(key));

export async function removeGame(id) {
  await Promise.all([
    del("games", id), del("roms", id), del("sram", id),
    ...["sram", "states"].map((store) => run(store, "readwrite", (s) => s.delete(IDBKeyRange.bound(id + "/", id + "/\uffff")))),
  ]);
}

const DEFAULTS = { cores: {}, aspect: "4:3", smooth: false, ok: "b", fps: false };
export const settings = { ...DEFAULTS };
try { Object.assign(settings, JSON.parse(localStorage.getItem("settings") || "{}")); } catch {}
if (settings.core) { settings.cores = { snes: settings.core, ...settings.cores }; delete settings.core; }
export const coreFor = (system) => settings.cores[system] ?? SYSTEMS[system].cores[0][0];
export function setSetting(key, value) {
  settings[key] = value;
  localStorage.setItem("settings", JSON.stringify(settings));
}
