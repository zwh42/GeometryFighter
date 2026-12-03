# 2.0.1 音频更新提审记录

当前状态：音频验证完成。用户随后追加耐久成长与重甲敌机需求，待确认的 2.0.1 上传已取消；改由合并版本 2.0.2 继续验证和提审。2.0.1 未上传、未提审。

## 已完成

- 按 `docs/music-generation-prompts.md` 的 8 组原文在 Suno v6 生成候选，并通过 Pro 账号官方 Unlock & Download 下载 8 首 WAV；已导出 128 kbps MP3，曲库由 5 首扩充到 13 首。
- 射击和敌机爆炸替换为 Kenney Sci-Fi Sounds 的 CC0 采样，降低音效增益；保留缓存和节流。
- 修复提前 0.2 秒截断曲尾的问题，支持 onEnded 的环境等待真实结束后换曲。
- 228/228 测试通过；17 个 JavaScript 文件语法检查与 TypeScript 检查通过。
- 本地构建：主包 2,445,054 字节，音乐分包 26,310,739 字节，总包 28,755,793 字节，满足主包 4 MiB、总包 30 MiB 限制。
- 微信实际播放器加载全部 8 首新曲；Magenta 自然播放 139.601 秒后收到真实 ended 并换到 Gravity Coin；暂停、原生后台/前台及恢复通过。

## 产物与证据

- 构建目录：`build/wechat-2-0-1`。
- game.js SHA-256：`88b521631be253c4d6008ca6bffae65f501c8d86c4a90db30a4aba5e33c9f2b0`。
- [音频制作记录](../../audio-refresh-2026-09-16.md)。
- [审核说明](audio-review-2026-09-16.md)。
- [最终微信 QA 报告](../../../.task-evidence/audio-refresh-2026-09-16/wechat-qa-final-bgm-report.md)。
- 构建清单与回归日志：`.task-evidence/audio-refresh-2026-09-16/`。

## 上传请求已被合并版本取代

旧 2.0.1 待确认请求由本任务取消，官方 polling_task_result 返回 cancelled。用户的提交审核目标继续有效，后续上传包含新增玩法的 2.0.2，不重复发起旧构建上传。后台旧 2.0.0 仍为审核通过待发布，本任务没有发布旧版。

## 验证范围

本轮没有手机外放、耳机及全部候选逐曲主观试听的验收结论。微信工具仍有 SDK 启动 jsbridge 告警，实际新曲加载、自然结束与前后台流程没有音频 onError。测试用观测器已清除，源构建哈希未改变。
