import * as THREE from "three";
import { loadModel } from "./model.js";
import modelUrl from "../../models/cell.glb?url";
import { mat, box, canvasTex, Flow, tag, setTag, radialTex } from "./util.js";

// ---------------------------------------------------------------------------
// 光电转换：一片晶硅电池的剖面
//   光子穿过玻璃进入硅片 → 打出一对电子和空穴 → PN 结的内建电场把它们分开
//   → 电子从正面栅线流出，经外电路做功，回到背电极与空穴会合
// 粒子都画在剖面的正前方（z 略大于正面），像一张会动的示意图。
// 同时演示三种损失：反射、红外光穿透、蓝紫光多余能量发热、电子空穴复合。
// ---------------------------------------------------------------------------

const W = 12, D = 4, FRONT = D / 2, ZP = FRONT + 0.14;
const Y = { back: 0.3, pTop: 3.1, depTop: 3.6, nTop: 4.1, arc: 4.18, finger: 4.46, glass0: 4.62, glass1: 5.22 };
const FINGERS = [-4, 0, 4];
export const PARTICLE = { ir: 0xd2493a, vis: 0xf2b632, uv: 0x6a5cf0, electron: 0x257de0, hole: 0xf47230 };

const SLANT = new THREE.Vector2(-0.24, -1).normalize();

function tailGeometry(waves, amp) {
  const pts = [], n = new THREE.Vector2(-SLANT.y, SLANT.x);
  for (let i = 0; i <= 28; i++) {
    const s = i * 0.05, fade = 1 - i / 28;
    const off = Math.sin((i / 28) * Math.PI * 2 * waves) * amp * (0.35 + 0.65 * fade);
    pts.push(new THREE.Vector3(-SLANT.x * s + n.x * off, -SLANT.y * s + n.y * off, 0));
  }
  return new THREE.BufferGeometry().setFromPoints(pts);
}

