const layers = document.getElementById("layers");
const library = document.getElementById("library");
export const scope = () => layers.lastElementChild ?? library;

export function focusables() {
  return [...scope().querySelectorAll("[data-f]")].filter((e) => !e.disabled && e.offsetParent !== null);
}
export function focus(el) {
  if (!el) return;
  el.focus({ preventScroll: true });
  el.scrollIntoView({ block: "nearest", inline: "nearest" });
}
export function ensureFocus() {
  if (!scope().contains(document.activeElement)) focus(focusables()[0]);
}

export function move(dir) {
  const from = document.activeElement;
  if (!scope().contains(from)) return ensureFocus();
  const r = from.getBoundingClientRect();
  const horizontal = dir === "left" || dir === "right";
  const sign = dir === "right" || dir === "down" ? 1 : -1;
  let best, bestScore = Infinity;
  for (const el of focusables()) {
    if (el === from) continue;
    const q = el.getBoundingClientRect();
    const main = horizontal ? (sign > 0 ? q.left - r.right : r.left - q.right) : (sign > 0 ? q.top - r.bottom : r.top - q.bottom);
    if (main < -4) continue;
    const overlap = horizontal ? Math.min(r.bottom, q.bottom) - Math.max(r.top, q.top) : 1;
    if (horizontal && overlap <= 0) continue;
    const cross = horizontal ? 0 : Math.max(0, Math.max(q.left - r.right, r.left - q.right)) + Math.abs(q.left - r.left) * 0.01;
    const score = main * 3 + cross;
    if (score < bestScore) { best = el; bestScore = score; }
  }
  focus(best);
}

export function h(tag, props = {}, ...children) {
  const el = Object.assign(document.createElement(tag), props);
  el.append(...children.filter((c) => c != null));
  return el;
}
export function button(label, onclick, detail) {
  const b = h("button", { onclick }, h("span", { textContent: label }), detail != null ? h("span", { textContent: detail }) : null);
  b.dataset.f = "";
  return b;
}

export function openLayer(build, { onBack } = {}) {
  const back = document.activeElement;
  const layer = h("div", { className: "layer" });
  const sheet = h("div", { className: "sheet" });
  sheet.setAttribute("role", "dialog");
  sheet.setAttribute("aria-modal", "true");
  layer.append(sheet);
  const api = {
    sheet,
    close() {
      if (!layer.isConnected) return;
      layer.remove();
      api.onClose?.();
      if (back?.isConnected) focus(back);
    },
    back() { (onBack ?? api.close)(); },
    render() {
      const at = focusables().indexOf(document.activeElement);
      sheet.replaceChildren(...build(api).filter(Boolean));
      if (layer.isConnected) focus(focusables()[Math.max(0, at)]);
    },
  };
  layer.api = api;
  sheet.append(...build(api).filter(Boolean));
  layers.append(layer);
  focus(focusables()[0]);
  return api;
}
export const topLayer = () => layers.lastElementChild?.api;

let toastTimer;
export function toast(text, ms = 3500) {
  const t = document.getElementById("toast");
  t.textContent = text;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.textContent = ""; }, ms);
}
