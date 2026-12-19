# 光伏庭院模型

用 Blender 5.0.1 打开 [SolarGarden.blend](SolarGarden.blend)，在右上角场景选择器切换庭院、晶硅电池片和磷酸铁锂电芯。相机及灯光已设置，可按 F12 渲染。材质贴图和 HDR 天空均已打包。使用材质预览或渲染模式查看树叶的透明轮廓。

庭院有三台相机。默认使用 [Overview 鸟瞰](Garden.png)，另有 [Approach 住宅入口](Approach.png) 和 [Modules 光伏近景](Modules.png)。在大纲视图的 Studio 集合里选中相机，按 Ctrl + 数字键盘 0 切换活动相机。

| Blender 场景 | 网页模型 | 对应章节 |
| --- | --- | --- |
| [01 Solar Garden](Garden.png) | garden.glb | 全景、用电、并网 |
| [02 Silicon cell](02%20Silicon%20cell.png) | cell.glb | 光电转换 |
| [03 LFP battery](03%20LFP%20battery.png) | battery.glb | 储能 |

模型按教学演示布局。庭院以米为单位，两个剖面为放大示意。Blender 中的粒子和外电路展示一个静态时刻，网页由 Three.js 结合 `src/sim.js` 实时驱动。

## 查看交互效果

项目根目录执行 `npm ci` 和 `npm run dev`。网页支持拖动旋转、滚轮缩放、右键平移。右上角眼睛按钮控制标签和庭院能量流。网页用合并实例渲染树木，临近镜头且遮挡主体的树会暂时隐藏。独立草叶仅在 Blender 中生成。构建网页只需 `npm run build`，无需运行 Blender。

## 从脚本重新生成

项目使用 Node.js、项目内的 gltfpack 和 Blender 后台模式。先执行 `npm ci`，再在项目根目录运行以下 PowerShell 命令。脚本会覆盖本目录中的同名模型和指定的渲染图。手动修改过的 Blender 文件请先另存。

```powershell
& "D:\Blender\blender.exe" -b --factory-startup --python-exit-code 1 -P scripts/build_site.py -- --render --views --sections
```

省略 `--render --views --sections` 可只生成模型。脚本使用网页坐标顺序（东、高、南），通过 `xyz()` 转换为 Blender 的 Z 轴向上坐标，导出时回到 glTF 的 Y 轴向上坐标。

从 Blender 手动导出时，庭院排除 Studio 集合，剖面排除名称含竖线的电路集合，避免与网页的动态对象重叠。保留物体坐标、空物体、材质名称和顶点颜色。网页通过 `Module_*` 的位置及旋转确定 28 块组件的受光面，通过 `Pole*_1` 和 `Transformer1` 确定电流路径。指示灯使用 `Inverter`、`Charger`、`SOC0` 到 `SOC4`，夜间照明使用 `Windows` 和 `Lantern`。移动设备后也要核对 `src/three/world.js` 里的地面电流路径和标签坐标。

## 纹理来源

[Poly Haven 的 CC0 授权说明](https://polyhaven.com/license)适用于以下素材。下载的原始贴图位于 `surfaces/`，网页端的 GLB 使用压缩纹理，天空单独载入。

- 地面采用 [Grass Ground](https://polyhaven.com/a/grass_ground)、[Gravel Floor 03](https://polyhaven.com/a/gravel_floor_03)、[Asphalt 03](https://polyhaven.com/a/asphalt_03) 和 [Brushed Concrete 03](https://polyhaven.com/a/brushed_concrete_03)。
- 建筑采用 [Oak Wood Planks](https://polyhaven.com/a/oak_wood_planks) 和 [White Plaster 02](https://polyhaven.com/a/white_plaster_02)。
- 程序生成的枝干搭配 [Jacaranda Tree](https://polyhaven.com/a/jacaranda_tree)、[Fir Tree 01](https://polyhaven.com/a/fir_tree_01) 和 [Shrub 02](https://polyhaven.com/a/shrub_02) 的枝叶贴图及透明度遮罩。
- 天空使用 [Kloofendal 48d Partly Cloudy (Pure Sky)](https://polyhaven.com/a/kloofendal_48d_partly_cloudy_puresky) 的 1K HDR 文件。
