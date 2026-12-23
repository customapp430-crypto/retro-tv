import { importRom } from "./roms.js";
import { MAX_FILE } from "./systems.js";
import { phonePress, phonePlayer, phoneGone } from "./input.js";

let peer, opening;
let events = {};
export function onLink(e) { events = e; }

function newId() {
  const abc = "abcdefghjkmnpqrstuvwxyz23456789";
  return "retrotv-" + Array.from(crypto.getRandomValues(new Uint8Array(12)), (n) => abc[n % abc.length]).join("");
}

export function openLink() {
  if (peer && !peer.destroyed && !peer.disconnected) return opening;
  peer?.destroy();
  opening = new Promise((resolve, reject) => {
    if (!window.Peer) return reject(new Error("No se pudo cargar la conexión con el teléfono."));
    const id = newId();
    peer = new window.Peer(id);
    peer.on("open", () => resolve(new URL(`phone.html#${id}`, location.href).href));
    peer.on("error", (e) => reject(e));
    peer.on("connection", accept);
    setTimeout(() => reject(new Error("Sin respuesta")), 15000);
  });
  opening.catch(() => { peer?.destroy(); peer = null; });
  return opening;
}

function accept(conn) {
  const files = new Map();
  conn.on("open", () => { conn.send({ t: "hello", player: phonePlayer(conn.peer) }); events.connected?.(); });
  conn.on("close", () => phoneGone(conn.peer));
  conn.on("error", () => phoneGone(conn.peer));
  conn.on("data", async (m) => {
    if (m?.t === "btn") return phonePress(conn.peer, m.b, !!m.d);
    if (m?.t === "start") {
      if (!(m.size > 0 && m.size <= MAX_FILE)) return conn.send({ t: "error", f: m.f, text: "El archivo es demasiado grande. El máximo es 160 MB." });
      files.set(m.f, { name: String(m.name), size: m.size, got: 0, bytes: new Uint8Array(m.size) });
      return;
    }
    const file = files.get(m?.f);
    if (!file || m.t !== "chunk") return;
    const part = new Uint8Array(m.data);
    if (file.got + part.length > file.size) { files.delete(m.f); return; }
    file.bytes.set(part, file.got);
    file.got += part.length;
    conn.send({ t: "ack", f: m.f, got: file.got });
    events.progress?.(file.name, file.got / file.size);
    if (file.got < file.size) return;
    files.delete(m.f);
    try {
      const game = await importRom(file.name, file.bytes);
      conn.send({ t: "saved", f: m.f, title: game.title });
      events.saved?.(game);
    } catch (e) {
      conn.send({ t: "error", f: m.f, text: e.message });
      events.failed?.(e.message);
    }
  });
}
