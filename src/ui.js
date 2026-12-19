import { SYS, WEATHER, LOSSES, fmtTime, sampleDay } from "./sim.js";

// ---------------------------------------------------------------------------
// 界面：章节切换、右侧讲解面板、图表、底部时间轴。
// 三维场景和这里读的是同一份模拟数据，所以数字和画面始终对得上。
// ---------------------------------------------------------------------------

export const CHAPTERS = [
  { id: "overview", name: "全景", micro: false },
  { id: "cell", name: "光电转换", micro: true },
  { id: "battery", name: "储能", micro: true },
  { id: "use", name: "用电", micro: false },
  { id: "grid", name: "并网", micro: false },
];

const ICON = {
  play: '<svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor"><path d="M4.5 2.6v10.8a.6.6 0 0 0 .92.5l8.3-5.4a.6.6 0 0 0 0-1l-8.3-5.4a.6.6 0 0 0-.92.5Z"/></svg>',
  pause: '<svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor"><rect x="3.4" y="2.5" width="3.4" height="11" rx="1"/><rect x="9.2" y="2.5" width="3.4" height="11" rx="1"/></svg>',
  moon: '<svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M20.5 14.2A8.5 8.5 0 0 1 9.8 3.5a8.5 8.5 0 1 0 10.7 10.7Z"/></svg>',
  sun: '<svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round"><circle cx="12" cy="12" r="4"/><path d="M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M5.3 18.7l1.4-1.4M17.3 6.7l1.4-1.4"/></svg>',
};

const h = (html) => { const t = document.createElement("template"); t.innerHTML = html.trim(); return t.content.firstElementChild; };
const refs = (el) => Object.fromEntries([...el.querySelectorAll("[data-k]")].map((n) => [n.dataset.k, n]));
const put = (node, text) => { if (node.__t !== text) { node.textContent = text; node.__t = text; } };
const width = (node, pct) => { const v = `${Math.max(0, Math.min(100, pct)).toFixed(1)}%`; if (node.__w !== v) { node.style.width = v; node.__w = v; } };
const f1 = (x) => (Math.abs(x) < 0.05 ? "0.0" : x.toFixed(1));
const pct = (x) => `${Math.round(x * 100)}%`;
const dot = (c) => `<span class="dot" style="background:var(--${c})"></span>`;
const stat = (label, key, unit, sub = "") =>
  `<div class="stat"><div class="stat-label">${label}</div><div class="stat-num"><span data-k="${key}">–</span><small>${unit}</small></div>${sub ? `<div class="stat-sub" data-k="${key}Sub">${sub}</div>` : ""}</div>`;

