import * as db from "./db.js";
import * as game from "./game.js";
import * as input from "./input.js";
import { button, ensureFocus, focus, focusables, h, move, openLayer, toast, topLayer } from "./nav.js";
import { download, freeGames, importRom } from "./roms.js";
import * as repos from "./repos.js";
import { ACCEPT, MAX_FILE, SYSTEMS, shortName, systemOf } from "./systems.js";
import { onLink, openLink } from "./link.js";
import qrcode from "../vendor/qrcode.mjs";

const $ = (id) => document.getElementById(id);
const when = (ms) => new Intl.DateTimeFormat("es", { dateStyle: "medium", timeStyle: "short" }).format(ms);

// ---------- Biblioteca ----------
let urls = [];
function card(title, detail, image, onclick) {
  const shot = h("div", { className: "shot" });
  const name = () => shot.replaceChildren(h("span", { textContent: title }));
  if (image) shot.append(h("img", { src: image, alt: "", loading: "lazy", onerror: name }));
  else name();
  const el = h("button", { className: "card", onclick }, shot, h("b", { textContent: title }), h("small", { textContent: detail }));
  el.dataset.f = "";
  return el;
}

const inFilter = (g) => !SYSTEMS[db.settings.filter] || systemOf(g) === db.settings.filter;
function renderFilter() {
  $("filter").replaceChildren(...["all", ...Object.keys(SYSTEMS)].map((id) => {
    const b = button(id === "all" ? "Todas" : shortName(id), async () => {
      db.setSetting("filter", id);
      for (const el of $("filter").children) el.setAttribute("aria-pressed", el === b);
      await renderLibrary(null, true);
    });
    b.setAttribute("aria-pressed", id === (SYSTEMS[db.settings.filter] ? db.settings.filter : "all"));
    return b;
  }));
}

async function renderLibrary(focusId, keepFocus) {
  const stored = await db.all("games");
  const games = stored.filter(inFilter);
  games.sort((a, b) => !!a.bios - !!b.bios || (b.lastPlayed ?? b.added) - (a.lastPlayed ?? a.added));
  urls.forEach(URL.revokeObjectURL);
  urls = [];
  const covers = Object.fromEntries(freeGames.map((g) => [g.id, g.cover]));
  $("mineGrid").replaceChildren(...games.map((g) => {
    let image = covers[g.id];
    if (g.shot) { image = URL.createObjectURL(new Blob([g.shot], { type: "image/png" })); urls.push(image); }
    const el = card(g.title, `${shortName(systemOf(g))} · ${g.bios ? "BIOS" : g.lastPlayed ? when(g.lastPlayed) : "Sin jugar"}`, image, () => openGame(g));
    el.dataset.id = g.id;
    return el;
  }));
  $("empty").hidden = games.length > 0;
  $("freeArcade").hidden = db.settings.filter !== "arcade";
  const have = new Set(stored.map((g) => g.id));
  $("freeGrid").replaceChildren(...freeGames.filter((g) => inFilter(g) && !have.has(g.id)).map((g) => card(g.title, `${shortName(g.system)} · ${g.author}`, g.cover, () => openFree(g))));
  if (!keepFocus && !topLayer() && !game.current()) {
    const target = focusId && document.querySelector(`[data-id="${CSS.escape(focusId)}"]`);
    focus(target || $("mineGrid").firstElementChild || $("freeGrid").firstElementChild);
  }
}

async function launch(g, resume) {
  const wait = openLayer(() => [h("h2", { textContent: g.title }), h("p", { textContent: "Cargando el emulador…" })], { onBack() {} });
  try { await game.start(g, { resume }); }
  catch (e) { console.error(e); toast(e.message, 7000); }
  finally { wait.close(); if (game.current()) game.resume(); }
}

