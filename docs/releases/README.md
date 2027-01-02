# 新星裂隙 · 多平台发布清单

从工程根目录运行。预检使用支持 TypeScript 类型擦除的 Node.js 和 Python 3.9+ 标准库。它读取已有产物，不执行包内代码，不自动构建、登录、上传、投稿或清理。默认只向终端输出。只有传入 `--report` 才会写文件。

## 选择本次目标

```sh
npm run release:preflight -- --list
npm run release:preflight
npm run release:preflight -- --local
npm run release:preflight -- --only wechat,taptap,xhs
npm run release:preflight -- --dist build/distribution-20261231 --only bilibili,netease,itch,play,crazygames,youtube
```

- 不加参数时列出十个渠道的实际结果。工程包按当前版本定位，发行包只自动选择 `build/` 下唯一的 `distribution-*` 目录。遇到多个批次必须指定 `--dist`。没有发行批次时 itch.io 使用本地中文包，其余缺包的可检渠道报告失败。
- `--build-dir PATH` 指定另一套构建根目录。`--dist PATH` 指向含各编号子目录的发行资料目录，和构建根目录可分开指定。`--only` 只检查本次列出的目标。
- `--local` 只查四个有工程构建命令的产物，忽略发行批次。可结合 `--only`，例如 `--local --only itch`。构建命令会更新各自的输出目录，需要重新出包时再单独运行。
- `--artifact ID=PATH` 直接指定单个目录或 ZIP，可重复。该参数自己确定目标，不与 `--only` 或 `--local` 混用。单包检查不会隐式套用其他发行记录。加 `--dist` 后才比对对应发行批次。抖音小站保留专用流程。

## 留存这一批的报告

```sh
npm run release:preflight -- --report "build/preflight/$(date +%Y%m%d-%H%M%S)"
npm run --silent release:preflight -- --only wechat,xhs --json
npm run release:preflight -- --artifact itch=build/itch/nova-breach-html5.zip --strict
```

`checklist.md` 用于勾选实测、账号和发布回执，`preflight.json` 供程序读取。报告包含批次时间、版本、路径、大小、SHA-256、较大文件、限额、剩余空间及待办。硬性检查失败也会生成报告。使用新的本地报告目录，避免覆盖人工填写的信息。渠道包和上架资料中不要混入报告。

| 退出码 | 含义 |
|---|---|
| 0 | 至少检查一个包，所有可检目标均无硬错误。普通模式下仍可有提醒和待专用流程的渠道 |
| 1 | 缺包、入口错误、文件损坏、超限、记录不符，或只选择了不可自动检查的渠道。`--strict` 也会把提醒和人工待办算入失败 |
| 2 | 参数错误、项目输入不可用、批次不唯一或输出冲突。没有覆盖原报告 |

## 渠道对照

[统一规则表](../../scripts/release/platforms.json)维护目标路径、入口、额度、上架材料名和人工步骤。[构建输入](../../scripts/release/inputs.js)直接读取项目的玩法、版本、字体、场景和配乐清单。微信及小红书构建时使用同一套额度。表中 MB 按 1,000,000 字节计，MiB 按 1,048,576 字节计。入口层级、素材名与文件集合有本项目的额外约定。账号额度和平台审核以提交时的后台为准。

