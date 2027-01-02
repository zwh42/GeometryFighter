# 新星裂隙的像素原稿

[Wet Pixels 0.2.0](https://github.com/DeadInternetStudios/wet-pixels/tree/68471a99ae86a81ebef5d671bae8ee5d6cd2933c) 用来画图和导出帧。游戏读入随源代码保存的图集。日常构建只需使用项目现有工具，重画时才用 Python。游戏仍然只有「首领远征」。

全部场景、改装界面和导弹使用像素画，重点表现弹药受光、投影和爆炸。实现中的取舍记录在 [DESIGN.md 第 19 节](../../DESIGN.md#19-全场景像素改造--2027-01-01)，弹色、聚焦和清弹见[弹幕与操控](../../docs/endless.md#弹幕与操控)。

## 复现导出

以下命令在工程根目录执行。验证环境使用 Python 3.14.6 和 Pillow 12.3.0。给临时的校样留一个新目录，避免旧的单帧混进检查结果。

```sh
work=$(mktemp -d)
git clone --filter=blob:none --sparse https://github.com/DeadInternetStudios/wet-pixels.git "$work/wet-pixels"
git -C "$work/wet-pixels" sparse-checkout set skills/pixel
git -C "$work/wet-pixels" checkout --detach 68471a99ae86a81ebef5d671bae8ee5d6cd2933c
export PYTHONPATH="$work/wet-pixels/skills/pixel/scripts${PYTHONPATH:+:$PYTHONPATH}"
python3 -B -m wet_pixels --version
python3 -B scripts/pixel/bake.py --check --proof "$work/sheets"
node scripts/aircraft/bake.js --check
node --test tests/aircraft.test.js tests/visual-era.test.js tests/gl-surface.test.js
```

修改原稿后，先运行 `python3 -B scripts/pixel/bake.py`，再运行 `node scripts/aircraft/bake.js`。提交对应的原稿、[图块数据](../../art/pixel/plates.json)、[索引 PNG](../../art/skies) 和 [内嵌图集](../../assets/scripts/aircraft-data.ts)。别手改导出的像素或图集坐标。

## 画法与定位

用 [十八个星区](../../docs/screenshots/pixel/sectors.webp) 查看各区飞行时的比例和对比度。用 [机库与战斗光影](../../docs/screenshots/pixel/refit-and-lighting.webp) 对照导弹、火箭、局部光和解体时序。两张图都来自游戏的 WebGL 画面与原生图块。逐点比色请使用上一步导出的无损 PNG，文档中的 WebP 仅供目视参考。

以左上角为原点，机头朝上。坐标均为原图像素。图块用零值表示透明，描线用接近黑色的蓝紫色。先在原尺寸检查轮廓，再按整数倍放大。高亮收在金属边、喷口和受光面，暗部留给机翼接缝。敌方危险弹体保留红色和深色轮廓。

| 原稿 | 素材和尺寸 | 定位与时间 |
| --- | --- | --- |
| [armory.py](armory.py) | 我方导弹和追击火箭 11 × 21，曳光弹 7 × 15，另有六种敌弹、七种特殊弹、子机与分晶 | 导弹中心 (5, 10)。每个星区的静态弹体按编号选取。喷焰 7 × 12，顶端 (3, 0) 贴喷口，4 帧各 70 毫秒。可吸收的琥珀弹用四角星，蓝弹用开口圆环。 |
| [pyro.py](pyro.py) | 枪口焰 13 × 17，命中 21 × 21，爆炸 41 × 41，衰减光斑 39 × 39 | 枪口 (6, 12)，3 帧各 29 毫秒。命中与爆心居中，分别为 5 帧各 30 毫秒和 10 帧各 48 毫秒。游戏端按战斗时间播放一次。 |
| [dock.py](dock.py)、[insignia.py](insignia.py)、[splash.py](splash.py) | 停机台 180 × 144，检修台 180 × 118，检修机器人 19 × 18，部件与核心，出击封面 154 × 92 | 上下布景分别贴底边和顶边。机器人脚下 (9, 17)，4 帧各 160 毫秒。机体预览复用本局装备。 |
| [orbit.py](orbit.py)、[yard.py](yard.py)、[marks.py](marks.py) | 月面、城市、行星环、机库、电路、塔楼、灯塔与纸飞机 | 地标与机群共用一张图集。海港和纸面卷轴在图集里额外保留首尾采样行。 |
| [landscape.py](landscape.py) | 十幅 424 行的独立调色底图 | 从 [JPEG 原稿](../../art/skies) 提取色阶并补画地标。调整日光、灯火或熔岩位置时，同步核对 [scenery.ts](../../assets/scripts/scenery.ts) 的原图坐标。 |

校样目录中的 `actor.json` 记录帧矩形、锚点和持续时间。`bake.py` 逐帧对照原稿后写入图块。动态图块的播放方式由 [pyrotechnics.ts](../../assets/scripts/pyrotechnics.ts) 和 [aircraft.ts](../../assets/scripts/aircraft.ts) 决定。不要让导出器改动挂点、碰撞中心或随机序列。

## 光照和复核

1. 用相同的战斗种子、帧、镜头和界面配色比较光照。核对爆心附近一侧的机翼变亮，另一侧的暗线和折翼接缝仍可见。左右两侧交替爆炸时，检查海面机影和导弹投影随之偏转，导弹自己的喷口不能移动影子。红色敌弹必须盖在我方弹体和火团前面。
2. 在霓虹网格、节拍星尘、赤翼海港和纸上空战分别检查高低画质。观察枪焰、命中、首领解体和余烬。四次余爆在主爆后 58、92、128、164 毫秒触发，最后一次在换景前结束。暂停时火团不前进。
3. 用 `node scripts/benchmark-visual-eras.js` 查看 18 个星区的标准与密集交战。另跑 `--direct` 和 `--fallback`。基准里的 `vertices` 已包含机群，测的是 CPU 提交开销，手机帧率需要真机复核。
4. 对照高屏和短屏，检查首次改装、后续改装、航线、核心及重抽的文字和点击区域。正式版本与演示共用画面，演示不得写入正式成绩。

## 字库

中文字体来自 [缝合像素 2026.11.10](https://github.com/TakWolf/fusion-pixel-font/releases/tag/2026.11.10) 的 12 点等宽简体版本。重建需要 FontTools 和 Brotli。下载该版等宽 12 点 TTF WOFF2 压缩包，保留 ZIP 格式，运行下列命令。

```sh
python3 -B scripts/pixel/font.py /path/to/fusion-pixel-font-12px-monospaced-ttf.woff2-v2026.11.10.zip
```

战场浮字从同一份字库提取 12 × 12 点阵，合并每行连续的亮点后绘制。完整重建也会生成 [popup-data.ts](../../assets/scripts/popup-data.ts)。新增浮字时同步修改 `font.py` 的 `CAPTIONS` 和浮字测试。已有字库覆盖新字时可单独执行 `python3 -B scripts/pixel/font.py --popups`，用 `--check-popups` 核对。

脚本检查压缩包摘要，用原中文字库和游戏文本确定字符范围，导出 Nova Pixel SC 与[随附许可证](../../fonts/OFL-NovaPixelSC.txt)。修改中文文案后需复查缺字。
