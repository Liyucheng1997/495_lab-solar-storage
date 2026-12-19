import * as THREE from "three";
import { HDRLoader } from "three/addons/loaders/HDRLoader.js";
import skyUrl from "../../models/surfaces/sky.hdr?url";
import { loadModel } from "./model.js";
import gardenUrl from "../../models/garden.glb?url";
import { C, smooth, Flow, tag, setTag, radialTex } from "./util.js";
import { SYS, WEATHER } from "../sim.js";

// ---------------------------------------------------------------------------
// 全景：一户人家的「光伏 + 储能 + 并网」系统
//   屋顶 / 地面光伏 →（直流）→ 逆变器 ⇄ 电池
//                               ↓（交流）
//                 家庭负载、电动车  ⇄ 电表 ⇄ 变压器 ⇄ 公共电网
// 坐标：+x 东，+z 南（朝向默认镜头），单位约为米。
// ---------------------------------------------------------------------------

const V = (x, y, z) => new THREE.Vector3(x, y, z);

// Blender exports linked foliage meshes. Batch the copies without losing the
// individual positions used to cut away trees between the camera and the site.
function plantBatches(garden) {
  const groups = new Map();
  garden.updateMatrixWorld(true);
  garden.traverse((obj) => {
    if (!obj.isMesh || !/^1[2-5]/.test(obj.parent.name)) return;
    if (!groups.has(obj.geometry)) groups.set(obj.geometry, []);
    groups.get(obj.geometry).push(obj);
  });
  const batches = [];
  for (const [geometry, copies] of groups) {
    const m = copies[0].material;
    if (m.transparent) {
      m.transparent = false;
      m.alphaTest = 0.265;
      m.depthWrite = true;
      m.alphaToCoverage = false;
      m.map.anisotropy = 2;
    }
    const instances = new THREE.InstancedMesh(geometry, m, copies.length);
    instances.castShadow = instances.receiveShadow = true;
    instances.frustumCulled = false;
    const plants = copies.map((o) => {
      const matrix = o.matrixWorld.clone();
      const p = o.parent.getWorldPosition(V());
      o.removeFromParent();
      return { p, matrix };
    });
    garden.add(instances);
    batches.push({ instances, plants });
  }
  const axis = V(), previous = V(Infinity, Infinity, Infinity);
  return (camera) => {
    if (previous.distanceToSquared(camera.position) < 0.0001) return;
    previous.copy(camera.position);
    const distance = axis.copy(camera.position).setY(0).length();
    axis.normalize();
    for (const { instances, plants } of batches) {
      let count = 0;
      for (const { p, matrix } of plants) {
        const along = p.dot(axis);
        if (along > 13 && along < distance + 8 && (along > 32 || camera.position.y * along < 14 * distance)) continue;
        instances.setMatrixAt(count++, matrix);
      }
      instances.count = count;
      instances.instanceMatrix.needsUpdate = true;
    }
  };
}

