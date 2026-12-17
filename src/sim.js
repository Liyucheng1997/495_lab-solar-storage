// ---------------------------------------------------------------------------
// 能量模拟：一套户用「光伏 + 储能 + 并网」系统的 24 小时
// 纯函数、不依赖 three.js。数值是教学用的典型值，不是某一地点的实测。
// 功率统一折算到交流侧（kW），便于把「发、存、用、送」放在同一张图上。
// ---------------------------------------------------------------------------

export const SYS = {
  panels: 28,            // 屋顶 14 块 + 地面 14 块
  panelW: 430,           // 单块标称功率 W
  panelArea: 1.94,       // 单块面积 m²（约 1.13 × 1.72）
  pvKwp: 12.04,          // 装机容量 kWp
  moduleEff: 0.222,      // 标准测试条件（25 °C、1000 W/m²）下的组件效率
  tempCoeff: -0.003,     // 功率温度系数：每升高 1 °C 损失 0.30 %
  noct: 45,              // 组件标称工作温度 °C
  dcDerate: 0.96,        // 灰尘、失配、直流线损
  invEff: 0.975,         // 逆变器转换效率
  battKwh: 15,           // 电池容量
  battKw: 5,             // 电池最大充 / 放电功率
  battEff: 0.95,         // 单程效率（充、放各一次，往返约 90 %）
  socMin: 0.1,           // 放电下限，保护电池寿命
  socMax: 1.0,
  sunrise: 6,
  sunset: 18.5,
  gridHz: 50,
  gridV: 380,
};

export const WEATHER = {
  clear: { label: "晴", k: 1.0, cloud: 0.12, tAmb: 27 },
  cloudy: { label: "多云", k: 0.55, cloud: 0.6, tAmb: 25 },
  overcast: { label: "阴", k: 0.2, cloud: 1.0, tAmb: 22 },
};

const N = 1440;
const DT = 24 / N;
const gauss = (t, mu, sigma, amp) => amp * Math.exp(-0.5 * ((t - mu) / sigma) ** 2);
const smooth = (a, b, x) => {
  const k = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return k * k * (3 - 2 * k);
};
const window_ = (t, a, b, edge) => smooth(a - edge, a + edge, t) * (1 - smooth(b - edge, b + edge, t));

/** 太阳在一天中的位置。白天扫过半圈，夜里走完另外半圈，角度全天连续。 */
export function sunAt(t) {
  const { sunrise: sr, sunset: ss } = SYS;
  const day = ss - sr;
  let a; // 0 = 东方地平线，π = 西方地平线
  if (t >= sr && t <= ss) a = (Math.PI * (t - sr)) / day;
  else {
    const since = t > ss ? t - ss : t + 24 - ss;
    a = Math.PI + (Math.PI * since) / (24 - day);
  }
  const lean = (28 * Math.PI) / 180; // 轨道向南（+z）倾斜
  const up = Math.sin(a);
  return {
    angle: a,
    height: up, // -1…1，>0 为白天
    dir: [Math.cos(a), up * Math.cos(lean), Math.abs(up) * Math.sin(lean) * (up >= 0 ? 1 : -1) + 0.0001],
    strength: up > 0 ? Math.pow(up, 1.6) : 0,
  };
}

/** 各类负载在 t 时刻的功率（kW）。 */
export function loadsAt(t, weather = "clear") {
  const hot = WEATHER[weather].k; // 晴天更热，空调更忙
  const base = 0.35;
  const light = 0.38 * (window_(t, 18.4, 23.4, 0.6) + 0.45 * window_(t, 5.8, 7.2, 0.4));
  const appl = gauss(t, 7.2, 0.6, 1.2) + gauss(t, 12.2, 0.7, 1.0) + gauss(t, 18.9, 0.9, 1.8) + gauss(t, 20.6, 0.9, 0.6);
  const ac = gauss(t, 16.2, 3.0, 0.7 + 0.7 * hot);
  const ev = 3.3 * window_(t, 10.6, 13.4, 0.15); // 趁中午光伏最足时给电动车充电
  return { base, light, appl, ac, ev, total: base + light + appl + ac + ev };
}