// ---- 24 小时图表：功率（kW）一张，电量（%）一张，量纲不同所以分开画 ----
function dayCharts(host, { getDay, onScrub }) {
  const tip = h('<div class="tip"></div>');
  let g = null;

  function build() {
    const day = getDay();
    const W = Math.max(240, host.clientWidth || 304);
    const m = { l: 26, r: 10 }, x0 = m.l, x1 = W - m.r;
    const X = (t) => x0 + ((x1 - x0) * t) / 24;
    const H1 = 152, top1 = 14, bot1 = H1 - 20, yMax = Math.max(4, Math.ceil(Math.max(day.summary.peakPv, day.summary.peakLoad) / 4) * 4);
    const Y1 = (v) => top1 + (bot1 - top1) * (1 - v / yMax);
    const H2 = 84, top2 = 8, bot2 = H2 - 20;
    const Y2 = (v) => top2 + (bot2 - top2) * (1 - v);
    const line = (arr, Y) => { let d = ""; for (let i = 0; i <= 144; i++) d += `${i ? "L" : "M"}${X(i / 6).toFixed(1)} ${Y(arr[Math.min(1439, i * 10)]).toFixed(1)}`; return d; };
    const xTicks = [0, 6, 12, 18, 24].map((t) => `<text x="${X(t)}" y="%Y%" text-anchor="${t === 0 ? "start" : t === 24 ? "end" : "middle"}">${String(t).padStart(2, "0")}:00</text>`).join("");
    let yGrid = "";
    for (let v = 0; v <= yMax; v += yMax > 8 ? 4 : 2) yGrid += `<line class="${v ? "gl" : "axis"}" x1="${x0}" x2="${x1}" y1="${Y1(v)}" y2="${Y1(v)}"/><text x="${x0 - 6}" y="${Y1(v) + 3.5}" text-anchor="end">${v}</text>`;
    // 直接标注：各标在自己的峰值上方
    let iPv = 0, iLd = 1020;
    for (let i = 0; i < 1440; i++) { if (day.pv[i] > day.pv[iPv]) iPv = i; if (i > 960 && day.load[i] > day.load[iLd]) iLd = i; }
    const pvLabel = day.summary.peakPv > 0.4 ? `<text class="lbl" x="${X(iPv / 60)}" y="${Y1(day.pv[iPv]) - 6}" text-anchor="middle">光伏</text>` : "";
    const ldLabel = `<text class="lbl" x="${X(iLd / 60)}" y="${Y1(day.load[iLd]) - 7}" text-anchor="middle">用电</text>`;
    const pvPath = line(day.pv, Y1), socPath = line(day.soc, Y2);

    host.innerHTML = `
      <svg viewBox="0 0 ${W} ${H1}" height="${H1}" role="img" aria-label="24 小时光伏发电与用电功率曲线">
        <text x="${x0 - 6}" y="8" text-anchor="end">kW</text>
        ${yGrid}${xTicks.replaceAll("%Y%", H1 - 5)}
        <path d="${pvPath}L${x1} ${Y1(0)}L${x0} ${Y1(0)}Z" fill="var(--c-pv)" opacity="0.14"/>
        <path d="${pvPath}" fill="none" stroke="var(--c-pv)" stroke-width="2" stroke-linejoin="round"/>
        <path d="${line(day.load, Y1)}" fill="none" stroke="var(--c-load)" stroke-width="2" stroke-linejoin="round"/>
        ${pvLabel}${ldLabel}
        <line class="hover-line" data-k="h1" y1="${top1}" y2="${bot1}" visibility="hidden"/>
        <line class="now-line" data-k="n1" y1="${top1 - 4}" y2="${bot1}"/>
        <circle class="ring" data-k="dPv" r="4.5" fill="var(--c-pv)"/><circle class="ring" data-k="dLd" r="4.5" fill="var(--c-load)"/>
      </svg>
      <div class="chart-title"><h2>电池电量</h2></div>
      <svg viewBox="0 0 ${W} ${H2}" height="${H2}" role="img" aria-label="24 小时电池电量曲线">
        ${[0, 0.5, 1].map((v) => `<line class="${v ? "gl" : "axis"}" x1="${x0}" x2="${x1}" y1="${Y2(v)}" y2="${Y2(v)}"/><text x="${x0 - 6}" y="${Y2(v) + 3.5}" text-anchor="end">${v * 100}</text>`).join("")}
        ${xTicks.replaceAll("%Y%", H2 - 5)}
        <path d="${socPath}L${x1} ${Y2(0)}L${x0} ${Y2(0)}Z" fill="var(--c-batt)" opacity="0.14"/>
        <path d="${socPath}" fill="none" stroke="var(--c-batt)" stroke-width="2" stroke-linejoin="round"/>
        <line class="hover-line" data-k="h2" y1="${top2}" y2="${bot2}" visibility="hidden"/>
        <line class="now-line" data-k="n2" y1="${top2 - 4}" y2="${bot2}"/>
        <circle class="ring" data-k="dSoc" r="4.5" fill="var(--c-batt)"/>
      </svg>`;
    host.append(tip);
    g = { ...refs(host), X, Y1, Y2, x0, x1, W, day };
  }

  const tAt = (ev) => {
    const r = host.querySelector("svg").getBoundingClientRect();
    const px = ((ev.clientX - r.left) / r.width) * g.W;
    return Math.min(23.999, Math.max(0, ((px - g.x0) / (g.x1 - g.x0)) * 24));
  };
  function hover(ev) {
    if (!g) return;
    const t = tAt(ev), s = sampleDay(g.day, t), x = g.X(t);
    for (const k of ["h1", "h2"]) { g[k].setAttribute("x1", x); g[k].setAttribute("x2", x); g[k].setAttribute("visibility", "visible"); }
    tip.innerHTML = `<div class="tip-t">${fmtTime(t)}</div>
      <div class="tip-r">${dot("c-pv")}光伏<b>${f1(s.pv)} kW</b></div>
      <div class="tip-r">${dot("c-load")}用电<b>${f1(s.load)} kW</b></div>
      <div class="tip-r">${dot("c-batt")}电池${s.batt > 0.05 ? "充电" : s.batt < -0.05 ? "放电" : ""}<b>${f1(Math.abs(s.batt))} kW</b></div>
      <div class="tip-r">${dot("c-grid")}${s.grid >= 0 ? "上网" : "购电"}<b>${f1(Math.abs(s.grid))} kW</b></div>
      <div class="tip-r">${dot("c-batt")}电量<b>${pct(s.soc)}</b></div>`;
    // 提示框浮在图表上方，跟着十字线横向移动，不遮住曲线
    tip.style.left = `${Math.max(0, Math.min(g.W - 150, x - 75))}px`;
    tip.classList.add("show");
    if (ev.buttons & 1) onScrub(t);
  }
  host.addEventListener("pointermove", hover);
  host.addEventListener("pointerdown", (ev) => { if (ev.target.closest("svg")) { onScrub(tAt(ev)); host.setPointerCapture(ev.pointerId); } });
  host.addEventListener("pointerleave", () => {
    tip.classList.remove("show");
    if (g) for (const k of ["h1", "h2"]) g[k].setAttribute("visibility", "hidden");
  });

  function update(s) {
    if (!g) return;
    const x = g.X(((s.t % 24) + 24) % 24).toFixed(1);
    if (g.lastX === x) return;
    g.lastX = x;
    for (const k of ["n1", "n2"]) { g[k].setAttribute("x1", x); g[k].setAttribute("x2", x); }
    g.dPv.setAttribute("cx", x); g.dPv.setAttribute("cy", g.Y1(s.pv));
    g.dLd.setAttribute("cx", x); g.dLd.setAttribute("cy", g.Y1(s.load));
    g.dSoc.setAttribute("cx", x); g.dSoc.setAttribute("cy", g.Y2(s.soc));
  }
  return { build, update };
}

