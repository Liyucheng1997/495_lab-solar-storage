import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/addons/postprocessing/UnrealBloomPass.js";
import { OutputPass } from "three/addons/postprocessing/OutputPass.js";
import { CSS2DRenderer } from "three/addons/renderers/CSS2DRenderer.js";

// ---------------------------------------------------------------------------
// 舞台：渲染器、后期、镜头。三个场景（全景 / 电池片剖面 / 电芯剖面）共用一套。
//   · 环境反射让光伏玻璃有东西可映
//   · 辉光只让能量流的光点溢出（阈值压在 1 以上）
//   · 镜头沿球面插值飞行，并为右侧面板让出视口
// ---------------------------------------------------------------------------

const easeInOut = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

export function createStage(host) {
  const renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: "high-performance" });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.NeutralToneMapping;
  renderer.toneMappingExposure = 1;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  host.appendChild(renderer.domElement);

  const labels = new CSS2DRenderer();
  labels.setSize(window.innerWidth, window.innerHeight);
  labels.domElement.className = "labels";
  host.appendChild(labels.domElement);

  const pmrem = new THREE.PMREMGenerator(renderer);
  const envMap = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  pmrem.dispose();

  const camera = new THREE.PerspectiveCamera(32, window.innerWidth / window.innerHeight, 0.3, 800);
  camera.position.set(30, 30, 50);
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.dampingFactor = 0.08;
  controls.autoRotateSpeed = 0.35;

  // 走 EffectComposer 后 antialias 不再生效，多重采样要自己给
  const size = renderer.getDrawingBufferSize(new THREE.Vector2());
  const target = new THREE.WebGLRenderTarget(size.x, size.y, { type: THREE.HalfFloatType, samples: 4 });
  const composer = new EffectComposer(renderer, target);
  const renderPass = new RenderPass(new THREE.Scene(), camera);
  composer.addPass(renderPass);
  const bloom = new UnrealBloomPass(new THREE.Vector2(size.x, size.y), 0.42, 0.5, 1.02);
  composer.addPass(bloom);
  composer.addPass(new OutputPass());

  // ---- 场景切换 ----
  let view = null;
  function setView(v, { instant = false } = {}) {
    const sceneChanged = !view || view.scene !== v.scene;
    if (sceneChanged && view) for (const el of view.labelEls || []) el.style.display = "none";
    view = v;
    renderPass.scene = v.scene;
    const dist = fitDist(v);
    controls.minDistance = dist * 0.3;
    controls.maxDistance = dist * 1.9;
    controls.maxPolarAngle = v.maxPolar ?? Math.PI / 2 - 0.04;
    controls.minPolarAngle = v.minPolar ?? 0.15;
    controls.minAzimuthAngle = v.azimuth ? v.azimuth[0] : -Infinity;
    controls.maxAzimuthAngle = v.azimuth ? v.azimuth[1] : Infinity;
    rig.autoRotate = Boolean(v.autoRotate);
    const dir = new THREE.Vector3(...v.dir).normalize();
    const tgt = new THREE.Vector3(...v.target);
    if (sceneChanged || instant) {
      anim = null;
      controls.target.copy(tgt);
      camera.position.copy(tgt).addScaledVector(dir, dist * (instant ? 1 : 1.18));
      if (!instant) flyTo(tgt, dir, dist, 1.4);
    } else flyTo(tgt, dir, dist, 1.3);
  }

  // ---- 镜头飞行：对「相机相对目标的偏移」做球坐标插值 ----
  let anim = null, lastInteract = -Infinity, now = 0;
  const rig = { autoRotate: false };
  const _off = new THREE.Vector3(), _sph = new THREE.Spherical();
  controls.addEventListener("start", () => { anim = null; lastInteract = Infinity; });
  controls.addEventListener("end", () => { lastInteract = now; });

  function flyTo(targetVec, dir, dist, dur = 1.2) {
    const from = new THREE.Spherical().setFromVector3(_off.copy(camera.position).sub(controls.target));
    const to = new THREE.Spherical().setFromVector3(_off.copy(dir).normalize().multiplyScalar(dist));
    let dTheta = to.theta - from.theta;
    dTheta = ((((dTheta + Math.PI) % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2)) - Math.PI;
    anim = { t: 0, dur, from, to, dTheta, t0: controls.target.clone(), t1: targetVec.clone() };
  }

  // ---- 视口偏移：面板占掉的屏幕不算数，模型居于剩下那块的正中 ----
  const inset = { x: 0, y: 0, cx: 0, cy: 0, w: 0, h: 0 };
  const free = { w: 0, h: 0 };
  function setInsets({ left = 0, right = 0, top = 0, bottom = 0 }) {
    free.w = left + right; free.h = top + bottom;
    inset.x = (left - right) / 2;
    inset.y = (top - bottom) / 2;
  }

  // 让 v.fit = [宽, 高]（世界单位）在面板以外的可视区域里放得下：窗口越窄，镜头退得越远
  function fitDist(v) {
    if (!v.fit) return v.dist;
    const h = window.innerHeight, perPx = (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2))) / h;
    const fw = Math.max(240, window.innerWidth - free.w), fh = Math.max(240, h - free.h);
    return Math.max(v.dist, v.fit[0] / (fw * perPx), v.fit[1] / (fh * perPx));
  }

  // ---- 画质自适应：连续掉帧就逐级降低像素比 ----
  let lastT = 0, slow = 0;
  function adaptQuality() {
    const t = performance.now(), d = t - lastT;
    lastT = t;
    if (d > 200) return; // 标签页切到后台
    slow = d > 30 ? slow + 1 : Math.max(0, slow - 1);
    const pr = renderer.getPixelRatio();
    if (slow > 45 && pr > 1) {
      slow = 0;
      renderer.setPixelRatio(Math.max(1, pr - 0.5));
      resize();
    }
  }

  function update(elapsed, dt, forced = false) {
    now = elapsed;
    if (!forced) adaptQuality();
    if (anim) {
      anim.t = Math.min(1, anim.t + dt / anim.dur);
      const k = easeInOut(anim.t);
      controls.target.lerpVectors(anim.t0, anim.t1, k);
      _sph.radius = THREE.MathUtils.lerp(anim.from.radius, anim.to.radius, k);
      _sph.phi = THREE.MathUtils.lerp(anim.from.phi, anim.to.phi, k);
      _sph.theta = anim.from.theta + anim.dTheta * k;
      camera.position.copy(controls.target).add(_off.setFromSpherical(_sph));
      if (anim.t >= 1) { anim = null; lastInteract = elapsed; }
    }
    controls.autoRotate = rig.autoRotate && !anim && elapsed - lastInteract > 8 && !reduceMotion.matches;
    controls.update(dt);

    const w = window.innerWidth, h = window.innerHeight;
    const nx = inset.cx + (inset.x - inset.cx) * Math.min(1, dt * 7);
    const ny = inset.cy + (inset.y - inset.cy) * Math.min(1, dt * 7);
    if (Math.abs(nx - inset.cx) > 0.2 || Math.abs(ny - inset.cy) > 0.2 || inset.w !== w || inset.h !== h) {
      inset.cx = nx; inset.cy = ny; inset.w = w; inset.h = h;
      camera.setViewOffset(w, h, -nx, -ny, w, h);
    }
  }
  const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)");

  function resize() {
    const w = window.innerWidth, h = window.innerHeight;
    camera.aspect = w / h;
    inset.w = 0; // 迫使下一帧重设视口偏移
    camera.updateProjectionMatrix();
    renderer.setSize(w, h);
    labels.setSize(w, h);
    composer.setPixelRatio(renderer.getPixelRatio());
    composer.setSize(w, h);
  }
  window.addEventListener("resize", resize);

  function render() {
    composer.render();
    if (view) labels.render(view.scene, camera);
  }

  return { renderer, camera, controls, envMap, bloom, rig, refit: () => view && setView(view), setView, flyTo, setInsets, update, render, resize, get view() { return view; } };
}