async function openGame(g, checked) {
  if (g.bios) {
    openLayer((l) => [
      h("h2", { textContent: g.title }),
      h("p", { textContent: `${g.file} no es un juego: lo necesitan otros juegos arcade para funcionar.` }),
      h("div", { className: "list" }, button("Volver", l.close), button("Eliminar de esta TV", () => { l.close(); confirmDelete(g); })),
    ]);
    return;
  }
  const { missing } = checked ? { missing: [] } : await game.dependencies(g);
  if (missing.length) {
    openLayer((l) => {
      const status = h("p", { className: "mono" });
      const dlBtn = button("Descargar desde Internet Archive", async () => {
        const mb = (n) => (n / 1048576).toFixed(1);
        for (const m of missing) {
          status.textContent = `Descargando ${m.name}…`;
          try {
            const rom = { file: encodeURIComponent(m.name), title: m.name };
            const bytes = await repos.downloadRom("arcade", rom, (got, total) => {
              status.textContent = total
                ? `Descargando ${m.name}… ${mb(got)} / ${mb(total)} MB (${Math.round(got / total * 100)}%)`
                : `Descargando ${m.name}… ${mb(got)} MB`;
            });
            await importRom(m.name, bytes);
          } catch (e) { status.textContent = e.message; return; }
        }
        status.textContent = "";
        l.close();
        toast("BIOS descargada");
        openGame(g, false);
      });
      return [
        h("h2", { textContent: `Puede faltar ${missing.map((m) => m.name).join(" y ")}` }),
        h("p", { textContent: missing.some((m) => m.bios) ? "Es la BIOS de la placa original. Sin ella este juego no arranca, salvo que venga dentro del mismo archivo." : "Este juego es una versión de otro y puede usar parte de sus archivos." }),
        status,
        h("div", { className: "list" },
          dlBtn,
          button("Agregar archivos", () => { l.close(); openAdd(); }),
          button("Abrir de todos modos", () => { l.close(); openGame(g, true); }),
          button("Eliminar de esta TV", () => { l.close(); confirmDelete(g); })),
      ];
    });
    return;
  }
  const auto = await db.get("states", `${g.id}/${db.coreFor(systemOf(g))}/auto`);
  if (!auto) return launch(g, false);
  openLayer((l) => [
    h("h2", { textContent: g.title }),
    h("div", { className: "list" },
      button("Continuar", () => { l.close(); launch(g, true); }, when(auto.date)),
      button("Empezar desde el inicio", () => { l.close(); launch(g, false); }),
      button("Eliminar de esta TV", () => { l.close(); confirmDelete(g); })),
  ]);
}
function confirmDelete(g) {
  openLayer((l) => [
    h("h2", { textContent: `¿Eliminar ${g.title}?` }),
    h("p", { textContent: "También se borran sus partidas guardadas. No se puede deshacer." }),
    h("div", { className: "list" },
      button("Conservar", l.close),
      button("Eliminar", async () => { l.close(); await db.removeGame(g.id); await renderLibrary(); toast("Juego eliminado"); })),
  ]);
}

async function fetchGame(url, name, extra) {
  const bar = h("progress", { max: 1 });
  const l = openLayer(() => [h("h2", { textContent: extra?.title ?? name }), h("p", { textContent: "Descargando…" }), bar], { onBack() {} });
  try {
    const bytes = await download(url, (got, total) => { if (total) bar.value = Math.min(1, got / total); });
    return await importRom(name, bytes, extra);
  } catch (e) { toast(e.message, 7000); return null; }
  finally { l.close(); }
}
async function openFree(f) {
  const g = await fetchGame(f.url, f.file, { id: f.id, title: f.title, system: f.system });
  if (!g) return;
  await launch(g, false);
}