| 编号 | 文件来源与入口 | 关键检查及后续动作 |
|---|---|---|
| `wechat` | `npm run build:wechat`，`build/wechat-版本/`，入口 `game.js` | [微信分包](https://developers.weixin.qq.com/minigame/dev/guide/base-ability/subPackage/useSubPackage.html)按项目现有主包 4 MiB、总包 30 MiB 检查。仅扣除 `music/`，开放数据域计入主包。核对项目 AppID、竖屏和分享素材 |
| `taptap` | `npm run build:taptap`，`build/taptap/nova-rift-版本.zip` | [国内 H5](https://developer.taptap.cn/minigameapidoc/dev/engine/h5-adaptation/)要求本工程包只有 `html5/` 一个顶层目录。核对实际包位、扫码体验和额度 |
| `xhs` | `npm run build:xhs`，`build/xhs/nova-rift-xhs-版本.zip`，根目录 `index.html` | 依项目现行规则检查 ZIP ≤ 10 MB，四首配乐、WOFF、许可和受限 API。对照 [小红书后台](https://creator.xiaohongshu.com/new/red-app) 与 `XHS_RELEASE` 的独立版本和赞赏开关 |
| `bilibili` | 01 B 站 Toy，根目录 `index.html` | [官方工具](https://github.com/bilibili/toy/blob/main/skills/toy/SKILL.md)的入口上限为 1 MiB。本项目另核实每个资源名中的 SHA-256 前 12 位，发布前做官方预检和站内预览 |
| `netease` | 02 网易神游，根目录 `index.html` | 中文静态包及封面备选。到[上传入口](https://game.virtualoverapp.com/home)复核账号与文件限制 |
| `itch` | 03 双语包，或 `npm run build:itch` 的 `build/itch/nova-breach-html5.zip`，根目录 `index.html` | [官方 ZIP 规则](https://itch.io/docs/creators/html5)为展开 ≤ 500 MB、单文件 ≤ 200 MB、至多 1,000 个文件、路径 ≤ 240 字符。核对语言、主邮箱、现有草稿与浏览器运行选项 |
| `douyin` | 04 抖音小站，专用流程 | [抖音小站](https://creator.douyin.com/doubridge)需本人授权、资格核验与互动内容转换。仅有文案、选图或普通 H5 ZIP 均不会标成包体通过 |
| `play` | 05 TapTap Play，根目录 `index.html` 和 `game.json` | [标准额度](https://play.taptap.com/create/reference.md#what-a-game-is)按 32 MiB、500 个文件、单文件 8 MiB、路径 160 字符检查。分阶段加载时 `packs/` 外 ≤ 3 MiB，封面 ≤ 300 KiB。官方工具另测实际首屏、接手和静音 |
| `crazygames` | 06 CrazyGames，英文根入口 | [无 SDK 的 Basic Launch](https://docs.crazygames.com/requirements/technical/)按解压总量 ≤ 50 MB 和最多 1,500 文件检查。20 MB 是移动首页目标。另核对[三张封面和两条预览](https://docs.crazygames.com/requirements/game-covers/) |
| `youtube` | 07 YouTube Playables，英文根入口 | [默认限制](https://developers.google.com/youtube/gaming/playables/certification/requirements_stability)为总量 < 250 MiB、单文件 < 30 MiB，单文件 < 512 KiB 属建议。仅放行官方 SDK。获邀后实测到 `gameReady` 的初始下载和云存档 |

## 发布与回滚

- [ ] 锁定渠道、版本、构建号、源代码快照、上一可用版本与回滚材料。先跑 `npm run check`、`npm test` 和 `npm run test:release`。在报告中记录实际检查的包，避免把整个资料归档当成游戏 ZIP。
- [ ] 逐项判断警告。达到额度的 90% 会提示。超限先查最大文件。负余量为需要减少的最少字节或条目数。微信目录指纹是按路径排序后的 `SHA-256  相对路径` 逐行拼接、每行以 LF 结束并再次计算 SHA-256。ZIP 指纹直接按归档字节计算。
- [ ] 发行目录如有 `原画与记录/校验/source.json` 和 `packages.json`，比对版本、相对路径、模式、哈希、文件数及体积。存在 `SHA256SUMS.txt` 时复核所选产物及列入规则的外部资料。缺少材料会提醒。文件未改动不代表具备使用权，仍需核对素材许可证、AI 披露、年龄、隐私、地区、定价与客服。
- [ ] 真机检查竖屏单手启动、首领远征、切后台、音频、改装、选航线、成绩和再战。验证演示与测试不进个人成绩。静态检查不执行游戏，不能代替单模式回归、首屏测量、平台自检或审核。
- [ ] 后台逐个核实账号、已有条目和授权，填写提交版本、构建号、平台接收回执、审核结论、公开链接与未登录试玩结果。异常时暂停扩大发布，依据该平台允许的回退方式恢复上一可用构建并复测。
- [ ] 全部目标确认接收对应版本和构建号后，按工程约束自动清理本项目可再生成的旧产物及已用完的临时文件。保留签名、未备份归档和符号、回滚与审计材料、源码和受控文件。跳过共享缓存、归属不明及仍在使用的产物，复查并报告释放空间。尚未上传、上传失败或缺回执时不清理。

## 维护与测试

新增或调整渠道时先改规则表，再按需补充[包内检查](../../scripts/release/packages.py)与[回归样例](../../tests/release_preflight_test.py)。本工具仅面向本项目的发布目录与 Store/Deflate ZIP，拒绝路径穿越、符号链接、重名、非运行时文件和未列入项目的额外资源。每包的本地扫描保护上限为 1 GiB、10,000 条目、64 MiB 文本，独立于平台限额。平台未公布或需登录才能确认的限制留在人工清单里。预检不会为不同版本自动修改目录、重新打包或绕过平台工具。
