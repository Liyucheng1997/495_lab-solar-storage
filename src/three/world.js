import * as THREE from "three";
import { C, mat, box, cyl, canvasTex, smooth, Flow, tag, setTag, radialTex } from "./util.js";
import { SYS, WEATHER } from "../sim.js";

// ---------------------------------------------------------------------------
// 全景：一户人家的「光伏 + 储能 + 并网」系统
//   屋顶 / 地面光伏 →（直流）→ 逆变器 ⇄ 电池
//                               ↓（交流）
//                 家庭负载、电动车  ⇄ 电表 ⇄ 变压器 ⇄ 公共电网
// 坐标：+x 东，+z 南（朝向默认镜头），单位约为米。
// ---------------------------------------------------------------------------

const V = (x, y, z) => new THREE.Vector3(x, y, z);

function panelMaterials() {
  const tex = canvasTex(256, 384, (g, w, h) => {
    g.fillStyle = "#0f1a36"; g.fillRect(0, 0, w, h);
    g.strokeStyle = "#263b6e"; g.lineWidth = 2;
    for (let i = 1; i < 6; i++) { g.beginPath(); g.moveTo((w * i) / 6, 0); g.lineTo((w * i) / 6, h); g.stroke(); }
    for (let j = 1; j < 10; j++) { g.beginPath(); g.moveTo(0, (h * j) / 10); g.lineTo(w, (h * j) / 10); g.stroke(); }
    g.strokeStyle = "rgba(190,205,235,0.22)"; g.lineWidth = 1; // 细栅线
    for (let i = 0; i < 18; i++) { const x = (w * (i + 0.5)) / 18; g.beginPath(); g.moveTo(x, 0); g.lineTo(x, h); g.stroke(); }
    g.strokeStyle = "#d0d4db"; g.lineWidth = 10; g.strokeRect(0, 0, w, h); // 铝边框
    g.strokeStyle = "#d0d4db"; g.lineWidth = 3; g.beginPath(); g.moveTo(0, h / 2); g.lineTo(w, h / 2); g.stroke();
  });
  const glass = new THREE.MeshPhysicalMaterial({ map: tex, roughness: 0.2, metalness: 0.15, clearcoat: 1, clearcoatRoughness: 0.06, envMapIntensity: 1.1 });
  const frame = mat(0xc9cdd4, { roughness: 0.5, metalness: 0.6 });
  return [frame, frame, glass, frame, frame, frame];
}

