# GeometryFighter 好友排行榜调研

2026-12-07 · 产品与技术方案

2026-12-09 复验已覆盖默认构筑模式、真实微信接口错误码和本地双账号回归。当前阻断与真机验收步骤见[好友榜复验记录](research/wechat-friend-leaderboard-validation-2026-12-09.md)。

## 建议

先上线可靠的**远征好友历史榜**。每个玩家只展示同一计分规则下的一条最高分。首页可主动查榜，结算页优先显示「本局得分」「你的好友名次」「再拿多少分能超过下一位」，并保留「再来一局」和「发起挑战」。只在好友成绩可用时展示追分目标。没有同玩好友上榜时，显示个人纪录和邀请入口。

项目已经有微信好友榜、局内追分条和分享卡。首期最值得做的是保证好友互相看得到、刷新后分数和名次可信、看榜后能马上开下一局。周榜留作独立实验，等真实好友榜有足够多人参与后，再试每周更新的共同路线。

## 证据与产品案例

| 证据 | 对 GeometryFighter 的含义 |
| --- | --- |
| Bowey 等在 155 人参与的三消游戏实验中操纵榜位。较有利的榜位改善了胜任感和享受度等短期体验，展示分数强化了部分效果。Velez 等随机分配无排行榜、靠前和靠后榜位，靠前带来的胜任感和关联感提升与更高享受度有关，靠后未出现对称的负效应。两项实验测量的是当次体验。 [Bowey 等，CHI PLAY 2015](https://www.researchgate.net/publication/282778347_Manipulating_Leaderboards_to_Induce_Player_Experience) · [Velez 等，2018](https://gwern.net/doc/psychology/2018-velez.pdf) | 同时显示分数和名次，提供下一位可追赶对象。榜首、榜中和榜尾的体验分别观察。 |
| Bai 与 Hew 的在线课程研究中，相邻名次组的参与和表现优于完整排名组。Mekler 等的图片标注实验中，排行榜提升了短期产出数量，内在动机和胜任感没有显著变化。两个任务均与街机游戏有差异。 [Bai 与 Hew，2025](https://hub.hku.hk/handle/10722/368255) · [Mekler 等，2017](https://edoc.unibas.ch/44253/1/diss_emekler_ub_noCV.pdf#page=70) | 「显示附近好友」值得与现有榜首列表直接比较。同场重开、隔日回玩和长期留存需要各自测量。 |
| Park 等分析一款多人在线游戏的 51,104 名玩家日志。社交因素对最高等级玩家的留存预测更强，前期成就因素更重要。这是观察性结果。 [Park 等，2017](https://arxiv.org/abs/1702.08005) | 个人纪录继续服务新人和好友少的玩家。可用同玩人数适合做覆盖诊断。 |
| Apple Game Center 将历史榜和定期重置榜并存，支持好友范围。Spelunky 的 Daily Challenge 让所有人挑战同一关卡。Trackmania 的俱乐部榜支持同一赛道，Weekly Shorts 固定周期更新赛道和排名。官方产品资料描述的是机制。 [Apple Game Center](https://developer.apple.com/documentation/gamekit/encourage-progress-and-competition-with-leaderboards) · [Spelunky Daily Challenge](https://spelunkyworld.com/dailychallenge/) · [Trackmania 俱乐部榜](https://doc.trackmania.com/club/activities/rankings/) · [Trackmania Weekly Shorts](https://www.trackmania.com/index.php/news/8431) | 历史荣誉和周期挑战可以共存。周期榜更适合比较同条件的成绩，历史榜可继续承载随机远征的玩法。 |

现有公开证据支持试验「熟人分数 + 可追赶目标」的设计。对微信单机街机射击游戏，好友榜对 D1、D7 的效果仍需上线数据验证。竞品机制本身无法提供 GeometryFighter 的留存提升幅度。

## 当前实现与优先级

| 优先级 | 当前行为 | 建议改动 |
| --- | --- | --- |
| P0 云分只增 | `SocialLink` 只记当前进程内的已知最高分和待写入队列。开局补传本机最高，局中约每 15 秒也可能写入，切后台和结算另外提交。使用覆盖式存储桩复现了已有云分 30,000、新会话首次提交 10,000 后云值变成 10,000。 [social.ts](../assets/scripts/social.ts#L94) · [game-app.ts](../assets/scripts/game-app.ts#L752) · [局中发布](../assets/scripts/game-app.ts#L990) | 新成绩只在正式结算时入榜。由开放数据域读取本人云分后比较并发布，失败时保留待同步最高分。按同一规则显式迁移符合条件的旧分。 |
| P0 本人识别 | 榜单依靠本机生成的 `viewer` 识别自己。跨设备、清缓存或旧记录缺字段时，无法依赖该标记。渲染层亦假定本人会随好友列表一起返回，真机覆盖仍待验证。 [social.ts](../assets/scripts/social.ts#L46) · [open-data.ts](../assets/scripts/open-data.ts#L155) | 在开放数据域以 `selfOpenId` 查询本人资料，并从本人云分构造自己的行，按账号与好友结果去重。按真机返回验证 `openid` / `openId` 字段和兼容行为。 [本人信息接口](https://developers.weixin.qq.com/minigame/dev/api/open-api/data/OpenDataContext-wx.getUserInfo.html) · [平台结果字段](https://developers.weixin.qq.com/minigame/dev/api/open-api/data/UserGameData.html) |
| P0 榜单刷新 | 成功结果与空结果都缓存 60 秒。结算同一流程中发起云端写入和查榜，既有缓存可能挡住刷新，未确认写成功的查询也可能先返回。用空榜桩重复开榜，读取次数保持为一次。局内目标只在之前打开榜单、获得数据后显示。 [open-data.ts](../assets/scripts/open-data.ts#L249) · [game-app.ts](../assets/scripts/game-app.ts#L782) | 榜单初开可先显示缓存，主动刷新和本人成功发布后重新读榜；回前台按缓存年龄及入榜状态更新。限制重复请求，隔离过期响应，区分读取中、无好友上榜、授权拒绝、网络失败和先前可用结果。 |
| P1 名次与超越口径 | 本机榜同分并列，好友榜用行序号给同分好友分配不同名次。局内从「更高分」集合找目标，追平也会移除该目标，可能触发「超越」。分享目标目前使用 `>=` 判定，分享文案则写「超越」。 [leaderboard.ts](../assets/scripts/leaderboard.ts#L98) · [好友榜名次](../assets/scripts/open-data.ts#L337) · [超越提示](../assets/scripts/open-data.ts#L382) · [分享目标判定](../assets/scripts/game-app.ts#L992) | 两个榜使用 `1、1、3` 并列名次，内部按稳定顺序排列同分行。追平和超越用不同文案。名次按同榜有效最高分集合计算，好友昵称和小时钟都不改变并列名次。 |
| P1 分享与入口 | 结算可分享本局分，卡片带 `challenge`、`score`，启动或回前台时接收。首页榜单能浏览，现有布局只露榜首数行加自己。 [game-app.ts](../assets/scripts/game-app.ts#L554) · [leaderboard-panel.ts](../assets/scripts/leaderboard-panel.ts#L158) · [open-data.ts](../assets/scripts/open-data.ts#L343) | 挑战入口先复用卡片链路。落地直接呈现「挑战 12,450 分」和「开始挑战」。首页榜单可滚动，并能定位自己。分享成功率用卡片打开与有效开局衡量。 |

## 微信可行路径

**继续沿用开放数据域。** 好友读取只在开放数据域调用，需要 `scope.WxFriendInteraction` 授权。微信返回同玩关系，托管数据是平台判断玩过的依据，榜单再依据有无该规则的有效成绩筛选。新加微信好友在两小时内可能查不到。好友头像、昵称、账号标识和逐人分数留在开放数据域，主域继续合成 `sharedCanvas`，通过消息送入自己的分数、榜单规则、视口和滚动操作。开放数据域只加载可见行附近的头像，渲染区域尺寸变化时重新布局。 [微信关系链数据指南](https://developers.weixin.qq.com/minigame/dev/guide/open-ability/open-data.html) · [好友接口及授权](https://developers.weixin.qq.com/minigame/dev/api/open-api/data/wx.getFriendCloudStorage.html) · [腾讯小游戏开放数据架构](https://cloud.tencent.com/developer/news/205462)

**把本人云分的读、比较、写放在同一开放数据域队列。** 微信明确支持主域和开放数据域写入，本人云分读取仅支持开放数据域。主域在正式结算后传入候选最高分。子域每个榜键串行处理，先读本人已保存分，候选更高才写，成功后失效榜单缓存。读失败暂缓写入，写失败保留待同步候选，下一次进入、结算或恢复网络再合并重试。主域循环投递同一待同步最高分可由子域读写幂等处理，避免依赖子域回传确认。跨设备同时读写仍可能有竞态，公开接口没有提供原子取最大值的参数。若真机验证发现频繁出现冲突，或榜单引入有价值的奖励，再考虑服务端按账号和榜键原子取最大值、校验成绩并同步到微信托管数据。部署前验证对应服务端权限与客户端写入策略。 [读本人云分](https://developers.weixin.qq.com/minigame/dev/api/open-api/data/wx.getUserCloudStorage.html) · [写入及配额](https://developers.weixin.qq.com/minigame/dev/api/open-api/data/wx.setUserCloudStorage.html) · [读写域权限](https://developers.weixin.qq.com/minigame/dev/guide/open-ability/open-data.html)

**把查看好友分与发布自己的分解释清楚。** 首次进入好友榜说明谁能看见成绩、何时提交。玩家拒绝授权时，首页、战斗、本机榜和再开一局保持可用，主动点击后可重新进入设置。提供「关闭好友榜成绩展示」，停止后续上报并清除对应托管成绩。退榜遇到网络失败时标明状态并重试，重新开启由玩家主动确认。既有 `expedition` 数据可在规则兼容且玩家选择继续展示时保留，计分出现实质变化时使用新规则标识，新旧成绩各按原语义展示。 [微信关系链数据指南](https://developers.weixin.qq.com/minigame/dev/guide/open-ability/open-data.html) · [微信设置接口](https://developers.weixin.qq.com/minigame/dev/api/open-api/setting/wx.openSetting.html) · [删除托管成绩](https://developers.weixin.qq.com/minigame/dev/api/open-api/data/wx.removeUserCloudStorage.html)

| 方案 | 能覆盖的互动 | 采用时机 |
| --- | --- | --- |
| 微信好友历史榜 | 微信同玩好友互看、个人排名、局内追分 | 首期。沿用现有微信关系链与渲染。 |
| 挑战卡 | 好友或群里的接收者直接打一条具体目标分 | 首期复用已有能力。参数按非权威目标展示，补 `ruleset`、版本与匿名卡片标记，卡片标记用于归因，无需好友身份。无效或旧规则卡可返回普通开局。 [微信分享查询串](https://developers.weixin.qq.com/minigame/dev/api/share/wx.shareAppMessage.html) |
| 微信群同玩榜 | 从特定群分享场景进来后看该群同玩成员 | 观察到群内分享带来有效开局后再做。微信接口要求群分享上下文，支持 `shareTicket` 或 `groupid`，文档推荐后者。 [群榜接口](https://developers.weixin.qq.com/minigame/dev/api/open-api/data/wx.getGroupCloudStorage.html) |
| 自建邀请码房间 | 跨微信好友关系比较，同一邀请码内使用同一榜，可做可信成绩、举报和奖励 | 比分需要严格可信，或需求扩展到跨平台、非微信好友时再评估。房间关系由玩家建立，避免依赖导出微信好友关系链。 |

## 玩家看到什么

- **首页「好友排行」**显示当前远征榜。每行是头像、昵称、并列名次、历史最高分。「附近」默认显示自己和邻近两三人，「全部」用于浏览。姓名过长可截断，数字保持完整。首次尚未上榜时显示「完成一局后可上榜」。榜上只有自己时显示「还没有同玩好友上榜」，仍展示个人纪录。
- **结算页**，示例「本局 12,450 · 好友第 4」「超过下一位还差 751 分」。第二行围绕玩家有效历史最高分计算，示例假设下一位 13,200 且本局刷新了历史最高分。非新纪录时明确用「好友榜历史最高」标识名次和差距的口径。实时局内可继续对比本局得分，超过时提示「本局分数已超过」，确认云端更新后再显示新榜位。榜首且没有更高好友分时切换到个人最佳目标。「再来一局」在首屏，插屏广告策略在实验两组保持一致。
- **首期只开一个好友榜。** 将来可以加「本周共同路线」，每周一 00:00（北京时间）切换，按开局时的周次归档，跨周结算归原周，必要时标记旧周卡片。每周每人保留最佳完赛成绩，允许重试。本周与历史纪录独立。代码支持传入远征种子，音乐节拍也参与敌群生成时机，因此共同路线需固定关卡和影响出怪的节拍时间表，并验证改装候选、竞技场逻辑尺寸与规则版本。若用微信托管数据承载周榜，按当前周和上一周复用有限榜键，并校验成绩载荷中的 `weekId`；如需长期档案或统一计时，使用服务端。 [远征种子](../assets/scripts/simulation.ts#L544) · [节拍影响波次](../assets/scripts/simulation.ts#L775) · [微信托管配额](https://developers.weixin.qq.com/minigame/dev/api/open-api/data/wx.setUserCloudStorage.html)

## 如何验证黏性

1. **先完成互看验收。** 用同一体验版 AppID，找至少两个已建立好友关系的微信账号，覆盖 iOS 和 Android。A 完成一局、B 刷新后见 A 分数，B 反向出分，A 看到新分和自己的正确名次。加测 0 个好友、同分、榜外、首次拒绝后开启、断网重连、退出重进、换设备低分提交、同步延迟、删除托管成绩、分享冷启动和热唤醒。好友尚未上榜、授权拒绝与读取失败要有不同表现。2.0.5 的模拟器记录显示好友榜不可用，当前仓库自带的 Web 榜使用样例；两者只能验证流程和渲染。 [模拟器验收记录](wechat-expedition-test-2026-12-01.md#环境与边界) · [Web 样例榜](../assets/scripts/ranking-preview.ts#L29)
2. **第一轮做固定分组实验。** 两组都有修好的好友历史榜和相同的广告、计分、卡片策略。对照组保留名次列表，实验组在结算多展示「下一位与分差」，并让「再来一局」的按钮位置与对照一致。按稳定账号或可获得的稳定实验分配固定组别，按被分配玩家计算整体结果，同时观察新老玩家的预先设定分层。好友互动可能跨组，记录挑战入口归因，结果解释保留这种相互影响。 [Eckles 等，网络实验中的组间干扰](https://doi.org/10.1515/jci-2015-0021)
3. **用实际开局衡量。** 主指标是 D7 回玩率，即实验入组后第 7 个自然日开始至少一局的比例。辅看 D1、结算后 120 秒内重开率、人均有效开局、卡片打开后有效开局率。主要护栏是结算退出、广告打断、权限拒绝，以及真机观察到的同步错误和读取延迟。以预先设定的基线、最小有意义的绝对提升和样本量决定窗口，等待每批用户的 D7 观察结束后读数。量小时先做双向互看和跑通回合的访谈，留存数据报告区间。若需估计整个好友榜的增量，可以在尚未接触好友榜的新用户灰度中比较「本机成绩」与「本机成绩 + 好友榜」，并考虑分享带来的组间影响。
4. **按微信的域边界埋点。** 主域记录 `run_start`、`run_end`、`leaderboard_open`、`retry_start`、`challenge_share_tap`、`challenge_open`、`challenge_start`、`ad_interruption`，附实验组、版本、入口、自己的局标识或卡片匿名标记。分享点击和分享打开分别计量。好友列表、好友身份、分差、逐人分数留在子域；子域结果、延迟和可见覆盖先通过体验版人工观察，平台允许的聚合监测另行验证。主域的「打开好友榜」只代表访问意图。 [微信事件上报接口](https://developers.weixin.qq.com/minigame/dev/api/data-analysis/wx.reportEvent.html) · [腾讯小游戏开放数据架构](https://cloud.tencent.com/developer/news/205462)

## 调研范围与验证记录

以当前工作区 2.0.6 为工程基线。查阅微信小游戏关系链和开放数据 API、官方竞品机制、排行榜玩家体验实验及留存日志研究。检索词包括 `微信小游戏 getFriendCloudStorage setUserCloudStorage`、`leaderboards player experience social comparison`、`relative leaderboard neighboring competitors engagement`、`friends player retention`、`daily challenge same seed leaderboard`。优先采用平台或游戏官方文档、论文原文和作者公开稿。调研使用 AI 辅助搜索、代码审阅和整理。

本地 `npm test` 共 321 项通过，`npm run check` 通过。两个额外的临时模拟分别复现低分覆盖和空榜缓存行为。工程分析基于当前工作区和本地测试，线上好友榜、AppID 的实际授权路径、跨设备并发、真机数据传播及真实留存仍待验证。