// ---------- Agregar ----------
let linkText = "", linkUrl = "";
function qrSvg(text) {
  const q = qrcode(0, "M");
  q.addData(text);
  q.make();
  const n = q.getModuleCount();
  let d = "";
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (q.isDark(y, x)) d += `M${x} ${y}h1v1h-1z`;
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("viewBox", `0 0 ${n} ${n}`);
  const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
  path.setAttribute("d", d);
  path.setAttribute("fill", "#1c1a26");
  svg.append(path);
  return svg;
}
function openAdd() {
  const qr = h("div", { className: "qr", textContent: "Conectando…" });
  const status = h("p", { className: "mono", textContent: linkText });
  const field = h("input", { type: "url", placeholder: "https://…/juego.sfc", ariaLabel: "Dirección del juego" });
  field.dataset.f = "";
  const file = h("input", { type: "file", accept: ACCEPT, multiple: true, hidden: true });
  file.onchange = async () => {
    for (const f of file.files) {
      try {
        if (f.size > MAX_FILE) throw new Error(`${f.name} es demasiado grande.`);
        const g = await importRom(f.name, new Uint8Array(await f.arrayBuffer()));
        toast(`${g.title} agregado`);
      } catch (e) { toast(e.message, 6000); }
    }
    renderLibrary();
  };
  const l = openLayer(() => [
    h("h2", { textContent: "Agregar juegos" }),
    h("div", { className: "link" }, qr, h("ol", {},
      h("li", { textContent: "Escanea el código con el teléfono." }),
      h("li", { textContent: "Elige tus juegos, sueltos o en .zip." }),
      h("li", { textContent: "El teléfono también sirve como control." }))),
    status,
    h("div", { className: "list" },
      button("Listo", () => l.close()),
      input.isTv ? null : button("Elegir archivos de este equipo", () => file.click()),
      field,
      button("Descargar desde esa dirección", async () => {
        let u;
        try { u = new URL(field.value.trim()); } catch { return toast("Escribe la dirección completa, con https://"); }
        if (u.protocol !== "https:") return toast("La dirección tiene que empezar con https://");
        l.close();
        const g = await fetchGame(u.href, decodeURIComponent(u.pathname.split("/").pop()) || "juego.sfc");
        if (g) { await renderLibrary(g.id); toast(`${g.title} agregado`); }
      })),
    file,
  ]);
  onLink({
    connected() { linkText = "Teléfono conectado."; status.textContent = linkText; if (!status.isConnected) toast(linkText); },
    progress(name, p) { status.textContent = `Recibiendo ${name}: ${Math.round(p * 100)} %`; },
    saved(g) { status.textContent = `${g.title} agregado.`; toast(`${g.title} agregado`); renderLibrary(); },
    failed(text) { status.textContent = text; },
  });
  openLink().then((url) => { linkUrl = url; qr.replaceChildren(qrSvg(url)); qr.title = linkUrl; })
    .catch(() => { qr.textContent = "No se pudo conectar. Cierra y vuelve a intentar."; });
}

// ---------- Control ----------
const NAMES = { up: "Arriba", down: "Abajo", left: "Izq.", right: "Der.", a: "A", b: "B", x: "X", y: "Y", l: "L", r: "R", start: "Start", select: "Select" };
let testing = null;
function padStatus() {
  const n = input.pads().length;
  $("padStatus").textContent = n === 0 ? "Sin gamepad" : n === 1 ? "Gamepad conectado" : `${n} gamepads conectados`;
}
function openPad() {
  const cells = Object.fromEntries(input.BUTTONS.map((b) => {
    const el = h("i", { textContent: NAMES[b] });
    el.dataset.b = b;
    return [b, el];
  }));
  const info = h("p", { className: "mono" });
  const raw = h("p", { className: "mono", textContent: "Presiona botones para probarlos." });
  const tick = setInterval(() => {
    const list = input.pads();
    info.textContent = list.length
      ? list.map((p) => `${p.id} (${p.mapping === "standard" ? "reconocido" : "genérico"})`).join(" · ")
      : "La TV no informa ningún gamepad. Empareja el control en los ajustes de Bluetooth y presiona un botón.";
    const on = list.flatMap((p) => input.rawActive(p)).map((b) => ("b" in b ? `botón ${b.b}` : "h" in b ? `cruceta ${b.d}` : `eje ${b.a} ${b.s > 0 ? "+" : "−"}`));
    if (on.length) raw.textContent = `Gamepad: ${on.join(", ")}`;
  }, 80);
  const onKey = (e) => { raw.textContent = `Tecla: ${e.key} (${e.keyCode})`; };
  addEventListener("keydown", onKey, true);
  testing = (b, down) => cells[b]?.classList.toggle("on", down);
  const l = openLayer(() => [
    h("h2", { textContent: "Control" }), info,
    h("div", { className: "pad" }, ...Object.values(cells)), raw,
    h("div", { className: "list" },
      button("Listo", () => l.close()),
      button("Asignar botones", () => { l.close(); assign(); }),
      button("Volver a la asignación original", () => { input.clearMaps(); toast("Asignación original restaurada"); })),
  ]);
  l.onClose = () => { clearInterval(tick); removeEventListener("keydown", onKey, true); testing = null; };
}
function assign() {
  const order = ["up", "down", "left", "right", "b", "a", "y", "x", "l", "r", "start", "select"];
  const LONG = { ...NAMES, left: "Izquierda", right: "Derecha" };
  const POS = { b: " (abajo)", a: " (derecha)", y: " (izquierda)", x: " (arriba)" };
  let i = 0, source = null, waiting = true, timer;
  const map = {};
  const label = h("p", { className: "big" });
  const l = openLayer(() => [h("h2", { textContent: "Asignar botones" }),
    h("p", { textContent: "Presiona en tu control el botón que se indica. Si no lo tiene, espera 8 segundos." }), label], { onBack() {} });
  const show = () => {
    label.textContent = LONG[order[i]] + (POS[order[i]] ?? "");
    clearTimeout(timer);
    timer = setTimeout(next, 8000);
  };
  const next = () => {
    if (++i < order.length) return show();
    clearTimeout(timer);
    input.setCapture(null);
    if (source) input.saveMap(source, map);
    l.close();
    toast(source ? "Botones asignados" : "No se detectó ningún botón");
  };
  const take = (from, bind) => {
    if (source && source !== from) return;
    const used = Object.values(map).some((v) => JSON.stringify(v) === JSON.stringify(bind));
    if (used) return;
    source = from;
    map[order[i]] = bind;
    waiting = true;
    next();
  };
  input.setCapture((e) => {
    if (e.key) { if (e.down) take(input.KEYBOARD, e.key); return; }
    if (!e.binds.length) { waiting = false; return; }
    if (!waiting) take(e.pad.id, [e.binds[0]]);
  });
  show();
}