/** 模拟一整天，返回逐分钟数组与全天汇总。跑两天取第二天，使 0 点与 24 点的电量衔接。 */
export function simulateDay(weather = "clear") {
  const w = WEATHER[weather];
  const A = () => new Float32Array(N);
  const d = {
    weather, n: N,
    G: A(), tAmb: A(), tCell: A(), eff: A(), pvDc: A(), pv: A(),
    load: A(), base: A(), light: A(), appl: A(), ac: A(), ev: A(),
    batt: A(),   // + 充电 / − 放电（交流侧）
    grid: A(),   // + 上网 / − 购电
    soc: A(),
  };
  let soc = 0.5;
  for (let pass = 0; pass < 2; pass++) {
    for (let i = 0; i < N; i++) {
      const t = i * DT;
      const G = 1000 * w.k * sunAt(t).strength;
      const tAmb = w.tAmb + 5 * Math.cos(((t - 15) / 24) * Math.PI * 2);
      const tCell = tAmb + (G / 800) * (SYS.noct - 20);
      const eff = SYS.moduleEff * (1 + SYS.tempCoeff * (tCell - 25));
      const pvDc = (SYS.panels * SYS.panelArea * G * eff * SYS.dcDerate) / 1000;
      const pv = pvDc * SYS.invEff;
      const L = loadsAt(t, weather);
      const net = pv - L.total;
      let batt = 0, grid = 0;
      const cap = SYS.battKwh;
      if (net > 0) {
        const room = ((SYS.socMax - soc) * cap) / DT / SYS.battEff;
        batt = Math.max(0, Math.min(net, SYS.battKw, room));
        soc += (batt * SYS.battEff * DT) / cap;
        grid = net - batt;
      } else {
        const have = ((soc - SYS.socMin) * cap * SYS.battEff) / DT;
        const dis = Math.max(0, Math.min(-net, SYS.battKw, have));
        soc -= (dis / SYS.battEff) * DT / cap;
        batt = -dis;
        grid = net + dis;
      }
      if (pass === 1) {
        d.G[i] = G; d.tAmb[i] = tAmb; d.tCell[i] = tCell; d.eff[i] = eff; d.pvDc[i] = pvDc; d.pv[i] = pv;
        d.load[i] = L.total; d.base[i] = L.base; d.light[i] = L.light; d.appl[i] = L.appl; d.ac[i] = L.ac; d.ev[i] = L.ev;
        d.batt[i] = batt; d.grid[i] = grid; d.soc[i] = soc;
      }
    }
  }
  const sum = (arr, f = (x) => x) => { let s = 0; for (let i = 0; i < N; i++) s += f(arr[i]); return s * DT; };
  const gen = sum(d.pv), load = sum(d.load);
  const exported = sum(d.grid, (x) => Math.max(0, x)), imported = sum(d.grid, (x) => Math.max(0, -x));
  const charged = sum(d.batt, (x) => Math.max(0, x)), discharged = sum(d.batt, (x) => Math.max(0, -x));
  const sunKwh = (sum(d.G) * SYS.panels * SYS.panelArea) / 1000;
  d.summary = {
    gen, load, exported, imported, charged, discharged, sunKwh,
    selfUse: gen > 0 ? (gen - exported) / gen : 0,          // 自发自用率
    selfSufficiency: load > 0 ? (load - imported) / load : 0, // 自给率
    peakPv: Math.max(...d.pv), peakLoad: Math.max(...d.load),
  };
  return d;
}

const KEYS = ["G", "tAmb", "tCell", "eff", "pvDc", "pv", "load", "base", "light", "appl", "ac", "ev", "batt", "grid", "soc"];

/** 在逐分钟数据上线性插值，取 t 时刻的系统状态。 */
export function sampleDay(day, t) {
  const x = (((t % 24) + 24) % 24) / DT;
  const i0 = Math.floor(x) % N, i1 = (i0 + 1) % N, f = x - Math.floor(x);
  const s = { t };
  for (const k of KEYS) s[k] = day[k][i0] + (day[k][i1] - day[k][i0]) * f;
  // 此刻负载的电从哪里来
  s.fromPv = Math.min(s.pv, s.load);
  s.fromBatt = Math.max(0, -s.batt);
  s.fromGrid = Math.max(0, -s.grid);
  s.toBatt = Math.max(0, s.batt);
  s.toGrid = Math.max(0, s.grid);
  s.mode = s.batt > 0.05 ? "charge" : s.batt < -0.05 ? "discharge" : "idle";
  return s;
}

export const fmtTime = (t) => {
  const m = Math.round((((t % 24) + 24) % 24) * 60) % 1440;
  return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
};

/** 光照的能量在一块晶硅电池里的去向（占入射光的百分比，典型值）。 */
export const LOSSES = [
  { key: "out", label: "变成电能输出", value: 22, note: "量产单晶硅组件约 20–24 %" },
  { key: "thermal", label: "高能光子的多余能量变成热", value: 32, note: "蓝紫光能量高于带隙，多出的部分发热" },
  { key: "below", label: "低能光子无法吸收", value: 19, note: "红外光能量低于硅的带隙 1.12 eV，直接穿过" },
  { key: "recomb", label: "电子与空穴复合、电压损失", value: 21, note: "还没被电场分开就重新结合" },
  { key: "optical", label: "反射、栅线遮挡、电阻", value: 6, note: "减反射膜和细栅线把它压到很低" },
];
