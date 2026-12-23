import { MAX_FILE } from "./systems.js";

const $ = (id) => document.getElementById(id);
const status = $("status");
const id = location.hash.slice(1);
const CHUNK = 48 * 1024;
let conn, peer;
const waiting = new Map();

function connect() {
  if (!/^retrotv-[a-z0-9]{12}$/.test(id)) { status.textContent = "Escanea el código que muestra la TV."; return; }
  peer = new window.Peer();
  peer.on("error", (e) => {
    status.textContent = e.type === "peer-unavailable" ? "Ese código ya no sirve. Escanea el que muestra la TV." : "No se pudo conectar. Reintentando…";
    if (e.type !== "peer-unavailable") retry();
  });
  peer.on("open", () => {
    conn = peer.connect(id, { reliable: true });
    const slow = setTimeout(() => { status.textContent = "No se pudo llegar a la TV. Usa la misma red Wi-Fi."; }, 15000);
    conn.on("open", () => {
      clearTimeout(slow);
      status.textContent = "Conectado";
      $("tab").hidden = false;
      show($("pad").hidden ? "send" : "pad");
    });
    conn.on("data", (m) => {
      if (m.t === "hello") status.textContent = `Conectado como jugador ${m.player}`;
      else waiting.get(m.f)?.(m);
    });
    conn.on("close", () => { status.textContent = "Se cortó la conexión. Reintentando…"; retry(); });
  });
}
let retrying;
function retry() {
  clearTimeout(retrying);
  retrying = setTimeout(() => { peer?.destroy(); connect(); }, 2000);
}

function show(which) {
  $("send").hidden = which !== "send";
  $("pad").hidden = which !== "pad";
  $("tab").textContent = which === "send" ? "Usar como control" : "Enviar juegos";
}
$("tab").onclick = () => show($("pad").hidden ? "pad" : "send");

let next = 0;
async function send(file) {
  const f = ++next;
  const note = document.createElement("small");
  const li = document.createElement("li");
  li.append(file.name, note);
  $("list").prepend(li);
  note.textContent = "Enviando…";
  const bytes = new Uint8Array(await file.arrayBuffer());
  let sent = 0;
  await new Promise((done) => {
    const pump = (acked) => {
      while (sent < bytes.length && sent - acked < CHUNK * 8) {
        conn.send({ t: "chunk", f, data: bytes.slice(sent, sent + CHUNK) });
        sent += CHUNK;
      }
    };
    waiting.set(f, (m) => {
      if (m.t === "ack") { note.textContent = `Enviando: ${Math.round((m.got / bytes.length) * 100)} %`; return pump(m.got); }
      note.textContent = m.t === "saved" ? "Listo, ya está en la TV" : m.text;
      waiting.delete(f);
      done();
    });
    conn.send({ t: "start", f, name: file.name, size: bytes.length });
    if (bytes.length <= MAX_FILE) pump(0);
  });
}
$("files").onchange = async (e) => {
  const files = [...e.target.files];
  e.target.value = "";
  for (const file of files) await send(file);
};

const down = new Set();
function press(b, d) {
  if (down.has(b) === d) return;
  if (d) { down.add(b); navigator.vibrate?.(8); } else down.delete(b);
  if (conn?.open) conn.send({ t: "btn", b, d });
}
for (const el of document.querySelectorAll("#pad [data-b]")) {
  const set = (d) => { el.classList.toggle("on", d); press(el.dataset.b, d); };
  el.onpointerdown = (e) => { el.setPointerCapture(e.pointerId); set(true); };
  el.onpointerup = el.onpointercancel = el.onlostpointercapture = () => set(false);
}
const dpad = $("dpad");
const DIRS = ["right", "down", "left", "up"];
function steer(e) {
  const r = dpad.getBoundingClientRect();
  const x = (e.clientX - r.left) / r.width - 0.5, y = (e.clientY - r.top) / r.height - 0.5;
  const on = new Set();
  if (Math.hypot(x, y) > 0.1) {
    if (x > 0 && Math.abs(y) < x * 2.4) on.add("right");
    if (x < 0 && Math.abs(y) < -x * 2.4) on.add("left");
    if (y > 0 && Math.abs(x) < y * 2.4) on.add("down");
    if (y < 0 && Math.abs(x) < -y * 2.4) on.add("up");
  }
  for (const d of DIRS) press(d, on.has(d));
}
dpad.onpointerdown = (e) => { dpad.setPointerCapture(e.pointerId); steer(e); };
dpad.onpointermove = (e) => { if (dpad.hasPointerCapture(e.pointerId)) steer(e); };
dpad.onpointerup = dpad.onpointercancel = () => DIRS.forEach((d) => press(d, false));
addEventListener("contextmenu", (e) => e.preventDefault());
document.addEventListener("visibilitychange", () => { if (document.hidden) [...down].forEach((b) => press(b, false)); });

connect();