function hourlyTable(day) {
  let rows = "";
  for (let hr = 0; hr < 24; hr++) {
    const s = sampleDay(day, hr);
    rows += `<tr><td>${String(hr).padStart(2, "0")}:00</td><td>${f1(s.pv)}</td><td>${f1(s.load)}</td><td>${s.batt > 0.05 ? "+" : ""}${f1(s.batt)}</td><td>${s.grid > 0.05 ? "+" : ""}${f1(s.grid)}</td><td>${pct(s.soc)}</td></tr>`;
  }
  return `<table><thead><tr><th>时间</th><th>光伏</th><th>用电</th><th>电池</th><th>电网</th><th>电量</th></tr></thead><tbody>${rows}</tbody></table>
    <p style="font-size:11.5px;margin-top:8px">单位 kW。电池：+ 充电 / − 放电；电网：+ 上网 / − 购电。</p>`;
}

// ---- 各章节的面板 ----
const PANELS = {
  overview({ getDay, onScrub }) {
    const el = h(`<section>
      <div class="eyebrow">Overview</div>
      <h1>一天里，电从哪来、到哪去</h1>
      <p>太阳出来，光伏板开始发电：<b>先给家里用</b>，多出来的<b>充进电池</b>，电池满了再<b>卖给电网</b>。太阳落山后电池放电，不够的部分才向电网买。</p>
      <div class="stats">
        ${stat("今日发电", "gen", "kWh")}${stat("今日用电", "load", "kWh")}
        ${stat("自发自用率", "selfUse", "", "发的电有多少自己用掉")}${stat("自给率", "selfSuf", "", "用的电有多少是自己发的")}
      </div>
      <h2>此刻 <span data-k="clock" class="muted" style="font-weight:500"></span></h2>
      <div class="now">
        <div class="now-row">${dot("c-pv")}<span class="name">光伏发电</span><span class="val" data-k="pv"></span></div>
        <div class="now-row">${dot("c-load")}<span class="name">家庭用电</span><span class="val" data-k="ld"></span></div>
        <div class="now-row">${dot("c-batt")}<span class="name">电池 <span class="hint" data-k="battHint"></span></span><span class="val" data-k="batt"></span></div>
        <div class="now-row">${dot("c-grid")}<span class="name">电网 <span class="hint" data-k="gridHint"></span></span><span class="val" data-k="grid"></span></div>
      </div>
      <div class="chart-title"><h2>24 小时功率</h2><div class="keys"><span>${dot("c-pv")}光伏</span><span>${dot("c-load")}用电</span></div></div>
      <div class="chart" data-k="chart"></div>
      <details class="table"><summary>查看逐小时数据</summary><div data-k="table"></div></details>
    </section>`);
    const r = refs(el);
    const charts = dayCharts(r.chart, { getDay, onScrub });
    return {
      el,
      refresh() {
        const d = getDay(), s = d.summary;
        put(r.gen, s.gen.toFixed(1)); put(r.load, s.load.toFixed(1)); put(r.selfUse, pct(s.selfUse)); put(r.selfSuf, pct(s.selfSufficiency));
        charts.build();
        r.table.innerHTML = hourlyTable(d);
      },
      update(s) {
        put(r.clock, fmtTime(s.t));
        put(r.pv, `${f1(s.pv)} kW`); put(r.ld, `${f1(s.load)} kW`);
        put(r.batt, `${f1(Math.abs(s.batt))} kW`); put(r.battHint, s.mode === "charge" ? "充电中" : s.mode === "discharge" ? "放电中" : `待机 · ${pct(s.soc)}`);
        put(r.grid, `${f1(Math.abs(s.grid))} kW`); put(r.gridHint, s.grid > 0.05 ? "上网（卖电）" : s.grid < -0.05 ? "购电" : "无交换");
        charts.update(s);
      },
    };
  },

  cell({ onNoon }) {
    const max = Math.max(...LOSSES.map((l) => l.value));
    const lossDot = { thermal: "p-uv", below: "p-ir" };
    const el = h(`<section>
      <div class="eyebrow">Photovoltaic effect</div>
      <h1>阳光怎样变成电</h1>
      <p>画面是一片硅电池的剖面，约 0.15 毫米厚。上层掺磷（N 型），下层掺硼（P 型），交界处就是 PN 结。</p>
      <div class="notice" data-k="night" hidden><span>现在是夜间，没有光子射入。</span><button class="btn btn-sm btn-primary" data-k="noon">跳到正午</button></div>
      <h2>四步</h2>
      <ol class="steps">
        <li><b>光子打出电子</b>光子把能量交给硅里的电子，电子挣脱束缚，原处留下一个带正电的空穴。</li>
        <li><b>PN 结把它们分开</b>结区自带一个电场：电子被推向上面的 N 区，空穴被推向下面的 P 区。</li>
        <li><b>电子从栅线流出</b>它经外电路做功（点亮灯泡），再回到背电极与空穴会合。这就是电流。</li>
        <li><b>串起来用</b>一片只有约 0.6 V，一块组件把几十片串联，得到三四十伏的直流电。</li>
      </ol>
      <h2>图例</h2>
      <div class="keys">
        <span>${dot("p-ir")}红外光子</span><span>${dot("p-vis")}可见光子</span><span>${dot("p-uv")}蓝紫光子</span>
        <span>${dot("c-load")}电子</span><span><span class="dot ring"></span>空穴</span>
      </div>
      <h2>此刻的板子</h2>
      <div class="stats">
        ${stat("辐照度", "G", "W/m²")}${stat("板面温度", "tc", "°C")}
        ${stat("组件效率", "eff", "%", "标称 22.2 %（25 °C）")}${stat("直流输出", "dc", "kW", "28 块 · 54 m²")}
      </div>
      <p style="margin-top:10px">板子越热效率越低：每升高 1 °C 约损失 0.3 %。晴天正午板温超过 60 °C，效率会掉两个多百分点。</p>
      <h2>100 份阳光的去向</h2>
      <div class="bars">${LOSSES.map((l) => `
        <div><div class="bar-head"><span class="name">${lossDot[l.key] ? dot(lossDot[l.key]) : ""}${l.label}</span><span class="val">${l.value}%</span></div>
        <div class="bar-track"><div class="bar-fill${l.key === "out" ? " on" : ""}" style="width:${(l.value / max) * 100}%"></div></div>
        <div class="bar-note">${l.note}</div></div>`).join("")}
      </div>
      <p style="margin-top:12px">单结硅电池的理论上限约 29 %。这些是典型值，画面里能看到其中三种：红外光子直接穿过、蓝紫光子吸收时冒出一团热、个别电子没走到结区就和空穴复合。</p>
      <h2>从阳光到插座</h2>
      <dl class="facts">
        <div><dt>组件把光变成直流电</dt><dd data-k="c1"></dd></div>
        <div><dt>灰尘、失配、直流线损</dt><dd>× ${pct(SYS.dcDerate)}</dd></div>
        <div><dt>逆变器直流变交流</dt><dd>× ${(SYS.invEff * 100).toFixed(1)}%</dd></div>
        <div><dt><b>到插座的系统效率</b></dt><dd data-k="c4" style="font-weight:600"></dd></div>
      </dl>
    </section>`);
    const r = refs(el);
    r.noon.addEventListener("click", onNoon);
    return {
      el, refresh() {},
      update(s) {
        r.night.hidden = s.G > 5;
        put(r.G, String(Math.round(s.G))); put(r.tc, String(Math.round(s.tCell)));
        put(r.eff, (s.eff * 100).toFixed(1)); put(r.dc, f1(s.pvDc));
        put(r.c1, `${(s.eff * 100).toFixed(1)}%`);
        put(r.c4, `${(s.eff * SYS.dcDerate * SYS.invEff * 100).toFixed(1)}%`);
      },
    };
  },

  battery({ getDay }) {
    const el = h(`<section>
      <div class="eyebrow">Energy storage</div>
      <h1>电怎样存起来</h1>
      <p>电本身囤不住，电池把它换成化学能。画面是一只磷酸铁锂电芯的剖面：<b>锂离子待在哪一边，决定了存着多少电。</b></p>
      <h2>电量 <span class="status" style="float:right" data-k="status"></span></h2>
      <div class="stats" style="margin-top:0">
        ${stat("当前电量", "soc", "%")}${stat("存着的电", "kwh", "kWh", `容量 ${SYS.battKwh} kWh`)}
      </div>
      <div class="meter"><i data-k="bar"></i></div>
      <h2>充和放</h2>
      <ol class="steps">
        <li><b>充电</b>光伏的电把锂离子从正极「拔」出来，穿过隔膜，嵌进负极石墨的层间；电子走外电路过去会合。</li>
        <li><b>存着</b>锂离子留在负极，就像水被抽到了高处。电量越满，负极里的离子越多。</li>
        <li><b>放电</b>离子自己回到正极，电子只能绕外电路走，途中带动负载。</li>
      </ol>
      <h2>图例</h2>
      <div class="keys"><span>${dot("c-batt")}锂离子</span><span>${dot("c-load")}电子（走外电路）</span></div>
      <h2>这套电池</h2>
      <dl class="facts">
        <div><dt>容量 / 最大功率</dt><dd>${SYS.battKwh} kWh / ${SYS.battKw} kW</dd></div>
        <div><dt>往返效率</dt><dd>约 ${Math.round(SYS.battEff ** 2 * 100)}%</dd></div>
        <div><dt>放电下限</dt><dd>${pct(SYS.socMin)}</dd></div>
        <div><dt>今日充入 / 放出</dt><dd data-k="today"></dd></div>
      </dl>
      <p style="margin-top:10px">往返效率 90 % 的意思是：充进 10 度电，能放出约 9 度，其余变成热。留 10 % 不放完是为了保护电池寿命。</p>
    </section>`);
    const r = refs(el);
    return {
      el,
      refresh() { const s = getDay().summary; put(r.today, `${s.charged.toFixed(1)} / ${s.discharged.toFixed(1)} kWh`); },
      update(s) {
        put(r.soc, String(Math.round(s.soc * 100))); put(r.kwh, (s.soc * SYS.battKwh).toFixed(1));
        width(r.bar, s.soc * 100);
        const txt = s.mode === "charge" ? `充电 ${f1(s.batt)} kW` : s.mode === "discharge" ? `放电 ${f1(-s.batt)} kW` : "待机";
        if (r.status.__t !== txt) { r.status.innerHTML = `${dot(s.mode === "idle" ? "text-4" : "c-batt")}${txt}`; r.status.__t = txt; }
      },
    };
  },

  use({ getDay }) {
    const LOADS = [["ev", "电动车充电", 3.3], ["ac", "空调", 1.5], ["appl", "厨房与家电", 2], ["light", "照明", 0.6], ["base", "冰箱与待机", 0.6]];
    const el = h(`<section>
      <div class="eyebrow">Consumption</div>
      <h1>发出来的电怎么用</h1>
      <p>逆变器输出的交流电接进家里的配电箱，和电网的电混在一起用，电器分不出区别。系统按<b>光伏 → 电池 → 电网</b>的顺序供电。</p>
      <h2>此刻用的电来自 <span class="muted" style="font-weight:500;float:right" data-k="total"></span></h2>
      <div class="split"><i data-k="sPv" style="background:var(--c-pv)"></i><i data-k="sBatt" style="background:var(--c-batt)"></i><i data-k="sGrid" style="background:var(--c-grid)"></i></div>
      <div class="now" style="margin-top:8px">
        <div class="now-row">${dot("c-pv")}<span class="name">光伏直供</span><span class="val" data-k="fPv"></span></div>
        <div class="now-row">${dot("c-batt")}<span class="name">电池放电</span><span class="val" data-k="fBatt"></span></div>
        <div class="now-row">${dot("c-grid")}<span class="name">电网购电</span><span class="val" data-k="fGrid"></span></div>
      </div>
      <h2>正在用电的设备</h2>
      <div class="bars">${LOADS.map(([k, name]) => `
        <div><div class="bar-head"><span class="name">${name}</span><span class="val" data-k="v_${k}"></span></div>
        <div class="bar-track"><div class="bar-fill on" data-k="b_${k}" style="width:0"></div></div></div>`).join("")}
      </div>
      <h2>今天</h2>
      <div class="stats" style="margin-top:0">
        ${stat("自给率", "selfSuf", "", "用的电里自己发的占比")}${stat("向电网购电", "imp", "kWh")}
      </div>
      <p style="margin-top:12px">把耗电大的事挪到中午最划算：电动车在 10:30–13:30 充电，用的几乎全是屋顶上现发的电，不经过电池，也就没有充放损耗。</p>
    </section>`);
    const r = refs(el);
    return {
      el,
      refresh() { const s = getDay().summary; put(r.selfSuf, pct(s.selfSufficiency)); put(r.imp, s.imported.toFixed(1)); },
      update(s) {
        put(r.total, `共 ${f1(s.load)} kW`);
        const fPv = Math.max(0, s.load - s.fromBatt - s.fromGrid);
        for (const [k, v] of [["sPv", fPv], ["sBatt", s.fromBatt], ["sGrid", s.fromGrid]]) {
          // 三段之间各留 2px 间隙，所以按略小于 100% 的总宽分配
          const share = v / Math.max(0.01, s.load);
          width(r[k], share < 0.004 ? 0 : share * 98.5);
        }
        put(r.fPv, `${f1(fPv)} kW`); put(r.fBatt, `${f1(s.fromBatt)} kW`); put(r.fGrid, `${f1(s.fromGrid)} kW`);
        for (const [k, , max] of LOADS) { put(r[`v_${k}`], `${f1(s[k])} kW`); width(r[`b_${k}`], (s[k] / max) * 100); }
      },
    };
  },

  grid({ getDay }) {
    const W = 304, H = 172;
    const el = h(`<section>
      <div class="eyebrow">Grid connection</div>
      <h1>怎样并入电网</h1>
      <p>光伏和电池出来的是直流电，电网是 50 Hz 的交流电。逆变器负责把前者变成后者，并且<b>踩准电网的节拍</b>再接上去。</p>
      <h2>此刻 <span class="status" style="float:right" data-k="status"></span></h2>
      <div class="wave"><svg viewBox="0 0 ${W} ${H}" role="img" aria-label="直流经逆变器变为与电网同步的交流电的波形示意">
        <text x="0" y="10">① 光伏和电池送来：直流</text>
        <path data-k="w1" fill="none" stroke="var(--c-pv)" stroke-width="2"/>
        <text x="0" y="58">② 逆变器高速开关，拼出正弦的轮廓</text>
        <path data-k="w2" fill="none" stroke="var(--text-3)" stroke-width="1.25"/>
        <text x="0" y="118">③ 滤波后的输出电流，与电网电压同频同相</text>
        <path data-k="w3" fill="none" stroke="var(--c-grid)" stroke-width="1.5" stroke-dasharray="4 3"/>
        <path data-k="w4" fill="none" stroke="var(--c-load)" stroke-width="2"/>
      </svg></div>
      <div class="keys" style="margin-top:6px"><span>${dot("c-grid")}电网电压</span><span>${dot("c-load")}逆变器输出电流</span></div>
      <h2>并网五步</h2>
      <ol class="steps">
        <li><b>逆变</b>功率开关管每秒通断上万次，把直流切成宽窄不一的脉冲，滤波后就是平滑的正弦波。</li>
        <li><b>同步</b>逆变器实时跟踪电网的电压、频率、相位，三者都对上才合闸，之后一直跟着电网走。</li>
        <li><b>计量</b>双向电表分开记：卖给电网多少度，从电网买了多少度。</li>
        <li><b>升压</b>变压器把 380 V 升到 10 kV，电才能送远，给附近其他用户用。</li>
        <li><b>保护</b>电网一旦停电，逆变器必须在 2 秒内自动断开（防孤岛），避免线路带电伤到检修人员。</li>
      </ol>
      <h2>并网点</h2>
      <dl class="facts">
        <div><dt>电压 / 频率</dt><dd>${SYS.gridV} V · ${SYS.gridHz}.00 Hz</dd></div>
        <div><dt>逆变器效率</dt><dd>${(SYS.invEff * 100).toFixed(1)}%</dd></div>
        <div><dt>今日上网（卖电）</dt><dd data-k="exp"></dd></div>
        <div><dt>今日购电</dt><dd data-k="imp"></dd></div>
      </dl>
    </section>`);
    const r = refs(el);
    return {
      el,
      refresh() { const s = getDay().summary; put(r.exp, `${s.exported.toFixed(1)} kWh`); put(r.imp, `${s.imported.toFixed(1)} kWh`); },
      update(s, elapsed) {
        const txt = s.grid > 0.05 ? `上网 ${f1(s.grid)} kW` : s.grid < -0.05 ? `购电 ${f1(-s.grid)} kW` : "与电网无交换";
        if (r.status.__t !== txt) { r.status.innerHTML = `${dot(Math.abs(s.grid) > 0.05 ? "c-grid" : "text-4")}${txt}`; r.status.__t = txt; }
        const out = Math.min(1, (s.pv + s.fromBatt) / 8), on = out > 0.01;
        const ph = elapsed * 2.2, K = (Math.PI * 4) / W; // 画两个周期
        const yDc = on ? 26 : 36;
        r.w1.setAttribute("d", `M0 ${yDc}H${W}`);
        let d2 = "", d3 = "", d4 = "";
        const N = 30, pw = W / N, c2 = 84, a2 = on ? 13 : 0;
        for (let i = 0; i < N; i++) {
          const duty = 0.5 + 0.44 * Math.sin((i + 0.5) * pw * K + ph);
          const xa = i * pw, xb = xa + pw * duty;
          d2 += `${i ? "L" : "M"}${xa.toFixed(1)} ${c2 - a2}H${xb.toFixed(1)}V${c2 + a2}H${(xa + pw).toFixed(1)}`;
        }
        for (let x = 0; x <= W; x += 4) {
          const sn = Math.sin(x * K + ph);
          d3 += `${x ? "L" : "M"}${x} ${(146 - sn * 20).toFixed(1)}`;
          d4 += `${x ? "L" : "M"}${x} ${(146 - sn * 17 * out).toFixed(1)}`;
        }
        r.w2.setAttribute("d", d2); r.w3.setAttribute("d", d3); r.w4.setAttribute("d", d4);
      },
    };
  },
};