export function createWorld({ envMap }) {
  const scene = new THREE.Scene();
  scene.environment = envMap;
  scene.background = new THREE.Color(0xd7e7f5);
  scene.fog = new THREE.Fog(0xd7e7f5, 110, 260);
  const labelEls = [];
  const addTag = (t, x, y, z, cx = 0.5) => { t.position.set(x, y, z); t.center.set(cx, 0.5); scene.add(t); labelEls.push(t.element); return t; };

  // ---- 光 ----
  const hemi = new THREE.HemisphereLight(0xdfeeff, 0x8d8a80, 0.8);
  const sun = new THREE.DirectionalLight(0xfff4e2, 3);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.06;
  Object.assign(sun.shadow.camera, { left: -36, right: 36, top: 36, bottom: -36, near: 10, far: 220 });
  const moonLight = new THREE.DirectionalLight(0x8fa6d8, 0);
  scene.add(hemi, sun, sun.target, moonLight);

  // ---- 地面：一块浮在空中的圆形地块 ----
  const grass = mat(0xc6d4b4);
  const ground = cyl(27, 27, 0.3, grass, 0, -0.15, 0, 96);
  ground.castShadow = false;
  const soil = cyl(27, 25.8, 1.6, mat(0xb3a898), 0, -1.1, 0, 96);
  soil.castShadow = false;
  scene.add(ground, soil);
  const paving = mat(0xd6d7dc);
  scene.add(box(3.8, 0.06, 20.6, paving, -8.5, 0.03, 12.6, false));  // 车道
  scene.add(box(7.6, 0.14, 2.8, paving, 3.9, 0.07, -2, false));      // 设备基座
  scene.add(box(3, 0.14, 2.6, paving, 12.5, 0.07, -5.5, false));     // 变压器基座

  // ---- 房屋 ----
  const HX = -7, HZ = -1;
  const house = new THREE.Group();
  house.position.set(HX, 0, HZ);
  scene.add(house);
  const wall = mat(0xf3f2ee);
  house.add(box(9, 4, 7, wall, 0, 2, 0));
  // 山墙三角
  const gable = new THREE.Shape();
  gable.moveTo(-3.9, 0); gable.lineTo(3.9, 0); gable.lineTo(0, 2.6); gable.closePath();
  const gableMesh = new THREE.Mesh(new THREE.ExtrudeGeometry(gable, { depth: 9, bevelEnabled: false }), wall);
  gableMesh.rotation.y = Math.PI / 2;      // 把挤出方向转到 x 轴
  gableMesh.position.set(-4.5, 4, 0);
  gableMesh.castShadow = gableMesh.receiveShadow = true;
  house.add(gableMesh);
  // 屋面（双坡，屋脊沿东西向；南坡朝 +z，铺光伏）
  const ROOF = Math.atan2(2.6, 3.9), SLAB = Math.hypot(2.6, 3.9);
  const roofMat = mat(0x5d6470, { roughness: 0.7 });
  const roofS = new THREE.Group(), roofN = new THREE.Group();
  roofS.position.set(0, 4 + 1.3 + 0.06, 1.95); roofS.rotation.x = ROOF;
  roofN.position.set(0, 4 + 1.3 + 0.06, -1.95); roofN.rotation.x = -ROOF;
  roofS.add(box(9.9, 0.16, SLAB, roofMat)); roofN.add(box(9.9, 0.16, SLAB, roofMat));
  house.add(roofS, roofN);
  // 门窗：夜里亮灯
  const winMat = new THREE.MeshStandardMaterial({ color: 0x9fb6cc, roughness: 0.25, metalness: 0.2, emissive: 0xffc777, emissiveIntensity: 0 });
  const trim = mat(0xdcdad3);
  for (const x of [-2.9, 2.9]) {
    house.add(box(1.9, 1.5, 0.08, trim, x, 2.25, 3.5));
    house.add(box(1.7, 1.3, 0.1, winMat, x, 2.25, 3.52, false));
  }
  house.add(box(1.2, 2.3, 0.1, mat(0x8a7f73), 0, 1.15, 3.52, false));
  house.add(box(0.08, 1.5, 1.9, trim, 4.5, 2.25, 0.9));
  house.add(box(0.1, 1.3, 1.7, winMat, 4.52, 2.25, 0.9, false));
  house.add(box(0.14, 0.6, 0.45, mat(0xd9dadf), 4.56, 1.5, -1));   // 配电箱（东墙）
  const porch = new THREE.PointLight(0xffc98a, 0, 16, 1.6);
  porch.position.set(0, 3, 5.2);
  house.add(porch);

  // ---- 光伏板 ----
  const pMats = panelMaterials();
  const pGeo = new THREE.BoxGeometry(1.13, 0.04, 1.72);
  const panelMeshes = [];
  const addPanel = (parent, x, y, z) => {
    const m = new THREE.Mesh(pGeo, pMats);
    m.position.set(x, y, z);
    m.castShadow = true;
    parent.add(m);
    panelMeshes.push(m);
  };
  for (let r = 0; r < 2; r++) for (let c = 0; c < 7; c++) addPanel(roofS, (c - 3) * 1.16, 0.13, (r - 0.5) * 1.78 + 0.1);
  // 地面阵列：两排，各 7 块，朝南倾斜 30°
  const steel = mat(0xa9aeb6, { roughness: 0.5, metalness: 0.5 });
  const TILT = Math.PI / 6;
  for (const z of [5.4, 9.6]) {
    const table = new THREE.Group();
    table.position.set(7, 0, z);
    const tilt = new THREE.Group();
    tilt.position.y = 1.3; tilt.rotation.x = TILT;
    for (let c = 0; c < 7; c++) addPanel(tilt, (c - 3) * 1.16, 0.03, 0);
    tilt.add(box(8.2, 0.07, 0.07, steel, 0, -0.04, 0.5), box(8.2, 0.07, 0.07, steel, 0, -0.04, -0.5));
    table.add(tilt);
    for (const x of [-3.3, 0, 3.3]) {
      table.add(box(0.09, 0.95, 0.09, steel, x, 0.475, 0.6), box(0.09, 1.6, 0.09, steel, x, 0.8, -0.6));
    }
    scene.add(table);
  }

  // ---- 设备：逆变器、电池柜、电表 ----
  const white = mat(0xf5f5f7, { roughness: 0.45 });
  const dark = mat(0x23262d, { roughness: 0.35 });
  const inv = new THREE.Group();
  inv.position.set(1.4, 0.14, -2);
  inv.add(box(0.08, 0.5, 0.08, steel, -0.3, 0.25, 0), box(0.08, 0.5, 0.08, steel, 0.3, 0.25, 0));
  inv.add(box(0.95, 1.3, 0.45, white, 0, 1.15, 0));
  inv.add(box(0.5, 0.3, 0.03, dark, 0, 1.45, 0.235, false));
  const invLed = new THREE.MeshBasicMaterial({ color: 0x2b2f36 });
  inv.add(box(0.5, 0.045, 0.03, invLed, 0, 1.12, 0.235, false));
  scene.add(inv);

  const battLeds = [];
  for (const x of [3.45, 4.75]) {
    const b = new THREE.Group();
    b.position.set(x, 0.14, -2);
    b.add(box(1.1, 1.9, 0.75, white, 0, 0.95, 0));
    b.add(box(1.1, 0.06, 0.75, mat(0xd9dadf), 0, 0.03, 0));
    for (let i = 0; i < 5; i++) {
      const led = new THREE.MeshBasicMaterial({ color: 0x2b2f36 });
      b.add(box(0.12, 0.2, 0.03, led, -0.34, 0.5 + i * 0.26, 0.385, false));
      battLeds.push(led);
    }
    scene.add(b);
  }
  const meter = new THREE.Group();
  meter.position.set(6.7, 0.14, -2);
  meter.add(box(0.1, 1.2, 0.1, steel, 0, 0.6, 0), box(0.5, 0.62, 0.26, mat(0xe3e4e8), 0, 1.45, 0));
  meter.add(box(0.3, 0.2, 0.02, dark, 0, 1.55, 0.14, false));
  scene.add(meter);

  // ---- 变压器 ----
  const tf = new THREE.Group();
  tf.position.set(12.5, 0.14, -5.5);
  const tfMat = mat(0x8a9a92, { roughness: 0.6 });
  tf.add(box(2, 1.7, 1.4, tfMat, 0, 0.85, 0));
  for (let i = 0; i < 6; i++) tf.add(box(0.05, 1.2, 1.7, tfMat, -0.75 + i * 0.3, 0.8, 0));
  for (const x of [-0.6, 0, 0.6]) tf.add(cyl(0.07, 0.11, 0.55, mat(0xeceae4), x, 1.95, 0, 12));
  scene.add(tf);

  // ---- 电杆与线路 ----
  const wood = mat(0x8b7a69);
  const POLES = [V(15.5, 0, -8.5), V(18.45, 0, -11.45), V(21.4, 0, -14.4)];
  const POLE_H = [8.2, 8.2, 9.4];
  const armDir = V(1, 0, 1).normalize(); // 横担垂直于线路走向
  const tops = POLES.map((p, i) => [-0.9, 0, 0.9].map((o) => p.clone().addScaledVector(armDir, o).setY(POLE_H[i] + 0.22)));
  POLES.forEach((p, i) => {
    const g = new THREE.Group();
    g.position.copy(p);
    g.add(cyl(0.1, 0.15, POLE_H[i], wood, 0, POLE_H[i] / 2, 0, 12));
    const arm = box(2.2, 0.12, 0.12, wood, 0, POLE_H[i] - 0.1, 0);
    arm.rotation.y = -Math.PI / 4;
    g.add(arm);
    scene.add(g);
    for (const t of tops[i]) scene.add(cyl(0.05, 0.07, 0.24, mat(0xeceae4), t.x, t.y - 0.14, t.z, 10));
  });
  const wireMat = new THREE.MeshBasicMaterial({ color: 0x3a3f48 });
  const wire = (a, b, sag) => {
    const mid = a.clone().lerp(b, 0.5); mid.y -= sag;
    const m = new THREE.Mesh(new THREE.TubeGeometry(new THREE.QuadraticBezierCurve3(a, mid, b), 16, 0.022, 5), wireMat);
    scene.add(m);
  };
  const tfTop = [-0.6, 0, 0.6].map((x) => V(12.5 + x, 2.36, -5.5));
  for (let k = 0; k < 3; k++) {
    wire(tfTop[k], tops[0][k], 0.3);
    wire(tops[0][k], tops[1][k], 0.7);
    wire(tops[1][k], tops[2][k], 0.7);
  }

  // ---- 电动车与充电桩 ----
  const car = new THREE.Group();
  car.position.set(-8.6, 0, 7.4);
  const carBody = mat(0xe8ecf1, { roughness: 0.35, metalness: 0.3 });
  car.add(box(1.8, 0.55, 4.3, carBody, 0, 0.62, 0));
  car.add(box(1.6, 0.52, 2.3, mat(0x27303b, { roughness: 0.2, metalness: 0.4 }), 0, 1.14, -0.15));
  const tyre = mat(0x1f2226);
  for (const [x, z] of [[-0.9, 1.4], [0.9, 1.4], [-0.9, -1.4], [0.9, -1.4]]) {
    const w = cyl(0.34, 0.34, 0.24, tyre, x, 0.34, z, 18);
    w.rotation.z = Math.PI / 2;
    car.add(w);
  }
  scene.add(car);
  const charger = new THREE.Group();
  charger.position.set(-6.3, 0, 5.6);
  charger.add(box(0.28, 1.35, 0.22, white, 0, 0.675, 0));
  const chargerLed = new THREE.MeshBasicMaterial({ color: 0x2b2f36 });
  charger.add(box(0.2, 0.06, 0.02, chargerLed, 0, 1.1, 0.12, false));
  scene.add(charger);
  scene.add(new THREE.Mesh(
    new THREE.TubeGeometry(new THREE.QuadraticBezierCurve3(V(-6.4, 0.95, 5.7), V(-7, 0.25, 6.3), V(-7.68, 0.72, 6.6)), 14, 0.03, 6),
    mat(0x2b2f36)
  ));

  // ---- 路灯、树、云 ----
  const lamp = new THREE.Group();
  lamp.position.set(-0.6, 0, 3.6);
  lamp.add(cyl(0.05, 0.07, 3.4, steel, 0, 1.7, 0, 10));
  const bulb = new THREE.MeshBasicMaterial({ color: 0x8f949c });
  lamp.add(new THREE.Mesh(new THREE.SphereGeometry(0.2, 16, 12), bulb));
  lamp.children[1].position.y = 3.5;
  const lampLight = new THREE.PointLight(0xffd9a0, 0, 22, 1.5);
  lampLight.position.y = 3.5;
  lamp.add(lampLight);
  scene.add(lamp);

  const leaf = mat(0x9db88a), trunk = mat(0x8b7a69);
  for (const [x, z, s] of [[-18, -9, 1.2], [-13.5, -15, 1], [-21, 3, 0.9], [19, 9, 1.1], [14.5, 15.5, 0.9], [-2, -17, 1.15], [3.5, -21, 0.9], [-17, 14, 1], [22, 0, 0.85], [-23, -6, 0.8], [8, -14, 1]]) {
    const t = new THREE.Group();
    t.position.set(x, 0, z); t.scale.setScalar(s);
    t.add(cyl(0.16, 0.22, 1.4, trunk, 0, 0.7, 0, 8));
    const c1 = new THREE.Mesh(new THREE.ConeGeometry(1.5, 2.6, 9), leaf); c1.position.y = 2.4;
    const c2 = new THREE.Mesh(new THREE.ConeGeometry(1.1, 2.2, 9), leaf); c2.position.y = 3.7;
    c1.castShadow = c2.castShadow = true;
    t.add(c1, c2);
    scene.add(t);
  }

  const clouds = [];
  const puff = new THREE.SphereGeometry(1, 14, 10);
  for (let i = 0; i < 7; i++) {
    const g = new THREE.Group();
    const m = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1, transparent: true, opacity: 0, depthWrite: false });
    for (let k = 0; k < 5; k++) {
      const s = new THREE.Mesh(puff, m);
      s.position.set((k - 2) * 1.7 + Math.sin(i * 7 + k) * 0.5, Math.cos(i * 3 + k * 2) * 0.35, Math.sin(i + k * 1.7) * 1.1);
      s.scale.set(1.7 + (k % 3) * 0.5, 1.1 + (k % 2) * 0.3, 1.5);
      g.add(s);
    }
    g.position.set(-30 + i * 10.5, 17 + (i % 3) * 2.2, -12 + ((i * 5) % 7) * 4);
    g.userData = { m, speed: 0.35 + (i % 4) * 0.12 };
    clouds.push(g);
    scene.add(g);
  }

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
  const RAYS = 54;
  const rays = new THREE.InstancedMesh(
    new THREE.BoxGeometry(0.024, 0.024, 0.7),
    new THREE.MeshBasicMaterial({ color: new THREE.Color(C.pv).multiplyScalar(1.5), transparent: true, opacity: 0, depthWrite: false }),
    RAYS
  );
  rays.frustumCulled = false;
  const rayState = Array.from({ length: RAYS }, (_, i) => ({ hit: hits[(i * 7) % hits.length], s: Math.random() * 9 }));
  scene.add(rays);

  // ---- 能量流 ----
  const HE = HX + 4.5; // 房屋东墙 x
  const flows = {
    roof: new Flow([V(HE + 0.25, 5.2, 0.9), V(HE + 0.25, 0.1, 0.9), V(1.2, 0.1, 0.9), V(1.2, 0.1, -1.55), V(1.2, 0.75, -1.72)], { color: C.pv }),
    ground: new Flow([V(2.6, 0.1, 9.9), V(1.6, 0.1, 9.9), V(1.6, 0.1, -1.55), V(1.6, 0.75, -1.72)], { color: C.pv }),
    ground2: new Flow([V(2.6, 0.1, 5.7), V(1.6, 0.1, 5.7)], { color: C.pv, round: 0 }),
    batt: new Flow([V(1.75, 0.95, -1.74), V(1.75, 0.3, -1.4), V(3.45, 0.3, -1.4), V(3.45, 0.7, -1.6)], { color: C.batt, spacing: 0.7, round: 0.2 }),
    batt2: new Flow([V(3.45, 0.3, -1.4), V(4.75, 0.3, -1.4), V(4.75, 0.7, -1.6)], { color: C.batt, spacing: 0.7, round: 0.2 }),
    home: new Flow([V(0.95, 0.9, -2.2), V(0.4, 0.1, -2.2), V(HE + 0.12, 0.1, -2.2), V(HE + 0.12, 1.5, -2)], { color: C.load }),
    ev: new Flow([V(-6.3, 0.1, HZ + 3.6), V(-6.3, 0.1, 5.45), V(-6.3, 0.9, 5.5)], { color: C.load, spacing: 0.7, round: 0.2 }),
    grid: new Flow([V(1.4, 0.95, -2.3), V(1.4, 0.1, -3.1), V(6.7, 0.1, -3.1), V(6.7, 0.1, -2.4), V(6.7, 1.3, -2.2)], { color: C.grid }),
    grid2: new Flow([V(6.95, 1.3, -2), V(7.6, 0.1, -2), V(7.6, 0.1, -3.9), V(12.5, 0.1, -3.9), V(12.5, 0.6, -4.7)], { color: C.grid }),
    line: new Flow(
      [tfTop[1], tops[0][1], tops[0][1].clone().lerp(tops[1][1], 0.5).add(V(0, -0.35, 0)), tops[1][1], tops[1][1].clone().lerp(tops[2][1], 0.5).add(V(0, -0.35, 0)), tops[2][1]],
      { color: C.grid, round: 0, size: 0.16, spacing: 1.5, tube: 0.03 }
    ),
  };
  for (const f of Object.values(flows)) scene.add(f.group);

  // ---- 标签 ----
  const tags = {
    roof: addTag(tag("屋顶光伏", { color: "pv", chapter: "cell" }), HX, 8.4, HZ + 1),
    ground: addTag(tag("地面光伏", { color: "pv", chapter: "cell" }), 8.5, 3.6, 7.5),
    inv: addTag(tag("逆变器", { chapter: "grid" }), 0.7, 2.5, -2, 1),
    batt: addTag(tag("储能电池", { color: "batt", chapter: "battery" }), 4.1, 3.5, -2),
    meter: addTag(tag("双向电表", { color: "grid", chapter: "grid" }), 7.2, 2.2, -2, 0),
    home: addTag(tag("家庭用电", { color: "load", chapter: "use" }), HX - 2.2, 4.9, HZ + 3.7),
    ev: addTag(tag("电动车", { color: "load", chapter: "use" }), -8.6, 2.6, 7.4),
    tf: addTag(tag("变压器", { chapter: "grid" }), 12.5, 3.3, -5.5),
    grid: addTag(tag("公共电网", { color: "grid", chapter: "grid" }), 21.4, 11.2, -14.4),
  };

  // ---- 每帧更新 ----
  const SKY = [
    [-1, new THREE.Color(0x0d1424)], [-0.12, new THREE.Color(0x121a30)], [0.0, new THREE.Color(0x6f7697)],
    [0.1, new THREE.Color(0xc4cfe2)], [0.35, new THREE.Color(0xd7e7f5)], [1, new THREE.Color(0xd7e7f5)],
  ];
  const GRAY = new THREE.Color(0xc5cad2), WARM = new THREE.Color(0xffb37a), NOON = new THREE.Color(0xfff4e2);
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
    scene.background.copy(sky);
    scene.fog.color.copy(sky);

    // 日月与光照
    _d.set(...sunInfo.dir).normalize();
    sunBall.position.copy(_d).multiplyScalar(170);
    moon.position.copy(_d).multiplyScalar(-170);
    sunBall.visible = h > -0.12; moon.visible = h < 0.1;
    sunGlow.material.opacity = (0.35 + 0.65 * dayK) * (1 - 0.6 * w.cloud);
    sun.position.copy(_d).multiplyScalar(100);
    sun.intensity = 2.0 * smooth(0, 0.22, h) * (0.3 + 0.7 * w.k);
    sun.color.copy(WARM).lerp(NOON, smooth(0.02, 0.45, h));
    sun.castShadow = h > 0.02;
    moonLight.position.copy(_d).multiplyScalar(-100);
    moonLight.intensity = 0.5 * night;
    hemi.intensity = 0.14 + 0.42 * dayK * (0.75 + 0.25 * w.cloud);
    hemi.color.copy(sky).lerp(NOON, 0.4);
    scene.environmentIntensity = 0.08 + 0.27 * dayK;
    stars.material.opacity = night * (1 - 0.8 * w.cloud);

    // 夜里亮灯；用电越多窗越亮
    const lightsOn = smooth(0.02, 0.4, s.light) * (0.7 + 0.3 * night);
    winMat.emissiveIntensity = 1.25 * lightsOn;
    porch.intensity = 4 * lightsOn;
    lampLight.intensity = 9 * night;
    bulb.color.set(0x8f949c).lerp(tmp.set(0xffe2b0).multiplyScalar(1.8), night);

    // 云
    clouds.forEach((c, i) => {
      c.position.x += c.userData.speed * dt;
      if (c.position.x > 38) c.position.x = -38;
      const target = Math.min(1, Math.max(0, w.cloud * 7.5 - i)) * 0.92;
      c.userData.m.opacity += (target - c.userData.m.opacity) * Math.min(1, dt * 2);
      c.userData.m.color.setScalar(1 - 0.22 * w.cloud);
      c.visible = c.userData.m.opacity > 0.01;
    });

    // 阳光
    const rayK = s.G / 1000;
    rays.material.opacity += (Math.min(0.6, rayK * 0.75) - rays.material.opacity) * Math.min(1, dt * 3);
    rays.visible = rays.material.opacity > 0.02;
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
      led.color.copy(OFF);
      if (on || blink) led.color.lerp(tmp.set(C.batt).multiplyScalar(1.5), blink ? pulse : 1);
    });
    invLed.color.copy(OFF).lerp(tmp.set(C.load).multiplyScalar(1.5), s.pv + s.fromBatt > 0.05 ? 1 : 0.25);
    chargerLed.color.copy(OFF).lerp(tmp.set(C.load).multiplyScalar(1.6), s.ev > 0.1 ? pulse : 0);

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
    scene, update,
    views: {
      overview: { ...base, target: [3.6, 1.5, -1.5], dir: [0.52, 0.44, 0.74], dist: 60, fit: [53, 28], autoRotate: true, show: ["roof", "ground", "batt", "home", "ev", "grid"] },
      use: { ...base, target: [-7.2, 2.4, 2.4], dir: [-0.12, 0.36, 0.92], dist: 30, fit: [27, 15], show: ["roof", "home", "ev", "inv"] },
      grid: { ...base, target: [10.5, 4.2, -6.5], dir: [-0.22, 0.42, 0.88], dist: 36, fit: [31, 22], show: ["inv", "batt", "meter", "tf", "grid"] },
    },
  };
}