export async function createWorld() {
  const scene = new THREE.Scene();
  scene.fog = new THREE.Fog(0xd0dae0, 76, 146);
  const labelEls = [];
  const addTag = (t, x, y, z, cx = 0.5) => { t.position.set(x, y, z); t.center.set(cx, 0.5); scene.add(t); labelEls.push(t.element); return t; };

  // ---- 光 ----
  const hemi = new THREE.HemisphereLight(0xdfeeff, 0xc1b499, 0.8);
  const sun = new THREE.DirectionalLight(0xffe6c6, 3);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.bias = -0.00009;
  sun.shadow.normalBias = 0.025;
  sun.shadow.radius = 1.65;
  Object.assign(sun.shadow.camera, { left: -23, right: 23, top: 23, bottom: -23, near: 10, far: 220 });
  sun.shadow.camera.updateProjectionMatrix();
  const moonLight = new THREE.DirectionalLight(0xb0cbff, 0);
  scene.add(hemi, sun, sun.target, moonLight);

  // 建筑、光伏、电网与景观由 scripts/build_site.py 统一导出。
  // glTF 中的空物体记录受光面及接线端子，避免动画重复推算屋面坡度。
  const [{ model: garden, materials }, outdoors] = await Promise.all([
    loadModel(gardenUrl), new HDRLoader().loadAsync(skyUrl),
  ]);
  outdoors.mapping = THREE.EquirectangularReflectionMapping;
  scene.environment = scene.background = outdoors;
  const updatePlants = plantBatches(garden);
  scene.onBeforeRender = (_, __, camera) => {
    const d = camera.position.length();
    scene.fog.near = d + 9;
    scene.fog.far = d + 126;
    updatePlants(camera);
  };
  scene.add(garden);
  const HX = -7, HZ = -1;
  const panelMeshes = [];
  garden.traverse((obj) => {
    if (obj.name.startsWith("Module_")) panelMeshes.push(obj);
  });
  materials.get("Silicon").envMapIntensity = 1.15;
  materials.get("Asphalt").color.set(0xa6c0dc);
  materials.get("Aggregate").color.set(0xbcc9d7);
  materials.get("Cedar").color.set(0xc4b39e);
  materials.get("Field").color.set(0xa4cd9d);
  if (panelMeshes.length !== SYS.panels) throw new Error("光伏组件数量与仿真参数不符");
  const point = (name) => garden.getObjectByName(name).getWorldPosition(V());
  const line = [point("Transformer1"), ...[0, 1, 2].map((i) => point(`Pole${i}_1`))];
  const wirePath = [line[0]];
  for (let i = 1; i < line.length; i++) {
    for (let j = 1; j <= 16; j++) {
      const t = j / 16;
      const p = line[i - 1].clone().lerp(line[i], t);
      p.y -= 4 * t * (1 - t) * (i === 1 ? 0.18 : 0.32);
      wirePath.push(p);
    }
  }
  const winMat = materials.get("Windows");
  winMat.emissive.set(0xffd294);
  const bulb = materials.get("Lantern");
  const battLeds = Array.from({ length: 5 }, (_, i) => materials.get(`SOC${i}`).emissive);
  const invLed = materials.get("Inverter").emissive;
  const chargerLed = materials.get("Charger").emissive;
  for (const key of ["Inverter", "Charger", ...battLeds.map((_, i) => `SOC${i}`)]) {
    const m = materials.get(key);
    m.color.set(0x152430);
    m.emissiveIntensity = 1;
  }

  const porch = new THREE.PointLight(0xffbc70, 0, 9, 1.65);
  porch.position.set(-6.2, 2.85, 4.12);
  const lampLight = new THREE.PointLight(0xffd898, 0, 10, 1.6);
  lampLight.position.set(-0.6, 3.19, 4.35);
  const serviceLight = new THREE.PointLight(0xffdfa8, 0, 9, 1.65);
  serviceLight.position.set(4.1, 2.8, 0);
  scene.add(lampLight, porch, serviceLight);

  // ---- 太阳、月亮、星星 ----
  const sunBall = new THREE.Mesh(new THREE.SphereGeometry(3.2, 24, 16), new THREE.MeshBasicMaterial({ color: new THREE.Color(0xffd27a).multiplyScalar(2.4), fog: false }));
  const sunGlow = new THREE.Sprite(new THREE.SpriteMaterial({
    map: radialTex([[0, "rgba(255,226,150,0.9)"], [0.25, "rgba(255,214,130,0.35)"], [1, "rgba(255,214,130,0)"]]),
    transparent: true, depthWrite: false, fog: false,
  }));
  sunGlow.scale.setScalar(26);
  sunBall.add(sunGlow);
  const moon = new THREE.Mesh(new THREE.SphereGeometry(2.2, 24, 16), new THREE.MeshBasicMaterial({ color: 0xe6ebf5, fog: false }));
  scene.add(sunBall, moon);
  const starPos = new Float32Array(420 * 3);
  for (let i = 0; i < 420; i++) {
    const a = Math.random() * Math.PI * 2, e = -1.1 + Math.random() * 2.55; // 地块悬在空中，脚下也有星空
    starPos.set([Math.cos(a) * Math.cos(e) * 300, Math.sin(e) * 300, Math.sin(a) * Math.cos(e) * 300], i * 3);
  }
  const starGeo = new THREE.BufferGeometry();
  starGeo.setAttribute("position", new THREE.BufferAttribute(starPos, 3));
  const stars = new THREE.Points(starGeo, new THREE.PointsMaterial({ color: 0xffffff, size: 1.6, sizeAttenuation: false, transparent: true, opacity: 0, fog: false, depthWrite: false }));
  scene.add(stars);

  // ---- 阳光：落向光伏板的光线 ----
  scene.updateMatrixWorld(true);
  const hits = [];
  for (const p of panelMeshes) for (let k = 0; k < 3; k++) hits.push(p.localToWorld(V((Math.random() - 0.5) * 1, 0.03, (Math.random() - 0.5) * 1.5)));
  const RAYS = 32;
  const rays = new THREE.InstancedMesh(
    new THREE.BoxGeometry(0.024, 0.024, 0.7),
    new THREE.MeshBasicMaterial({ color: new THREE.Color(C.pv).multiplyScalar(1.5), transparent: true, opacity: 0, depthWrite: false }),
    RAYS
  );
  rays.frustumCulled = false;
  const rayState = Array.from({ length: RAYS }, (_, i) => ({ hit: hits[(i * 7) % hits.length], s: Math.random() * 9 }));

  // ---- 能量流 ----
  const HE = HX + 4.5; // 房屋东墙 x
  const flows = {
    roof: new Flow([V(HE + 0.56, 5.2, 0.9), V(HE + 0.56, 0.22, 0.9), V(1.2, 0.22, 0.9), V(1.2, 0.22, -1.55), V(1.2, 0.75, -1.65)], { color: C.pv }),
    ground: new Flow([V(3.56, 0.32, 9.9), V(1.6, 0.22, 9.9), V(1.6, 0.22, -1.55), V(1.6, 0.75, -1.65)], { color: C.pv }),
    ground2: new Flow([V(3.56, 0.32, 5.7), V(1.6, 0.22, 5.7)], { color: C.pv, round: 0 }),
    batt: new Flow([V(1.75, 0.95, -1.65), V(1.75, 0.3, -1.4), V(3.45, 0.3, -1.4), V(3.45, 0.7, -1.46)], { color: C.batt, spacing: 0.7, round: 0.2 }),
    batt2: new Flow([V(3.45, 0.3, -1.4), V(4.75, 0.3, -1.4), V(4.75, 0.7, -1.46)], { color: C.batt, spacing: 0.7, round: 0.2 }),
    home: new Flow([V(0.95, 0.9, -2.2), V(0.4, 0.22, -2.2), V(HE + 0.12, 0.22, -2.2), V(HE + 0.12, 1.5, -2)], { color: C.load }),
    ev: new Flow([V(-6.3, 0.52, HZ + 3.6), V(-6.3, 0.52, 5.45), V(-6.3, 0.9, 5.5)], { color: C.load, spacing: 0.7, round: 0.2 }),
    grid: new Flow([V(1.4, 0.95, -2.3), V(1.4, 0.22, -3.1), V(6.7, 0.22, -3.1), V(6.7, 0.22, -2.4), V(6.7, 1.3, -2.2)], { color: C.grid }),
    grid2: new Flow([V(6.95, 1.3, -2), V(7.6, 0.22, -2), V(7.6, 0.22, -3.9), V(12.5, 0.22, -3.9), V(12.5, 0.6, -4.48)], { color: C.grid }),
    line: new Flow(
      wirePath,
      { color: C.grid, round: 0, size: 0.16, spacing: 1.5, tube: 0.03 }
    ),
  };
  const overlays = new THREE.Group();
  scene.add(overlays);
  overlays.add(rays);
  for (const f of Object.values(flows)) {
    f.size *= 0.79;
    overlays.add(f.group);
  }

  // ---- 标签 ----
  const tags = {
    roof: addTag(tag("屋顶光伏", { color: "pv", chapter: "cell" }), HX, 8.35, HZ + 0.5),
    ground: addTag(tag("地面光伏", { color: "pv", chapter: "cell" }), 7.2, 2.78, 4.26),
    inv: addTag(tag("逆变器", { chapter: "grid" }), 1.6, 2.77, -2, 1),
    batt: addTag(tag("储能电池", { color: "batt", chapter: "battery" }), 4.1, 3.5, -2),
    meter: addTag(tag("双向电表", { color: "grid", chapter: "grid" }), 7.2, 2.2, -2, 0),
    home: addTag(tag("家庭用电", { color: "load", chapter: "use" }), HX - 4.8, 3.2, HZ + 4),
    ev: addTag(tag("电动车", { color: "load", chapter: "use" }), -8.6, 0.27, 10.48),
    tf: addTag(tag("变压器", { chapter: "grid" }), 12.5, 3.3, -5.5),
    grid: addTag(tag("公共电网", { color: "grid", chapter: "grid" }), 15, 8.82, -9.1),
  };

  // ---- 每帧更新 ----
  const SKY = [
    [-1, new THREE.Color(0x0d1424)], [-0.12, new THREE.Color(0x121a30)], [0.0, new THREE.Color(0x6f7697)],
    [0.1, new THREE.Color(0xc4cfe2)], [0.35, new THREE.Color(0xe1ecf5)], [1, new THREE.Color(0xe1ecf5)],
  ];
  const GRAY = new THREE.Color(0xc5cad2), WARM = new THREE.Color(0xffb37a), NOON = new THREE.Color(0xffe6c6);
  const OFF = new THREE.Color(0x2b2f36);
  const sky = new THREE.Color(), tmp = new THREE.Color();
  const _q = new THREE.Quaternion(), _m = new THREE.Matrix4(), _p = new THREE.Vector3(), _s = new THREE.Vector3(), _d = new THREE.Vector3();
  const Z = V(0, 0, 1);
  const kw = (x) => `${x.toFixed(1)} kW`;

  function update(s, sunInfo, weatherKey, elapsed, dt, show) {
    const w = WEATHER[weatherKey];
    const h = sunInfo.height;
    const dayK = smooth(-0.05, 0.25, h), night = 1 - smooth(-0.12, 0.08, h);

    // 天色
    for (let i = 1; i < SKY.length; i++) {
      if (h <= SKY[i][0]) { sky.copy(SKY[i - 1][1]).lerp(SKY[i][1], (h - SKY[i - 1][0]) / (SKY[i][0] - SKY[i - 1][0])); break; }
    }
    sky.lerp(tmp.copy(GRAY).multiplyScalar(0.25 + 0.75 * dayK), w.cloud * 0.75 * (0.3 + 0.7 * dayK));
    scene.fog.color.copy(sky).multiplyScalar(0.47);
    scene.backgroundIntensity = 0.012 + dayK * (1.7 - w.cloud * 0.74);
    scene.backgroundBlurriness = w.cloud * 0.16;

    // 日月与光照
    _d.set(...sunInfo.dir).normalize();
    sunBall.position.copy(_d).multiplyScalar(170);
    moon.position.copy(_d).multiplyScalar(-170);
    sunBall.visible = h > -0.12; moon.visible = h < 0.1;
    sunGlow.material.opacity = (0.35 + 0.65 * dayK) * (1 - 0.6 * w.cloud);
    sun.position.copy(_d).multiplyScalar(100);
    sun.intensity = 3.35 * smooth(0, 0.22, h) * (0.3 + 0.7 * w.k);
    sun.color.copy(WARM).lerp(NOON, smooth(0.02, 0.45, h));
    sun.castShadow = h > 0.02;
    moonLight.position.copy(_d).multiplyScalar(-100);
    moonLight.intensity = 0.8 * night;
    hemi.intensity = 0.34 + 0.245 * dayK * (0.75 + 0.25 * w.cloud);
    hemi.color.copy(sky).lerp(NOON, 0.4);
    scene.environmentIntensity = 0.05 + 0.222 * dayK;
    stars.material.opacity = night * (1 - 0.8 * w.cloud);

    // 夜里亮灯；用电越多窗越亮
    const lightsOn = smooth(0.02, 0.4, s.light) * (0.7 + 0.3 * night);
    winMat.emissiveIntensity = 0.68 * lightsOn;
    porch.intensity = 12 * lightsOn;
    lampLight.intensity = 13 * night;
    bulb.emissiveIntensity = 0.14 + 2.4 * night;
    serviceLight.intensity = 5 * night;

    // 阳光
    const rayK = s.G / 1000;
    rays.material.opacity += (Math.min(0.39, rayK * 0.56) - rays.material.opacity) * Math.min(1, dt * 3);
    rays.visible = rays.material.opacity > 0.02 && show?.includes("roof");
    if (rays.visible) {
      _q.setFromUnitVectors(Z, _d);
      for (let i = 0; i < RAYS; i++) {
        const r = rayState[i];
        r.s -= 9 * dt;
        if (r.s < 0) { r.s = 6 + Math.random() * 4; r.hit = hits[(Math.random() * hits.length) | 0]; }
        _p.copy(r.hit).addScaledVector(_d, r.s + 0.5);
        _m.compose(_p, _q, _s.set(1, 1, Math.min(1, r.s / 2 + 0.15)));
        rays.setMatrixAt(i, _m);
      }
      rays.instanceMatrix.needsUpdate = true;
    }

    // 能量流
    const half = s.pvDc / 2;
    flows.roof.set(half, 6); flows.ground.set(half, 6); flows.ground2.set(half / 2, 3);
    flows.batt.set(s.batt, SYS.battKw); flows.batt2.set(s.batt / 2, SYS.battKw / 2);
    flows.home.set(s.load, 6); flows.ev.set(s.ev, 3.3);
    flows.grid.set(s.grid, 8); flows.grid2.set(s.grid, 8); flows.line.set(s.grid, 8);
    for (const f of Object.values(flows)) f.update(dt);

    // 指示灯
    const lit = Math.round(s.soc * 5 - 0.001), pulse = 0.75 + 0.25 * Math.sin(elapsed * 4);
    battLeds.forEach((led, i) => {
      const n = i % 5, on = n < lit;
      const blink = s.mode !== "idle" && n === Math.min(4, lit - (s.mode === "discharge" ? 1 : 0));
      led.copy(OFF);
      if (on || blink) led.lerp(tmp.set(C.batt).multiplyScalar(1.5), blink ? pulse : 1);
    });
    invLed.copy(OFF).lerp(tmp.set(C.load).multiplyScalar(1.5), s.pv + s.fromBatt > 0.05 ? 1 : 0.25);
    chargerLed.copy(OFF).lerp(tmp.set(C.load).multiplyScalar(1.6), s.ev > 0.1 ? pulse : 0);

    // 标签：每个章节只显示与它有关的几个，免得挤成一团
    for (const k in tags) tags[k].visible = !show || show.includes(k);
    const gridTxt = s.grid > 0.05 ? `上网 ${kw(s.grid)}` : s.grid < -0.05 ? `购电 ${kw(-s.grid)}` : "无交换";
    setTag(tags.grid, gridTxt);
    setTag(tags.roof, kw(half)); setTag(tags.ground, kw(half));
    setTag(tags.batt, `${Math.round(s.soc * 100)}%${s.mode === "charge" ? ` · 充 ${kw(s.batt)}` : s.mode === "discharge" ? ` · 放 ${kw(-s.batt)}` : ""}`);
    setTag(tags.meter, gridTxt);
    setTag(tags.home, kw(s.load));
    setTag(tags.ev, s.ev > 0.1 ? `充电 ${kw(s.ev)}` : "未充电");
  }

  const base = { scene, labelEls };
  return {
    scene, update, overlays,
    views: {
      overview: { ...base, target: [1.48, 1.76, 1.48], dir: [0.27, 0.46, 0.99], dist: 40, fit: [38, 22], autoRotate: true, show: ["roof", "ground", "batt", "home", "ev", "grid"] },
      use: { ...base, target: [-6.3, 2.68, 3.45], dir: [0.11, 0.26, 1], dist: 22, fit: [19, 12.6], show: ["roof", "home", "ev", "inv"] },
      grid: { ...base, target: [8.85, 3.02, -4.85], dir: [-0.14, 0.31, 1], dist: 29, fit: [23, 15], show: ["inv", "batt", "meter", "tf", "grid"] },
    },
  };
}
