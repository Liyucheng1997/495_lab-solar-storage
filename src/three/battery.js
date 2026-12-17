import * as THREE from "three";
import { C, mat, box, Flow, tag, setTag, radialTex } from "./util.js";

// ---------------------------------------------------------------------------
// 储能：一只磷酸铁锂电芯的剖面
//   充电：锂离子离开正极，穿过隔膜，嵌入负极的石墨层之间；电子走外电路到负极
//   放电：反过来。电能就这样以「锂离子待在哪一边」的形式存着。
// 负极里锂离子的数量直接对应电量百分比，所以拖动时间轴能看到离子成群迁移。
// ---------------------------------------------------------------------------

const D = 3, FRONT = D / 2, ZP = FRONT + 0.14, H = 5;
const ROWS = 6, COLS = 7, SLAB = 0.34, PITCH = (H - SLAB) / ROWS;
const rowY = (j) => SLAB + (PITCH - SLAB) / 2 + j * PITCH;
const anodeX = (c) => -5.6 + c * 0.55, cathodeX = (c) => 2.3 + c * 0.55;
const IONS = 36;

export function createBattery({ envMap }) {
  const scene = new THREE.Scene();
  scene.environment = envMap;
  scene.environmentIntensity = 0.28;
  scene.background = new THREE.Color(0xf5f5f7);
  const labelEls = [];
  const addTag = (t, x, y, z, cx = 0.5, cy = 0.5) => { t.position.set(x, y, z); t.center.set(cx, cy); scene.add(t); labelEls.push(t.element); return t; };

  scene.add(new THREE.HemisphereLight(0xffffff, 0xc9ccd4, 0.62));
  const key = new THREE.DirectionalLight(0xffffff, 1.25);
  key.position.set(8, 16, 14);
  key.castShadow = true;
  key.shadow.mapSize.set(2048, 2048);
  Object.assign(key.shadow.camera, { left: -14, right: 14, top: 14, bottom: -14, near: 1, far: 60 });
  key.shadow.normalBias = 0.03;
  scene.add(key);
  // 接触阴影：一团很淡的椭圆，让剖面有落脚处
  const floor = new THREE.Mesh(
    new THREE.PlaneGeometry(22, 9),
    new THREE.MeshBasicMaterial({ map: radialTex([[0, "rgba(0,0,0,0.2)"], [0.55, "rgba(0,0,0,0.07)"], [1, "rgba(0,0,0,0)"]]), transparent: true, depthWrite: false })
  );
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = -1.2;
  scene.add(floor);

  // ---- 结构 ----
  scene.add(box(0.3, H, D, mat(0xc98f63, { roughness: 0.35, metalness: 0.8 }), -6.15, H / 2, 0));  // 铜箔
  scene.add(box(0.3, H, D, mat(0xc9ccd3, { roughness: 0.35, metalness: 0.85 }), 6.15, H / 2, 0));  // 铝箔
  const graphite = mat(0x4b5059, { roughness: 0.55, metalness: 0.2 });
  const lfp = mat(0xa39c8a, { roughness: 0.75 });
  const sep = mat(0xfafafa, { roughness: 0.9 });
  for (let i = 0; i <= ROWS; i++) {
    const y = SLAB / 2 + i * PITCH;
    scene.add(box(4, SLAB, D, graphite, -4, y, 0));                                  // 石墨片层
    for (let c = 0; c < COLS; c++) scene.add(box(0.47, SLAB, D, lfp, cathodeX(c), y, 0)); // 磷酸铁锂晶格
    scene.add(box(0.26, SLAB, D, sep, 0, y, 0));                                     // 隔膜（留出孔道）
  }
  scene.add(box(4.04, H, D - 0.3, new THREE.MeshStandardMaterial({ color: 0xcfe6ee, transparent: true, opacity: 0.32, roughness: 0.3, depthWrite: false }), 0, H / 2, -0.1, false)); // 电解液
  scene.add(box(12.6, 0.16, D + 0.3, mat(0xe3e4e8, { roughness: 0.6 }), 0, -0.08, 0)); // 壳体底

  // ---- 外电路 ----
  const yTop = 7.1, z = FRONT - 0.2;
  const V = (x, y) => new THREE.Vector3(x, y, z);
  const current = new Flow([V(-6.15, H, z), V(-6.15, yTop), V(6.15, yTop), V(6.15, H)], { color: 0x257de0, size: 0.13, spacing: 0.85, tube: 0.05, round: 0.5, glow: 1.35, speed: 0.8 });
  current.line.material = new THREE.MeshStandardMaterial({ color: 0x3a3f48, roughness: 0.5 });
  current.line.castShadow = true;
  scene.add(current.group);
  scene.add(box(2.3, 1.05, 0.8, mat(0xf5f5f7, { roughness: 0.45 }), 0, yTop, z));
  const led = new THREE.MeshBasicMaterial({ color: 0x2b2f36 });
  scene.add(box(1.3, 0.1, 0.03, led, 0, yTop - 0.22, z + 0.41, false));

  // ---- 锂离子 ----
  const ionGeo = new THREE.SphereGeometry(0.155, 18, 14);
  const ionMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(C.batt).multiplyScalar(1.25) });
  const sites = { a: [], c: [] }; // 两侧可嵌入的位置：{x, y, row, col, ion}
  for (let j = 0; j < ROWS; j++) for (let c = 0; c < COLS; c++) {
    sites.a.push({ x: anodeX(c), y: rowY(j), row: j, col: c, ion: null });
    sites.c.push({ x: cathodeX(c), y: rowY(j), row: j, col: c, ion: null });
  }
  const shuffle = (arr) => arr.map((v) => [Math.random(), v]).sort((p, q) => p[0] - q[0]).map((p) => p[1]);
  const ions = [];
  shuffle(sites.c).slice(0, IONS).forEach((site) => {
    const m = new THREE.Mesh(ionGeo, ionMat);
    m.position.set(site.x, site.y, ZP);
    scene.add(m);
    const ion = { m, side: "c", site, path: null };
    site.ion = ion;
    ions.push(ion);
  });

  const _a = new THREE.Vector3(), _b = new THREE.Vector3();
  function launch(to) {
    const from = to === "a" ? "c" : "a";
    const movable = ions.filter((i) => i.side === from && !i.path);
    const targets = sites[to].filter((s) => !s.ion);
    if (!movable.length || !targets.length) return false;
    // 靠近隔膜的先走；落点优先填离隔膜近的空位
    const edge = (s) => (from === "c" ? s.col : COLS - 1 - s.col) + Math.random() * 1.5;
    const near = (s) => (to === "a" ? COLS - 1 - s.col : s.col) + Math.random() * 2.5;
    const ion = movable.reduce((p, q) => (edge(q.site) < edge(p.site) ? q : p));
    const dest = targets.reduce((p, q) => (near(q) < near(p) ? q : p));
    const sgn = to === "a" ? -1 : 1; // 行进方向
    const s = ion.site;
    ion.path = [
      new THREE.Vector3(s.x, s.y, ZP), new THREE.Vector3(-sgn * 2.05, s.y, ZP), new THREE.Vector3(-sgn * 0.5, s.y, ZP),
      new THREE.Vector3(sgn * 0.5, s.y, ZP), new THREE.Vector3(sgn * 2.05, dest.y, ZP), new THREE.Vector3(dest.x, dest.y, ZP),
    ];
    ion.seg = 0; ion.f = 0;
    s.ion = null; dest.ion = ion; ion.site = dest; ion.side = to;
    return true;
  }

  const tags = {
    device: addTag(tag("", { color: "batt" }), 0, yTop + 0.95, FRONT, 0.5, 1),
    anode: addTag(tag("负极 · 石墨"), -4, -0.55, FRONT, 0.5, 0),
    sep: addTag(tag("隔膜 · 电解液"), 0, -0.55, FRONT, 0.5, 0),
    cathode: addTag(tag("正极 · 磷酸铁锂"), 4, -0.55, FRONT, 0.5, 0),
    cu: addTag(tag("铜箔"), -6.75, 2.5, FRONT, 1, 0.5),
    al: addTag(tag("铝箔"), 6.75, 2.5, FRONT, 0, 0.5),
  };
  const OFF = new THREE.Color(0x2b2f36), tmp = new THREE.Color();
  let cool = 0;

  function update(s, elapsed, dt) {
    // 负极里应有多少锂离子：电量越高越多
    const want = Math.round(2 + Math.min(1, Math.max(0, s.soc)) * (IONS - 4));
    const have = ions.filter((i) => i.side === "a").length;
    const lag = Math.abs(want - have);
    cool -= dt;
    if (lag > 0 && cool <= 0) { if (launch(want > have ? "a" : "c")) cool = lag > 6 ? 0.03 : 0.16; }
    const speed = 3.4 * (1 + Math.min(4, lag * 0.2));
    for (const ion of ions) {
      if (!ion.path) continue;
      let move = speed * dt;
      while (move > 0 && ion.path) {
        _a.copy(ion.path[ion.seg]); _b.copy(ion.path[ion.seg + 1]);
        const len = _a.distanceTo(_b) || 1e-6, left = (1 - ion.f) * len;
        if (move < left) { ion.f += move / len; move = 0; }
        else { move -= left; ion.seg++; ion.f = 0; if (ion.seg >= ion.path.length - 1) { ion.m.position.copy(_b); ion.path = null; } }
      }
      if (ion.path) ion.m.position.lerpVectors(ion.path[ion.seg], ion.path[ion.seg + 1], ion.f);
    }

    // 外电路：充电时电子由正极（右）流向负极（左），放电相反
    current.set(-s.batt, 5);
    current.update(dt);
    const pulse = 0.7 + 0.3 * Math.sin(elapsed * 4);
    led.color.copy(OFF).lerp(tmp.set(C.batt).multiplyScalar(1.5), s.mode === "idle" ? 0 : pulse);
    setTag(tags.device,
      s.mode === "charge" ? `${s.batt.toFixed(1)} kW` : s.mode === "discharge" ? `${(-s.batt).toFixed(1)} kW` : `${Math.round(s.soc * 100)}%`,
      s.mode === "charge" ? "光伏充电" : s.mode === "discharge" ? "向负载放电" : s.soc > 0.95 ? "已充满，待机" : "电量见底，待机");
  }

  return {
    scene, update,
    view: { scene, labelEls, target: [0, 3.1, 0], dir: [0.14, 0.18, 1], dist: 28, fit: [17.5, 12.5], minPolar: 0.9, maxPolar: 1.75, azimuth: [-0.75, 0.75] },
  };
}
