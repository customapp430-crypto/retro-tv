import { Nostalgist } from "../vendor/nostalgist.js";

const audio = [];
const NativeAudio = window.AudioContext;
window.AudioContext = class extends NativeAudio { constructor(...a) { super(...a); audio.push(this); } };

let frames = 0;
const nativeRaf = window.requestAnimationFrame.bind(window);
window.requestAnimationFrame = (fn) => nativeRaf((t) => { frames++; fn(t); });

for (const type of ["keydown", "keyup"]) {
  window.addEventListener(type, (e) => { e.stopImmediatePropagation(); parent.retroKey?.(e); }, true);
}

const ORDER = ["b", "a", "y", "x", "l", "r", "start", "select", "up", "down", "left", "right"];
const keys = {};
ORDER.forEach((b, i) => {
  keys[`input_player1_${b}`] = String.fromCharCode(97 + i);
  keys[`input_player2_${b}`] = String.fromCharCode(97 + 12 + i);
});

let emu;
window.start = async ({ core, rom, sram, state, smooth }) => {
  const at = (ext) => new URL(`../cores/${core}_libretro.${ext}`, import.meta.url);
  emu = await Nostalgist.launch({
    element: document.getElementById("canvas"),
    core: { name: core, js: at("js"), wasm: at("wasm") },
    rom: { fileName: "game.sfc", fileContent: new Blob([rom]) },
    ...(sram && { sram: new Blob([sram]) }),
    ...(state && { state: new Blob([state]) }),
    size: { width: 1024, height: 896 },
    respondToGlobalEvents: false,
    retroarchConfig: {
      ...keys,
      input_joypad_driver: "null",
      input_menu_toggle: "nul",
      pause_nonactive: false,
      audio_latency: 96,
      video_smooth: smooth,
      video_force_aspect: false,
      video_font_enable: false,
    },
  });
};
window.press = (button, down, player) => {
  for (const a of audio) if (a.state === "suspended") a.resume();
  emu[down ? "pressDown" : "pressUp"](button, player);
};
window.pause = () => emu.pause();
window.resume = () => emu.resume();
window.restart = () => emu.restart();
window.frames = () => frames;
window.saveState = async () => {
  const { state, thumbnail } = await emu.saveState();
  return { state: await state.arrayBuffer(), thumb: thumbnail && await thumbnail.arrayBuffer() };
};
window.loadState = (bytes) => emu.loadState(new Blob([bytes]));
window.saveSram = async () => new Uint8Array(await (await emu.saveSRAM()).arrayBuffer());
