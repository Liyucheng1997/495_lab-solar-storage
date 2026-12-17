// 打印三种天气下的全天汇总，用来核对模拟是否合理：npm run sim
import { simulateDay, sampleDay, WEATHER, SYS } from "../src/sim.js";

for (const key of Object.keys(WEATHER)) {
  const d = simulateDay(key);
  const s = d.summary;
  const f = (x) => x.toFixed(1).padStart(6);
  console.log(`\n${WEATHER[key].label}  发电 ${f(s.gen)} kWh  用电 ${f(s.load)}  上网 ${f(s.exported)}  购电 ${f(s.imported)}  充 ${f(s.charged)}  放 ${f(s.discharged)}`);
  console.log(`    自发自用率 ${(s.selfUse * 100).toFixed(0)}%  自给率 ${(s.selfSufficiency * 100).toFixed(0)}%  峰值光伏 ${s.peakPv.toFixed(2)} kW  入射光能 ${s.sunKwh.toFixed(0)} kWh`);
  // 能量守恒：发电 + 购电 + 放电 = 用电 + 上网 + 充电
  const bal = s.gen + s.imported + s.discharged - (s.load + s.exported + s.charged);
  console.log(`    能量平衡误差 ${bal.toFixed(4)} kWh   0 点电量 ${(d.soc[0] * 100).toFixed(0)}%  24 点电量 ${(d.soc[1439] * 100).toFixed(0)}%`);
  for (const t of [3, 8, 12, 16, 20]) {
    const p = sampleDay(d, t);
    console.log(`    ${String(t).padStart(2)}h  光伏 ${f(p.pv)}  负载 ${f(p.load)}  电池 ${f(p.batt)}  电网 ${f(p.grid)}  电量 ${(p.soc * 100).toFixed(0)}%  电池温度 ${p.tCell.toFixed(0)}°C  效率 ${(p.eff * 100).toFixed(1)}%`);
  }
}
console.log(`\n往返效率 ${(SYS.battEff ** 2 * 100).toFixed(0)}%`);