// ---------- Repositorios ----------
function openRepos() {
  const list = repos.getRepos();
  if (!list.length) return openAddRepo();
  if (list.length === 1) return openRepoBrowse(list[0]);
  const l = openLayer((api) => [
    h("h2", { textContent: "Repositorios" }),
    h("div", { className: "list" },
      ...list.map((r) => button(r.name, () => { api.close(); openRepoBrowse(r); }, r.name)),
      button("Agregar repositorio", () => { api.close(); openAddRepo(); }),
      button("Volver", api.close)),
  ]);
}

function openAddRepo() {
  const field = h("input", { type: "url", placeholder: "https://archive.org", ariaLabel: "Dirección del repositorio" });
  field.dataset.f = "";
  const l = openLayer((api) => [
    h("h2", { textContent: "Agregar repositorio" }),
    h("p", { textContent: "Pega la dirección del sitio. Se soporta Internet Archive." }),
    h("div", { className: "list" },
      field,
      button("Agregar", () => {
        const url = field.value.trim();
        if (!url) return toast("Escribe la dirección del sitio.");
        if (!repos.isSupported(url)) return toast("Ese sitio no está soportado todavía.");
        const r = repos.addRepo(url);
        if (!r) return toast("Ese repositorio ya está agregado.");
        api.close();
        toast(`${r.name} agregado`);
        openRepoBrowse(r);
      }),
      button("Volver", api.close)),
  ]);
}