const LEGENDS = {
  macro: `<div>${dot("c-pv")}光伏（直流）</div><div>${dot("c-batt")}储能电池</div><div>${dot("c-load")}用电（交流）</div><div>${dot("c-grid")}电网</div><div class="hint">光点流向 = 电的去向，越快功率越大</div>`,
};

export function createUI({ state, getDay, on }) {
  const $ = (id) => document.getElementById(id);
  const panelEl = $("panel"), chaptersEl = $("chapters"), dockEl = $("dock"), legendEl = $("legend"), themeBtn = $("theme");

  // 章节
  chaptersEl.innerHTML = CHAPTERS.map((c) => `<button data-id="${c.id}">${c.name}</button>`).join("");
  chaptersEl.addEventListener("click", (e) => { const b = e.target.closest("button"); if (b) on.chapter(b.dataset.id); });
  document.addEventListener("click", (e) => { const t = e.target.closest(".tag[data-chapter]"); if (t) on.chapter(t.dataset.chapter); });

  // 底部控制条
  dockEl.innerHTML = `
    <button class="play" data-k="play" aria-label="播放或暂停"></button>
    <div class="clock" data-k="clock">00:00</div>
    <div class="scrub">
      <div class="scrub-track"><div class="scrub-day" style="left:${(SYS.sunrise / 24) * 100}%;width:${((SYS.sunset - SYS.sunrise) / 24) * 100}%"></div></div>
      <input type="range" min="0" max="24" step="0.01" data-k="range" aria-label="一天中的时间" />
      <div class="scrub-ticks">${[0, 6, 12, 18, 24].map((t) => `<span style="left:${(t / 24) * 100}%">${t}</span>`).join("")}</div>
    </div>
    <div class="seg" data-k="weather" role="group" aria-label="天气">${Object.entries(WEATHER).map(([k, w]) => `<button data-v="${k}">${w.label}</button>`).join("")}</div>
    <div class="seg" data-k="speed" role="group" aria-label="播放速度">${[["slow", "慢"], ["mid", "中"], ["fast", "快"]].map(([k, n]) => `<button data-v="${k}">${n}</button>`).join("")}</div>`;
  const d = refs(dockEl);
  d.play.addEventListener("click", () => on.play(!state.playing));
  d.range.addEventListener("input", () => on.time(parseFloat(d.range.value)));
  const segBind = (el, key, fn) => {
    el.addEventListener("click", (e) => { const b = e.target.closest("button"); if (b) fn(b.dataset.v); });
    return () => { for (const b of el.children) b.classList.toggle("active", b.dataset.v === state[key]); };
  };
  const syncWeather = segBind(d.weather, "weather", on.weather), syncSpeed = segBind(d.speed, "speed", on.speed);
  window.addEventListener("keydown", (e) => {
    if (e.code === "Space" && !/^(INPUT|BUTTON|SUMMARY)$/.test(document.activeElement?.tagName || "")) { e.preventDefault(); on.play(!state.playing); }
  });

  // 主题
  const syncTheme = () => { themeBtn.innerHTML = document.documentElement.dataset.theme === "dark" ? ICON.sun : ICON.moon; };
  themeBtn.addEventListener("click", () => {
    const next = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
    document.documentElement.dataset.theme = next;
    try { localStorage.setItem("theme", next); } catch {}
    syncTheme();
    on.theme(next);
  });
  syncTheme();

  const tags = $("tags");
  tags.addEventListener("click", () => {
    const hidden = $("stage").classList.toggle("hide-tags");
    tags.setAttribute("aria-pressed", String(!hidden));
    tags.title = hidden ? "显示标注和庭院能量流" : "隐藏标注和庭院能量流";
    on.overlays(!hidden);
  });

  // 面板
  const ctx = { getDay, onScrub: (t) => on.time(t), onNoon: () => on.time(12.25) };
  const panels = {};
  let active = null;
  function setChapter(id) {
    for (const b of chaptersEl.children) b.classList.toggle("active", b.dataset.id === id);
    if (!panels[id]) panels[id] = PANELS[id](ctx);
    active = panels[id];
    panelEl.replaceChildren(active.el);
    panelEl.scrollTop = 0;
    active.refresh();
    const micro = CHAPTERS.find((c) => c.id === id).micro;
    legendEl.innerHTML = LEGENDS.macro;
    legendEl.style.display = micro ? "none" : "";
  }

  let lastPlay = null, lastClock = "";
  function update(s, elapsed) {
    if (state.playing !== lastPlay) { d.play.innerHTML = state.playing ? ICON.pause : ICON.play; lastPlay = state.playing; }
    const c = fmtTime(s.t);
    if (c !== lastClock) { d.clock.textContent = c; lastClock = c; if (document.activeElement !== d.range || state.playing) d.range.value = String(((s.t % 24) + 24) % 24); }
    active?.update(s, elapsed);
  }

  /** 面板与控制条占掉的屏幕，交给镜头去让位 */
  function insets() {
    const p = panelEl.getBoundingClientRect(), k = dockEl.getBoundingClientRect(), w = window.innerWidth, hgt = window.innerHeight;
    if (w <= 860) return { top: 110, bottom: hgt - p.top };
    return { right: w - p.left, top: 60, bottom: hgt - k.top };
  }

  return {
    setChapter, update, insets,
    refreshDay() { active?.refresh(); },
    syncControls() { syncWeather(); syncSpeed(); },
  };
}
