import * as THREE from "three";
import { CSS2DObject } from "three/addons/renderers/CSS2DRenderer.js";

// 四个角色各占一种颜色，三维场景、图例、图表全部共用（见 styles/app.css 的 --c-*）
export const C = { pv: 0xf2a600, load: 0x257de0, batt: 0x00b894, grid: 0x6a4ce2 };

export const mat = (color, o = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.85, metalness: 0, ...o });

export function box(w, h, d, material, x = 0, y = 0, z = 0, shadow = true) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material);
  m.position.set(x, y, z);
  m.castShadow = m.receiveShadow = shadow;
  return m;
}

export function cyl(rTop, rBottom, h, material, x = 0, y = 0, z = 0, seg = 20) {
  const m = new THREE.Mesh(new THREE.CylinderGeometry(rTop, rBottom, h, seg), material);
  m.position.set(x, y, z);
  m.castShadow = m.receiveShadow = true;
  return m;
}

export function canvasTex(w, h, draw) {
  const c = document.createElement("canvas");
  c.width = w; c.height = h;
  draw(c.getContext("2d"), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

export const smooth = (a, b, x) => {
  const k = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return k * k * (3 - 2 * k);
};

// ---- 折线路径：按弧长取点，拐角处倒圆，让电流的光点转弯时不生硬 ----
function roundCorners(pts, r) {
  if (!r || pts.length < 3) return pts.map((p) => p.clone());
  const out = [pts[0].clone()];
  for (let i = 1; i < pts.length - 1; i++) {
    const p = pts[i];
    const a = pts[i - 1].clone().sub(p), b = pts[i + 1].clone().sub(p);
    const rr = Math.min(r, a.length() / 2, b.length() / 2);
    const s = p.clone().add(a.normalize().multiplyScalar(rr));
    const e = p.clone().add(b.normalize().multiplyScalar(rr));
    for (let k = 0; k <= 6; k++) {
      const t = k / 6, u = 1 - t;
      out.push(new THREE.Vector3().addScaledVector(s, u * u).addScaledVector(p, 2 * u * t).addScaledVector(e, t * t));
    }
  }
  out.push(pts[pts.length - 1].clone());
  return out;
}

export class PolyCurve extends THREE.Curve {
  constructor(points, round = 0) {
    super();
    this.pts = roundCorners(points, round);
    this.lens = [0];
    for (let i = 1; i < this.pts.length; i++) this.lens.push(this.lens[i - 1] + this.pts[i].distanceTo(this.pts[i - 1]));
    this.total = this.lens[this.lens.length - 1];
  }
  getPoint(t, target = new THREE.Vector3()) {
    const d = Math.min(1, Math.max(0, t)) * this.total;
    let i = 1;
    while (i < this.lens.length - 1 && this.lens[i] < d) i++;
    const seg = this.lens[i] - this.lens[i - 1] || 1;
    return target.lerpVectors(this.pts[i - 1], this.pts[i], (d - this.lens[i - 1]) / seg);
  }
}

const _m = new THREE.Matrix4(), _v = new THREE.Vector3();
const UNIT_SPHERE = new THREE.SphereGeometry(1, 14, 10);

/**
 * 一条能量流：一根淡淡的导线 + 沿线流动的光点。
 * 光点的方向表示电往哪走，速度和大小表示功率大小。
 */
export class Flow {
  constructor(points, { color, spacing = 1.15, size = 0.13, tube = 0.035, round = 0.45, glow = 1.6, speed = 1 } = {}) {
    this.curve = new PolyCurve(points, round);
    this.group = new THREE.Group();
    const col = new THREE.Color(color);
    this.line = new THREE.Mesh(
      new THREE.TubeGeometry(this.curve, Math.max(8, Math.ceil(this.curve.total * 5)), tube, 6, false),
      new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.2, depthWrite: false })
    );
    this.count = Math.max(3, Math.round(this.curve.total / spacing));
    this.pulses = new THREE.InstancedMesh(UNIT_SPHERE, new THREE.MeshBasicMaterial({ color: col.clone().multiplyScalar(glow) }), this.count);
    this.pulses.frustumCulled = false;
    this.group.add(this.line, this.pulses);
    this.size = size; this.speed = speed;
    this.phase = Math.random(); this.k = 0; this.target = 0; this.dir = 1;
  }
  /** power 的正负决定方向，|power| / max 决定强弱 */
  set(power, max) {
    const k = Math.min(1, Math.abs(power) / max);
    this.target = k < 0.008 ? 0 : 0.3 + 0.7 * k;
    if (this.target > 0) this.dir = power >= 0 ? 1 : -1;
  }
  update(dt) {
    this.k += (this.target - this.k) * Math.min(1, dt * 4);
    const du = ((1.3 + 4.2 * this.k) * this.speed) / this.curve.total;
    this.phase = (this.phase + this.dir * du * dt + 1) % 1;
    const on = this.k > 0.02 ? 1 : 0;
    for (let i = 0; i < this.count; i++) {
      const u = (this.phase + i / this.count) % 1;
      this.curve.getPoint(u, _v);
      const s = this.size * (0.6 + 0.55 * this.k) * Math.min(1, u / 0.04, (1 - u) / 0.04) * on;
      _m.makeScale(s, s, s).setPosition(_v);
      this.pulses.setMatrixAt(i, _m);
    }
    this.pulses.instanceMatrix.needsUpdate = true;
    this.line.material.opacity = 0.14 + 0.3 * this.k;
  }
}

// ---- 贴在三维物体上的文字标签（HTML，始终清晰） ----
export function tag(name, { color, chapter, plain } = {}) {
  const el = document.createElement(chapter ? "button" : "div");
  el.className = "tag" + (plain ? " tag-plain" : "");
  if (chapter) el.dataset.chapter = chapter;
  el.innerHTML = `${color ? `<span class="dot" style="background:var(--c-${color})"></span>` : ""}<span class="tag-name">${name}</span><span class="tag-val"></span>`;
  const obj = new CSS2DObject(el);
  obj.userData.val = el.querySelector(".tag-val");
  obj.userData.name = el.querySelector(".tag-name");
  return obj;
}

export function setTag(obj, text, name) {
  if (obj.userData.last !== text) { obj.userData.val.textContent = text; obj.userData.last = text; }
  if (name !== undefined && obj.userData.lastName !== name) { obj.userData.name.textContent = name; obj.userData.lastName = name; }
}

export function radialTex(stops, size = 128) {
  return canvasTex(size, size, (g) => {
    const grad = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
    for (const [o, col] of stops) grad.addColorStop(o, col);
    g.fillStyle = grad;
    g.fillRect(0, 0, size, size);
  });
}