function openRepoBrowse(repo) {
  let system = "", allRoms = [], query = "";
  const PAGE_SIZE = 60;
  let page = 1, pages = 1;
  const grid = h("div", { className: "grid repo-grid" });
  const status = h("p", { className: "mono" });
  const pageInfo = h("p", { className: "mono" });
  const field = h("input", { type: "search", placeholder: "Buscar por nombre…", ariaLabel: "Buscar en repositorio" });
  field.dataset.f = "";

  const systemBar = h("div", { className: "letters" });
  for (const s of repos.availableSystems()) {
    const b = h("button", { textContent: s.name, onclick: () => loadSystem(s.id) });
    b.dataset.f = "";
    systemBar.append(b);
  }

  function filtered() {
    const q = query.toLowerCase();
    return q ? allRoms.filter((r) => r.title.toLowerCase().includes(q)) : allRoms;
  }

  function renderPage() {
    const list = filtered();
    pages = Math.max(1, Math.ceil(list.length / PAGE_SIZE));
    if (page > pages) page = pages;
    const slice = list.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);
    grid.replaceChildren(...slice.map((rom) =>
      card(rom.title, rom.size, "", () => downloadAndImport(system, rom))));
    pageInfo.textContent = list.length ? `Página ${page} de ${pages} · ${list.length} juegos` : "";
    if (!list.length && !status.textContent) status.textContent = "Sin resultados.";
    if (document.activeElement !== field) focus(grid.firstElementChild || field);
  }

  async function loadSystem(sys) {
    system = sys; page = 1; query = ""; field.value = "";
    status.textContent = "Cargando lista…";
    grid.replaceChildren();
    pageInfo.textContent = "";
    for (const b of systemBar.children) b.classList.toggle("active", b.textContent === repos.availableSystems().find((s) => s.id === sys)?.name);
    try {
      allRoms = await repos.browse(sys);
      status.textContent = "";
      renderPage();
    } catch (e) { status.textContent = e.message; }
  }

  async function downloadAndImport(sys, rom) {
    const mb = (n) => (n / 1048576).toFixed(1);
    status.textContent = `Descargando ${rom.title}…`;
    try {
      const bytes = await repos.downloadRom(sys, rom, (got, total) => {
        status.textContent = total
          ? `Descargando ${rom.title}… ${mb(got)} / ${mb(total)} MB (${Math.round(got / total * 100)}%)`
          : `Descargando ${rom.title}… ${mb(got)} MB`;
      });
      status.textContent = "Importando…";
      const saved = await importRom(rom.file, bytes, { system: sys });
      status.textContent = "";
      toast(`${saved.title} importado`);
      renderLibrary();
    } catch (e) {
      status.textContent = e.message;
    }
  }

  field.oninput = () => { query = field.value; page = 1; renderPage(); };

  const prevBtn = button("← Anterior", () => { if (page > 1) { page--; renderPage(); } });
  const nextBtn = button("Siguiente →", () => { if (page < pages) { page++; renderPage(); } });

  const l = openLayer((api) => [
    h("h2", { textContent: repo.name }),
    systemBar,
    field,
    status,
    grid,
    pageInfo,
    h("div", { className: "repo-nav" }, prevBtn, nextBtn),
    h("div", { className: "list" },
      button("Volver", api.close),
      button("Eliminar repositorio", () => {
        repos.removeRepo(repo.id);
        api.close();
        toast(`${repo.name} eliminado`);
      })),
  ]);
  loadSystem("snes");
}

// ---------- Ajustes ----------
function openSettings() {
  const cycle = (key, options) => {
    const at = options.findIndex(([v]) => v === db.settings[key]);
    return [options[at]?.[1] ?? options[0][1], () => { db.setSetting(key, options[(at + 1) % options.length][0]); l.render(); }];
  };
  const row = (label, key, options) => { const [text, next] = cycle(key, options); return button(label, next, text); };
  const space = h("p", { className: "mono" });
  navigator.storage?.estimate?.().then(({ usage, quota }) => {
    const gb = (n) => (n < 1e9 ? `${Math.round(n / 1e6)} MB` : `${(n / 1e9).toFixed(1).replace(".", ",")} GB`);
    space.textContent = `Espacio para juegos: ${gb(usage)} usados de ${gb(quota)} que permite este navegador.`;
  }).catch(() => {});
  const coreRow = (id) => {
    const list = SYSTEMS[id].cores;
    const at = Math.max(0, list.findIndex(([core]) => core === db.coreFor(id)));
    return button(`Motor de ${SYSTEMS[id].name}`, () => {
      db.setSetting("cores", { ...db.settings.cores, [id]: list[(at + 1) % list.length][0] });
      l.render();
    }, list[at][1]);
  };
  const l = openLayer((api) => [
    h("h2", { textContent: "Ajustes" }),
    h("div", { className: "list" },
      ...["snes", "gba", "arcade"].map(coreRow),
      row("Formato de imagen", "aspect", [["4:3", "Como en la época"], ["8:7", "Píxeles cuadrados"]]),
      row("Imagen", "smooth", [[false, "Píxeles nítidos"], [true, "Suavizada"]]),
      input.isTv ? row("Botón OK en el juego", "ok", [["b", "B"], ["a", "A"], ["start", "Start"]]) : null,
      row("Mostrar velocidad", "fps", [[false, "No"], [true, "Sí"]]),
      button("Listo", api.close)),
    h("p", { textContent: "Si un juego va lento, cambia el motor de su consola. Cada motor guarda sus propias partidas; sólo en SNES las que se guardan dentro del juego sirven en los dos. En arcade, cada motor puede pedir una versión distinta del archivo, y MAME no permite guardar puntos en todos los juegos." }),
    space,
  ]);
}

