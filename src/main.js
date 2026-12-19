import "./styles/tokens.css";
import "./styles/app.css";
import * as THREE from "three";
import { simulateDay, sampleDay, sunAt } from "./sim.js";
import { createStage } from "./three/stage.js";
import { createWorld } from "./three/world.js";
import { createCell } from "./three/cell.js";
import { createBattery } from "./three/battery.js";
import { createUI, CHAPTERS } from "./ui.js";

// 一天 24 小时，按所选速度循环播放；所有画面和数字都从 state.t 这一个时刻推出来
const SPEED = { slow: 0.08, mid: 0.3, fast: 1.2 }; // 每秒走过的小时数
const state = { t: 9.2, playing: true, speed: "mid", weather: "clear", chapter: "overview" };
const days = {};
const getDay = () => (days[state.weather] ??= simulateDay(state.weather));

const host = document.getElementById("stage");
const stage = createStage(host);
const loading = document.getElementById("loading");
const env = { envMap: stage.envMap };
const [world, cell, battery] = await Promise.all([
  createWorld(), createCell(env), createBattery(env),
]).catch((error) => {
  loading.textContent = "模型加载失败，请刷新页面重试";
  throw error;
});
loading.remove();
const views = { overview: world.views.overview, use: world.views.use, grid: world.views.grid, cell: cell.view, battery: battery.view };

const ui = createUI({
  state, getDay,
  on: {
    chapter: setChapter,
    overlays(visible) { world.overlays.visible = visible; },
    time(t) { state.t = t; },
    play(p) { state.playing = p; },
    weather(w) { state.weather = w; ui.syncControls(); ui.refreshDay(); },
    speed(v) { state.speed = v; ui.syncControls(); },
    theme: applyTheme,
  },
});

function applyTheme() {
  // 剖面场景的背景跟随界面主题；全景的天色由太阳决定
  const bg = new THREE.Color(getComputedStyle(document.documentElement).getPropertyValue("--canvas").trim() || "#f0f0f3");
  cell.scene.background.copy(bg);
  battery.scene.background.copy(bg);
}

let swapTimer = 0;
function setChapter(id, { instant = false } = {}) {
  if (!views[id]) return;
  const sceneChanged = !stage.view || stage.view.scene !== views[id].scene;
  state.chapter = id;
  ui.setChapter(id);
  stage.setInsets(ui.insets());
  clearTimeout(swapTimer);
  if (sceneChanged && !instant) {
    // 换场景时淡出再淡入，避免画面硬切
    host.classList.add("swap");
    swapTimer = setTimeout(() => { stage.setView(views[id]); host.classList.remove("swap"); }, 200);
  } else stage.setView(views[id], { instant });
  try { history.replaceState(null, "", `#${id}`); } catch {}
}

let resizeTimer = 0;
window.addEventListener("resize", () => {
  clearTimeout(resizeTimer);
  resizeTimer = setTimeout(() => { ui.refreshDay(); stage.setInsets(ui.insets()); stage.refit(); }, 150);
});

const clock = new THREE.Timer();
clock.connect(document);
let elapsed = 0;
function frame(forceDt) {
  clock.update();
  const dt = forceDt ?? Math.min(0.05, clock.getDelta());
  elapsed += dt;
  if (state.playing) state.t = (state.t + SPEED[state.speed] * dt) % 24;
  const s = sampleDay(getDay(), state.t);
  const sun = sunAt(state.t);
  const scene = stage.view?.scene;
  if (scene === world.scene) {
    stage.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    stage.renderer.toneMappingExposure = 0.99;
    world.update(s, sun, state.weather, elapsed, dt, views[state.chapter].show);
    // 白天只让太阳和受光的白墙微微溢光；入夜后阈值降下来，能量流和窗灯才会发光
    stage.bloom.threshold = THREE.MathUtils.lerp(0.75, 2.35, THREE.MathUtils.smoothstep(sun.height, -0.1, 0.15));
  } else {
    stage.renderer.toneMapping = THREE.NeutralToneMapping;
    stage.renderer.toneMappingExposure = 1;
    (scene === cell.scene ? cell : battery).update(s, elapsed, dt);
    stage.bloom.threshold = 1.05; // 剖面里只让灯泡溢光，否则浅色的硅层会整片发白
  }
  ui.update(s, elapsed);
  stage.update(elapsed, dt, forceDt !== undefined);
  stage.render();
}

applyTheme();
ui.syncControls();
const start = location.hash.slice(1);
setChapter(CHAPTERS.some((c) => c.id === start) ? start : "overview", { instant: false });
window.addEventListener("hashchange", () => {
  const id = location.hash.slice(1);
  if (id !== state.chapter && views[id]) setChapter(id);
});
stage.renderer.setAnimationLoop(() => frame());

// 开发时挂到 window，便于在预览窗口不在前台（rAF 被节流）时手动推帧检查
if (import.meta.env.DEV) window.__debug = { state, stage, frame, setChapter, world, cell, battery, getDay };
