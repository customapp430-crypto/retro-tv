async function proxyFetch(url) {
  const proxyUrl = "/proxy?url=" + encodeURIComponent(url);
  let res;
  try { res = await fetch(proxyUrl); }
  catch { throw new Error("No se pudo conectar al repositorio. Revisa tu conexión."); }
  if (!res.ok) throw new Error(`El repositorio respondió con error ${res.status}.`);
  return res;
}

function parseDoc(html) {
  return new DOMParser().parseFromString(html, "text/html");
}

// ---------- archive.org driver ----------
const ARCHIVE_SYSTEMS = {
  snes: { name: "SNES", path: "no-intro_snes/Super%20Nintendo" },
  nes:  { name: "NES",  path: "no-intro_nes_fds_romsets/Nintendo%20-%20Nintendo%20Entertainment%20System%20(20220625-005710)%20%5Bheadered%5D.zip" },
  gb:   { name: "Game Boy", path: "ef_Nintendo_Gameboy_No-Intro_2024-04-23" },
  gba:  { name: "GBA",  path: "gba-ptbr" },
  md:   { name: "Mega Drive", path: "no-intro_md/Mega%20Drive" },
  sms:  { name: "Master System", path: "no-intro_sms/Master%20System" },
  gg:      { name: "Game Gear", path: "no-intro_gg/Game%20Gear" },
  arcade:  { name: "Arcade", path: "mame-0.236-roms-split/MAME%200.236%20ROMs%20(split)" },
};

const archive = {
  id: "archive",
  name: "Internet Archive",
  match: (url) => /archive\.org/i.test(url),

  listUrl(system) {
    const sys = ARCHIVE_SYSTEMS[system];
    if (!sys) return null;
    return `https://archive.org/download/${sys.path}/`;
  },

  parseList(html) {
    const doc = parseDoc(html);
    const roms = [];
    for (const a of doc.querySelectorAll("table a")) {
      const href = a.getAttribute("href") || "";
      if (!href || href === "../" || href.startsWith("?") || href.endsWith("/")) continue;
      const name = decodeURIComponent(href);
      if (!/\.(zip|sfc|smc|nes|gb|gbc|gba|md|gen|sms|gg|bin)$/i.test(name)) continue;
      const title = name.replace(/\.[^.]+$/, "");
      const sizeCell = a.closest("tr")?.querySelector("td:last-child");
      const size = sizeCell?.textContent?.trim() || "";
      roms.push({ file: href, title, size });
    }
    return roms;
  },

  downloadUrl(system, rom) {
    const sys = ARCHIVE_SYSTEMS[system];
    if (!sys) return null;
    return `https://archive.org/download/${sys.path}/${rom.file}`;
  },
};

// ---------- Storage ----------
export function getRepos() {
  try { return JSON.parse(localStorage.getItem("repos") || "[]"); } catch { return []; }
}

export function addRepo(url) {
  url = url.replace(/\/+$/, "");
  if (!archive.match(url)) return null;
  const repos = getRepos();
  if (repos.some((r) => r.id === archive.id)) return null;
  const repo = { id: archive.id, name: archive.name, url, added: Date.now() };
  repos.push(repo);
  localStorage.setItem("repos", JSON.stringify(repos));
  return repo;
}

export function removeRepo(id) {
  localStorage.setItem("repos", JSON.stringify(getRepos().filter((r) => r.id !== id)));
}

export function isSupported(url) {
  return archive.match(url);
}

export function availableSystems() {
  return Object.entries(ARCHIVE_SYSTEMS).map(([id, s]) => ({ id, name: s.name }));
}

// ---------- Fetching ----------
export async function browse(system) {
  const url = archive.listUrl(system);
  if (!url) throw new Error("Consola no soportada.");
  const html = await (await proxyFetch(url)).text();
  return archive.parseList(html);
}

export async function downloadRom(system, rom, onProgress) {
  const url = archive.downloadUrl(system, rom);
  if (!url) throw new Error("Consola no soportada.");
  const res = await proxyFetch(url);
  const total = Number(res.headers.get("content-length")) || 0;
  const reader = res.body.getReader();
  const parts = [];
  let got = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    parts.push(value);
    got += value.length;
    onProgress?.(got, total);
  }
  return new Uint8Array(await new Blob(parts).arrayBuffer());
}