// ---------- Menú del juego ----------
async function openMenu() {
  if (!game.running()) return;
  game.pause();
  const dates = await game.slotDates();
  const g = game.current().game;
  const resumeGame = () => { l.close(); game.resume(); };
  const tap = (b) => { resumeGame(); setTimeout(() => { game.press(b, true, 1); setTimeout(() => game.press(b, false, 1), 120); }, 80); };
  const slots = (title, onPick, needsSave) => openLayer((s) => [
    h("h2", { textContent: title }),
    h("div", { className: "list" }, ...dates.map((d, i) => {
      const b = button(`Espacio ${i + 1}`, () => { s.close(); l.close(); onPick(i + 1); }, d ? when(d) : "Vacío");
      b.disabled = needsSave && !d;
      return b;
    }), button("Volver", () => s.close())),
  ]);
  const { keys, start = "Start", select = "Select" } = SYSTEMS[systemOf(g)];
  const l = openLayer(() => [
    h("h2", { textContent: g.title }),
    keys ? h("p", { textContent: keys }) : null,
    h("div", { className: "list" },
      button("Seguir jugando", resumeGame),
      select === "ficha" ? button("Poner una ficha", () => tap("select")) : null,
      button(`Presionar ${start}`, () => tap("start")),
      select && select !== "ficha" ? button(`Presionar ${select}`, () => tap("select")) : null,
      button("Guardar punto", () => slots("Guardar punto", async (n) => {
        try { await game.save(n); toast("Punto guardado"); } catch { toast("No se pudo guardar. Inténtalo de nuevo."); }
      })),
      button("Cargar punto", () => slots("Cargar punto", (n) => game.load(n), true)),
      button("Reiniciar el juego", () => { l.close(); game.restart(); }),
      button("Guardar y salir", async () => {
        l.close();
        const saved = await game.quit();
        await renderLibrary(g.id);
        if (!saved) toast("No se pudo guardar el punto de salida.");
      })),
  ], { onBack: resumeGame });
}
game.setOnSlow((fps, system) => toast(`El juego va a ${fps} fps.${SYSTEMS[system].cores[1] ? " Prueba el otro motor en Ajustes." : ""}`, 7000));

// ---------- Entrada ----------
const held = {};
let repeat;
function ui(b, player, fromKeyRepeat) {
  const dirs = { up: 1, down: 1, left: 1, right: 1 };
  if (dirs[b]) return move(b);
  if (fromKeyRepeat) return;
  if (b === "ok" || b === "b" || b === "start") {
    ensureFocus();
    const el = document.activeElement;
    if (el?.tagName === "INPUT") return move("down");
    if (focusables().includes(el)) el.click();
  } else if (b === "back" || b === "a" || b === "menu") topLayer()?.back();
}
input.onInput((b, down, player, isRepeat) => {
  if (testing && !isRepeat) testing(b, down);
  if (game.running()) {
    if (isRepeat) return;
    if (b === "back" || b === "menu") { if (down) openMenu(); return; }
    if (b === "ok") b = input.okButton();
    held[player + b] = down;
    if (held[player + "start"] && held[player + "select"]) { held[player + "start"] = held[player + "select"] = false; return openMenu(); }
    return game.press(b, down, player);
  }
  clearInterval(repeat);
  if (!down) return;
  ui(b, player, isRepeat);
  if (!isRepeat && ["up", "down", "left", "right"].includes(b)) {
    const t = Date.now();
    repeat = setInterval(() => { if (Date.now() - t > 420) move(b); }, 110);
  }
});
window.retroKey = input.handleKey;
document.addEventListener("visibilitychange", () => { if (document.hidden) openMenu(); });

$("btnAdd").onclick = openAdd;
$("btnRepos").onclick = openRepos;
$("btnPad").onclick = openPad;
$("btnSettings").onclick = openSettings;
addEventListener("gamepadconnected", () => { padStatus(); toast("Gamepad conectado"); });
addEventListener("gamepaddisconnected", () => { padStatus(); if (game.running()) openMenu(); });
padStatus();
renderFilter();
renderLibrary().catch((e) => { console.error(e); toast("Este navegador no permite guardar juegos.", 8000); });