export async function createCell({ envMap }) {
  const scene = new THREE.Scene();
  scene.environment = envMap;
  const { model } = await loadModel(modelUrl);
  scene.add(model);
  scene.environmentIntensity = 0.43;
  scene.background = new THREE.Color(0xf5f5f7);
  const labelEls = [];
  const addTag = (t, x, y, z, cx = 0.5, cy = 0.5) => { t.position.set(x, y, z); t.center.set(cx, cy); scene.add(t); labelEls.push(t.element); return t; };

  scene.add(new THREE.HemisphereLight(0xffffff, 0xc9ccd4, 0.62));
  const key = new THREE.DirectionalLight(0xffffff, 1.25);
  key.position.set(8, 16, 14);
  key.castShadow = true;
  key.shadow.mapSize.set(2048, 2048);
  Object.assign(key.shadow.camera, { left: -14, right: 14, top: 14, bottom: -14, near: 1, far: 60 });
  key.shadow.camera.updateProjectionMatrix();
  key.shadow.normalBias = 0.03;
  scene.add(key);
  // 接触阴影：一团很淡的椭圆，让剖面有落脚处
  const floor = new THREE.Mesh(
    new THREE.PlaneGeometry(24, 11),
    new THREE.MeshBasicMaterial({ map: radialTex([[0, "rgba(0,0,0,0.2)"], [0.55, "rgba(0,0,0,0.07)"], [1, "rgba(0,0,0,0)"]]), transparent: true, depthWrite: false })
  );
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = -3.3;
  scene.add(floor);

  // ---- 各层 ----
  const depTex = canvasTex(1536, 64, (g, w, h) => {
    g.fillStyle = "#eeeef2"; g.fillRect(0, 0, w, h);
    g.font = "600 22px system-ui, sans-serif"; g.textAlign = "center"; g.textBaseline = "middle";
    for (let i = 0; i < 32; i++) {
      const x = (w * (i + 0.5)) / 32;
      g.fillStyle = "#3f66b8"; g.fillText("+", x, 15);   // N 侧留下带正电的施主离子
      g.fillStyle = "#b8573b"; g.fillText("−", x, 50);   // P 侧留下带负电的受主离子
    }
    g.strokeStyle = "#86868b"; g.fillStyle = "#86868b"; g.lineWidth = 2;
    for (let i = 0; i < 16; i++) {                       // 电场方向：由 N 指向 P（向下）
      const x = (w * (i + 0.5)) / 16 + w / 64;
      g.beginPath(); g.moveTo(x, 22); g.lineTo(x, 40); g.stroke();
      g.beginPath(); g.moveTo(x - 5, 35); g.lineTo(x, 43); g.lineTo(x + 5, 35); g.closePath(); g.fill();
    }
  });
  const depSide = mat(0xeeeef2, { roughness: 0.7 });
  const dep = new THREE.Mesh(new THREE.BoxGeometry(W, Y.depTop - Y.pTop, D), [depSide, depSide, depSide, depSide, mat(0xffffff, { map: depTex, roughness: 0.7 }), depSide]);
  dep.position.y = (Y.pTop + Y.depTop) / 2;
  dep.castShadow = true;
  scene.add(dep);
  const eva = box(W, Y.glass0 - Y.arc, D, new THREE.MeshStandardMaterial({ color: 0xdfeef2, transparent: true, opacity: 0.16, roughness: 0.4, depthWrite: false }), 0, (Y.arc + Y.glass0) / 2, 0, false);
  const glass = box(W, Y.glass1 - Y.glass0, D, new THREE.MeshPhysicalMaterial({ color: 0x8acff4, transparent: true, opacity: 0.3, roughness: 0.08, metalness: 0, clearcoat: 1, depthWrite: false }), 0, (Y.glass0 + Y.glass1) / 2, 0, false);
  scene.add(eva, glass);

  // ---- 外电路 ----
  const yW = -1.95, zW = FRONT - 0.1;
  const circuit = [
    new THREE.Vector3(FINGERS[0], Y.finger - 0.12, zW + 0.12), new THREE.Vector3(-7.3, Y.finger - 0.12, zW + 0.12), new THREE.Vector3(-7.3, yW, zW + 0.12),
    new THREE.Vector3(7.3, yW, zW + 0.12), new THREE.Vector3(7.3, 0.15, zW + 0.12), new THREE.Vector3(6.02, 0.15, zW + 0.12),
  ];
  const current = new Flow(circuit, { color: PARTICLE.electron, size: 0.13, spacing: 0.85, tube: 0.05, round: 0.5, glow: 1.35, speed: 0.75 });
  current.line.material = new THREE.MeshStandardMaterial({ color: 0x3a3f48, roughness: 0.5 });
  current.line.castShadow = true;
  scene.add(current.group);
  // 负载：一只灯泡，电流越大越亮
  const lampOff = new THREE.Color(0xd9dadf), lampOn = new THREE.Color(0xffd77a).multiplyScalar(2.3);
  const lampMat = new THREE.MeshBasicMaterial({ color: lampOff.clone() });
  const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.62, 28, 20), lampMat);
  lamp.position.set(0, yW + 0.55, zW + 0.12);
  scene.add(lamp);

  // ---- 粒子池 ----
  const sph = new THREE.SphereGeometry(1, 16, 12);
  const glow = (c, k = 1.35) => new THREE.MeshBasicMaterial({ color: new THREE.Color(c).multiplyScalar(k) });
  const KIND = {
    ir: { mat: glow(PARTICLE.ir), tail: tailGeometry(1.6, 0.16), line: new THREE.LineBasicMaterial({ color: PARTICLE.ir }) },
    vis: { mat: glow(PARTICLE.vis), tail: tailGeometry(3, 0.12), line: new THREE.LineBasicMaterial({ color: PARTICLE.vis }) },
    uv: { mat: glow(PARTICLE.uv), tail: tailGeometry(5.5, 0.09), line: new THREE.LineBasicMaterial({ color: PARTICLE.uv }) },
  };
  const photons = Array.from({ length: 30 }, () => {
    const g = new THREE.Group();
    const head = new THREE.Mesh(sph, KIND.vis.mat);
    head.scale.setScalar(0.12);
    const tail = new THREE.Line(KIND.vis.tail, KIND.vis.line);
    g.add(head, tail);
    g.visible = false;
    scene.add(g);
    return { g, head, tail, on: false };
  });
  const eMat = glow(PARTICLE.electron, 1.3), hMat = glow(PARTICLE.hole, 1.2);
  const ring = new THREE.TorusGeometry(0.13, 0.04, 10, 24);
  const pool = (n, make) => Array.from({ length: n }, () => { const m = make(); m.visible = false; scene.add(m); return { m, on: false }; });
  const electrons = pool(46, () => { const m = new THREE.Mesh(sph, eMat); m.scale.setScalar(0.13); return m; });
  const holes = pool(46, () => new THREE.Mesh(ring, hMat));
  const heatTex = radialTex([[0, "rgba(244,114,48,0.85)"], [0.5, "rgba(244,114,48,0.3)"], [1, "rgba(244,114,48,0)"]]);
  const grayTex = radialTex([[0, "rgba(110,110,115,0.7)"], [0.6, "rgba(110,110,115,0.2)"], [1, "rgba(110,110,115,0)"]]);
  const puffs = pool(14, () => new THREE.Sprite(new THREE.SpriteMaterial({ map: heatTex, transparent: true, depthWrite: false })));

  const free = (arr) => arr.find((p) => !p.on);
  function puff(x, y, tex, size) {
    const p = free(puffs);
    if (!p) return;
    p.on = true; p.t = 0; p.size = size; p.m.material.map = tex; p.m.position.set(x, y, ZP + 0.05); p.m.visible = true;
  }

  function spawnPhoton() {
    const p = free(photons);
    if (!p) return;
    const r = Math.random();
    p.kind = r < 0.24 ? "ir" : r < 0.74 ? "vis" : "uv";
    const k = KIND[p.kind];
    p.head.material = k.mat; p.tail.geometry = k.tail; p.tail.material = k.line;
    p.reflect = Math.random() < 0.07;
    p.depth = p.kind === "vis" ? 0.8 + Math.random() * 2.6 : 2.7 + Math.random() * 1.25; // 蓝紫光在浅层就被吸收
    p.up = false; p.fade = 1;
    p.g.scale.set(1, 1, 1);
    p.g.position.set(-3.4 + Math.random() * 10.4, 10.2, ZP);
    p.on = p.g.visible = true;
  }

  function spawnPair(x, y, kind) {
    const e = free(electrons), h = free(holes);
    if (!e || !h) return;
    const doomed = y < 2.3 && Math.random() < 0.22; // 离结太远的，容易在途中复合
    Object.assign(e, { on: true, x, y, state: y >= Y.depTop ? "lateral" : y >= Y.pTop ? "drift" : "diffuse", partner: doomed ? h : null, t: 0, seed: Math.random() * 10 });
    Object.assign(h, { on: true, x: x + 0.02, y, doomed, t: 0, seed: Math.random() * 10 });
    e.m.visible = h.m.visible = true;
    if (kind === "uv") puff(x, y, heatTex, 1.15);
  }

  let acc = 0;
  const tags = {
    glass: addTag(tag("玻璃盖板"), W / 2 + 0.35, (Y.glass0 + Y.glass1) / 2, FRONT, 0, 0.5),
    n: addTag(tag("N 型硅 · 多电子"), W / 2 + 0.35, 3.98, FRONT, 0, 0.5),
    pn: addTag(tag("PN 结 · 内建电场"), W / 2 + 0.35, 3.3, FRONT, 0, 0.5),
    p: addTag(tag("P 型硅 · 多空穴"), W / 2 + 0.35, 1.75, FRONT, 0, 0.5),
    back: addTag(tag("背电极（正极）"), W / 2 + 1.75, 0.15, FRONT, 0, 0.5),
    finger: addTag(tag("栅线电极（负极）"), -7.75, Y.finger - 0.12, FRONT, 1, 0.5),
    load: addTag(tag("负载", { color: "load" }), 0, yW - 0.75, FRONT, 0.5, 0),
    sun: addTag(tag("阳光", { color: "pv" }), -3.6, 8.3, FRONT, 0.5, 0.5),
  };

  // 小屏用短名称，并把相邻三层的标注错开，避免盖住薄薄的 PN 结。
  const compact = matchMedia("(max-width: 650px), (min-width: 861px) and (max-width: 1260px), (max-height: 720px)");
  const names = { glass: "玻璃", n: "N 型硅", pn: "PN 结", p: "P 型硅", back: "正极", finger: "负极" };
  const full = Object.fromEntries(Object.keys(names).map((id) => [id, tags[id].userData.name.textContent]));
  function layoutLabels() {
    const small = compact.matches;
    for (const id in names) tags[id].userData.name.textContent = small ? names[id] : full[id];
    tags.glass.position.y = small ? 5.85 : (Y.glass0 + Y.glass1) / 2;
    tags.n.position.y = small ? 4.41 : 3.98;
    tags.pn.position.y = small ? 3.03 : 3.3;
    tags.p.position.y = small ? 1.63 : 1.75;
    tags.finger.position.x = small ? -7.52 : -7.75;
    tags.back.position.x = small ? 7.52 : 7.75;
  }
  compact.addEventListener("change", layoutLabels);
  layoutLabels();

  function update(s, elapsed, dt) {
    const k = Math.min(1.1, s.G / 1000);
    acc += k * 7.5 * dt;
    while (acc > 1) { acc -= 1; spawnPhoton(); }

    for (const p of photons) {
      if (!p.on) continue;
      const pos = p.g.position, v = 6.2 * dt;
      pos.x += SLANT.x * v;
      pos.y += SLANT.y * v * (p.up ? -1 : 1);
      if (p.reflect && !p.up && pos.y <= Y.glass1) { p.up = true; p.g.scale.y = -1; }
      if (p.up && pos.y > 9) p.on = false;
      if (!p.up && p.kind !== "ir" && pos.y <= p.depth) { spawnPair(pos.x, pos.y, p.kind); p.on = false; }
      if (!p.up && p.kind === "ir" && pos.y < -0.3) { p.fade -= dt * 2.2; p.g.scale.setScalar(Math.max(0.01, p.fade)); if (p.fade <= 0) p.on = false; }
      if (Math.abs(pos.x) > W / 2 - 0.1 && pos.y < Y.glass1 && !p.up) p.on = false;
      p.g.visible = p.on;
    }

    for (const e of electrons) {
      if (!e.on) continue;
      e.t += dt;
      const wob = Math.sin(e.t * 9 + e.seed) * 0.5;
      if (e.partner) { // 复合：电子没等到电场，又落回了空穴
        const h = e.partner;
        if (e.t > 0.55) { e.x += (h.x - e.x) * Math.min(1, dt * 5); e.y += (h.y - e.y) * Math.min(1, dt * 5); }
        else { e.x += wob * dt * 1.4; e.y += 0.5 * dt; }
        if (e.t > 0.55 && Math.hypot(h.x - e.x, h.y - e.y) < 0.12) { puff(e.x, e.y, grayTex, 0.8); e.on = h.on = false; h.m.visible = false; }
      } else if (e.state === "diffuse") { // 在 P 区无规扩散，碰巧走到结区
        e.x += wob * dt * 1.5; e.y += 1.05 * dt;
        if (e.y >= Y.pTop) e.state = "drift";
      } else if (e.state === "drift") { // 被内建电场扫进 N 区
        e.y += 3.6 * dt;
        if (e.y >= 3.86) e.state = "lateral";
      } else if (e.state === "lateral") { // 沿 N 层横向流向最近的栅线
        e.y += (3.86 - e.y) * Math.min(1, dt * 6);
        const fx = FINGERS.reduce((a, b) => (Math.abs(b - e.x) < Math.abs(a - e.x) ? b : a));
        const dx = fx - e.x;
        e.x += Math.sign(dx) * Math.min(Math.abs(dx), 2.6 * dt);
        if (Math.abs(dx) < 0.02) e.state = "up";
      } else {
        e.y += 1.7 * dt;
        if (e.y >= Y.finger - 0.1) e.on = false;
      }
      e.x = Math.max(-W / 2 + 0.2, Math.min(W / 2 - 0.2, e.x));
      e.m.position.set(e.x, e.y, ZP);
      e.m.visible = e.on;
    }
    for (const h of holes) {
      if (!h.on) continue;
      h.t += dt;
      if (!h.doomed) {
        h.x += Math.sin(h.t * 7 + h.seed) * 0.5 * dt;
        h.y -= (h.y > Y.pTop ? 3.2 : 0.95) * dt; // 空穴被电场推向 P 区，再慢慢走到背电极
        if (h.y <= Y.back + 0.14) h.on = false;
      }
      h.m.position.set(h.x, h.y, ZP);
      h.m.visible = h.on;
    }
    for (const p of puffs) {
      if (!p.on) continue;
      p.t += dt / 0.7;
      p.m.scale.setScalar(p.size * (0.35 + 0.9 * p.t));
      p.m.material.opacity = 1 - p.t;
      if (p.t >= 1) { p.on = false; p.m.visible = false; }
    }

    current.set(k, 1);
    current.update(dt);
    lampMat.color.copy(lampOff).lerp(lampOn, Math.min(1, current.k * 1.05));
    setTag(tags.sun, `${Math.round(s.G)} W/m²`);
    setTag(tags.load, s.G > 5 ? "电流流过，灯亮" : "无光照，无电流");
  }

  return {
    scene, update,
    view: { scene, labelEls, target: [0, 2.5, 0], dir: [0.17, 0.28, 1], dist: 30, fit: [22.5, 15.5], minPolar: 0.9, maxPolar: 1.75, azimuth: [-0.75, 0.75] },
  };
}
