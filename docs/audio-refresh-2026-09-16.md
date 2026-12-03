# 几何空战 2.0.1 音频制作记录

本轮按 [音乐生成提示词](music-generation-prompts.md) 的 8 组原文在 Suno v6 Advanced 创建纯音乐，歌词留空并填写统一排除项。每组产生两个候选；首组在真人验证恢复时额外产生两个候选，全部保留。本轮选用下表候选，原始 WAV 和全部候选链接保存在 `.task-evidence/audio-refresh-2026-09-16/`。

## 背景音乐

使用已登录的 Suno Pro 账号，通过官方 **Unlock & Download** 下载 8 首 WAV，未直接取流媒体 URL 替代下载解锁。下载时订阅有效。[Suno 官方说明](https://help.suno.com/en/articles/9601665) 允许订阅期内下载的歌曲用于包括游戏在内的商业项目。

母带为 Suno 提供的 48 kHz、16-bit、双声道 WAV。发布文件通过两遍 loudnorm 处理，编码为 44.1 kHz、双声道、128 kbps MP3，移除标签元数据；母带不进入小游戏包。保留原有 5 曲，曲库总数为 13。

| 文件 | 时长（秒） | 字节数 | LUFS | 真峰值 dBTP | Suno 来源 |
| --- | ---: | ---: | ---: | ---: | --- |
| violet-orbit.mp3 | 150.00 | 2,401,242 | -15.44 | -4.56 | [候选 1](https://suno.com/song/850dd591-a8a1-4439-b9d1-bf26e46bcf8b) |
| phosphor-pulse.mp3 | 149.60 | 2,394,557 | -15.42 | -3.69 | [候选 1](https://suno.com/song/3e39e207-5f1c-4554-81b8-c6b3ddee7c2a) |
| amber-vector.mp3 | 160.76 | 2,573,441 | -15.42 | -3.70 | [候选 1](https://suno.com/song/98a24d64-3e72-42cb-8012-ddb045ea5c57) |
| emerald-current.mp3 | 149.96 | 2,400,409 | -15.44 | -4.60 | [候选 1](https://suno.com/song/ab14b936-0a31-4779-9a07-a7d804f3d451) |
| magenta-reactor.mp3 | 139.60 | 2,234,897 | -15.42 | -4.71 | [候选 1](https://suno.com/song/f80739f4-ed6b-4afd-ae2d-2d5e5a799224) |
| cyan-phase-shift.mp3 | 149.20 | 2,388,289 | -15.40 | -3.18 | [候选 1](https://suno.com/song/a5ac911e-6bf3-4be4-83e2-4321d3e01eff) |
| pixel-surge.mp3 | 145.56 | 2,330,188 | -15.41 | -3.94 | [候选 1](https://suno.com/song/5559d309-4fd1-4757-8445-99a69891ba49) |
| nebula-pursuit.mp3 | 159.68 | 2,555,889 | -15.42 | -4.76 | [候选 1](https://suno.com/song/d9033941-6ece-4483-88cd-647b17a29e59) |

所有 8 个文件完整解码成功，未检测到低于 −50 dB、持续至少 2 秒的静音。上述是机器测量，不能证明没有人声、拟人合成器或听觉疲劳；本轮没有手机外放、耳机及全部候选逐曲主观试听的验收结论。候选原始链接保留，便于后续试听比较。

曲库在整曲自然结束后随机换曲，避免紧邻重复，不根据敌群或波次切换风格。本轮修复原有提前约 0.2 秒轮换的问题：支持 onEnded 时以真实结束事件换曲，不支持时等完整时长后再兜底。节拍以现有分析器的实际结果为准；不可靠曲目保持正常播放，并使用常规刷怪节奏。

## 战斗音效

来源为 [Kenney Sci-Fi Sounds](https://kenney.nl/assets/sci-fi-sounds)，许可证 [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/)。搜索比较后选择同一套科幻音效，保证风格一致和可发布的授权。原始文件及许可证在 `assets/audio/combat/`：

- 射击：`laserSmall_002.ogg`，截取并处理为约 180 ms 的短激光声。
- 敌机爆炸：`explosionCrunch_000.ogg`，处理为约 440 ms 的短爆炸声。

运行时使用嵌入的 22,050 Hz 单声道 PCM16 采样，避免每次射击网络加载或重复解码。射击增益为 0.055，爆炸按规模为 0.085 / 0.095 / 0.105；背景音乐音量为 0.24。保留已有缓存、并发限制和节流机制。处理参数、SHA-256 与音频统计见 `assets/audio/combat/processing.json`。

## 包体和验证

构建脚本会按 [微信官方分包限制](https://developers.weixin.qq.com/minigame/dev/guide/base-ability/subPackage/useSubPackage.html) 检查主包不超过 4 MiB、全包不超过 30 MiB。2.0.1 本地构建主包 2,445,054 字节、音乐分包 26,310,739 字节、总包 28,755,793 字节，距 30 MiB 上限还有 2,701,487 字节。228 项回归测试、JavaScript/TypeScript 检查通过。微信播放与提审结果记录于本轮发布回执。

浏览器新音效验证记录：`.task-evidence/audio-refresh-2026-09-16/browser-audio-qa-report.md`。微信 SFX 验证记录：`.task-evidence/audio-refresh-2026-09-16/wechat-qa-sfx-report.md`。原生拖动工具未送出 touchMove，因此微信持续战斗使用明确标注的受控触摸输入；不把受控验证当作真实手指拖动或手机主观试听。
