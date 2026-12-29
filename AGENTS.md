# 新星裂隙 · 项目约束

- 游戏唯一可玩的模式是「首领远征」，内部标识为 `expedition`。除非用户明确变更该约束，不新增或恢复平行模式。
- 首页、键盘与触控开局、网页试玩、微信入口、好友挑战、再战、成绩和排行榜均使用同一套远征规则。机架、核心、进化、航线和挑战属于局内选择，不提供独立入口、独立榜单或隐藏模式开关。
- 历史存档可以保留或兼容读取，不能通过旧参数启动另一套规则。演示和测试场景不得计入正式成绩。
- 变更玩法时同步维护玩法说明、单模式回归和可复现的节奏测试。保留竖屏单手可完成的操作。

## Design decision log / 审美与设计决策记录

while implementing this, keep a running list of the taste and design decisions you run into that weren't in my prompt. Output them for me at the end, along with the other options you considered for each one.

For each consequential discretionary decision, record the decision, the alternatives actually considered, the chosen option, the reason and its trade-offs. Maintain the running list in an existing project design/decision record when appropriate; otherwise keep it with the current task and include it in the final handoff. Do not invent options that were not considered, or create redundant records. If no such decisions were made, say so.

## 任务复盘与改进建议 / Task retrospective

每次完成已授权的任务后，执行以下复盘。最后一条约束适用于复盘发现的额外改进建议，不撤销原任务已明确授予的实施范围。今后新建或接手个人项目并获准维护其项目约束时，将本节一并纳入约束文件，已存在则不重复。

请回顾本次任务的执行过程：
1. 哪些步骤花了不必要的时间？
2. 缺少哪些信息或文档，导致你反复搜索？
3. 加载的上下文中，哪些实际上没有用到？
4. 哪些重复操作可以改成脚本或自动化工具？
5. 是否发现了与本次任务无关、但值得修复的问题？

请列出具体问题、相关证据和改进建议，并按优先级排序。如果没有发现问题，直接说明即可，不必强行提建议。

本次只提交建议，未经我同意，不要修改任何代码、开发环境或项目配置。
