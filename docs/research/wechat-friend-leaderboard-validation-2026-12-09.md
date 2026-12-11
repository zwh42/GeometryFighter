# 微信小游戏好友榜复验

2026-12-09 · Geometry Fighter 2.0.6

## 更新指引后的复测

更新「微信朋友关系」声明后，两种玩法的好友读分和本人读分仍返回 `1026`。本次平台错误正文明确要求开启官方弹窗，或注册 `wx.onNeedPrivacyAuthorization`。当前构建已接入后者。模拟器用同一 AppID、基础库 3.18.1 打开好友榜时，微信触发了游戏内的隐私授权页面。玩家可打开微信指引、同意或拒绝。拒绝后仍可使用本机榜。

358 项自动测试通过。另用两个模拟好友执行微信预览包内的开放数据域入口，两边都绘出了按分数排序的榜单。刷新能显示对方的新纪录，低分不会覆盖最高分，构筑和经典的成绩分别排名。当前登录的微信账号在模拟器内同意后，微信返回 `scope.WxFriendInteraction=true`，游戏随即绘出了带头像、昵称、分数和名次的榜单。该次展示中两行的昵称和头像相同，未据此认定出现了两个不同的好友账号。两个真实好友双向互看仍待真机验证。

## 变更声明前的观测

微信开发者工具 2.02.2611301 RC，基础库 3.18.1，iPhone 12/13 模拟器。使用项目构建的微信包。以下是开放数据域控制台的回调，未记录玩家标识、昵称或成绩。

| 接口 | 托管键 | 实际结果 |
| --- | --- | --- |
| `wx.getFriendCloudStorage` | `forge` | `1026 · getFriendCloudStorage:fail please go to mp to announce your privacy usage` |
| `wx.getFriendCloudStorage` | `expedition` | 同一错误码与原因 |
| `wx.getUserCloudStorage` | `forge` | `1026 · getUserCloudStorage:fail please go to mp to announce your privacy usage` |

官方隐私指引把 `1025/1026` 对应到公众平台的隐私使用声明，把好友读取、本人托管数据和开放数据域的本人资料查询列入「微信朋友关系」。管理员需在当前 AppID 的「设置 → 服务内容声明 → 用户隐私保护指引」核对、更新该项并确认生效，同时核对本游戏采用的用户同意流程。用途可据实际功能填写「用于展示同玩好友的游戏成绩、排名和局内追分目标」。如选择平台提供的隐私弹窗，官方文档注明该组件开启后不可关闭，管理员需结合已有授权方案决定。微信搜索和社交组件的排行榜配置有独立用途，游戏内绘制好友榜可直接使用托管数据。[小游戏隐私保护指引](https://developers.weixin.qq.com/minigame/dev/guide/open-ability/privacy.html) · [小游戏排行榜配置](https://developers.weixin.qq.com/minigame/dev/guide/open-ability/ranklist.html)

## 查询、计分和显示

| 复核项 | 当前行为 |
| --- | --- |
| 默认玩法 | Ship Foundry 的结算与查榜使用 `forge`。Boss Expedition 沿用 `expedition`，可继续读取原有纪录。两者独立排序，挑战卡打开对应模式。 |
| 完赛与重试 | 完成一局才产生可发布的成绩。首次只看榜可以读本人历史云分。已完成的零分和从未出分分开处理。两榜各自合并同一进程中待写的最高分，先读云端再决定是否写入。断网后可点榜单重试，重启后按本机完赛记录补传。 |
| 本人识别 | 微信的好友记录字段为 `openid`，本人资料接口返回 `openId`。开放数据域在好友读取成功后通过 `selfOpenId` 查询本人，以账号识别和去重。好友接口缺少本人时，可用本人资料和确认的云分补出本人一行。旧版本的标记仍可用于识别。 |
| 同分与追分 | 同分并列，例如 1、1、3。经典玩法的追分条在追平时显示 `TIED`，严格超过才显示 `Passed`。人数超过显示容量时，榜尾的本人仍能看到自己的实际名次。 |
| 刷新 | 榜区及标题支持点按刷新，桌面支持 R。返回前台会重读正在显示的好友榜。换榜、重试后的迟到回调不能覆盖新榜。战斗开场不请求好友权限。 |
| 异常 | 空榜、网络或接口失败、用户拒绝好友授权、需要隐私同意、后台未声明分别处理。本机成绩独立显示。Web 开发预览明确标记 `SAMPLE FRIENDS`，itch.io 试玩使用本机榜。 |

微信说明只有托管过游戏数据的用户才视作同玩玩家，读取好友数据需要 `scope.WxFriendInteraction`。新添加的微信好友在 **2 小时内**可能还无法查到。本人托管数据只在开放数据域读取。主域接收共享画布，好友标识和分数留在开放数据域。[关系链数据](https://developers.weixin.qq.com/minigame/dev/guide/open-ability/open-data.html) · [好友成绩及授权](https://developers.weixin.qq.com/minigame/dev/api/open-api/data/wx.getFriendCloudStorage.html) · [本人云成绩](https://developers.weixin.qq.com/minigame/dev/api/open-api/data/wx.getUserCloudStorage.html) · [本人资料](https://developers.weixin.qq.com/minigame/dev/api/open-api/data/OpenDataContext-wx.getUserInfo.html) · [好友结果字段](https://developers.weixin.qq.com/minigame/dev/api/open-api/data/UserGameData.html)

客户端的读分与写分是两次请求。两个设备使用同一账号同时结算，可能短暂出现后写低分。持有较高完赛记录的设备再次刷新，会与云端对账并恢复高分。跨设备原子更新仍需要服务端支持。[微信托管写入接口](https://developers.weixin.qq.com/minigame/dev/api/open-api/data/wx.setUserCloudStorage.html)

## 验证证据

- 两个独立客户端实例、两个模拟好友账号共用测试托管存储。同一轮测试中，A 在构筑模式得 1,250 分，B 得 1,700 分，双方分别看到对方和自己。A 换设备得 90 分后仍保留 1,250 分，再得 2,200 分后，B 刷新可见新纪录。经典榜分别保持 75 分和 0 分。[双账号和故障回归](../../tests/open-data.test.js)
- 测试覆盖换榜时旧回调迟到、刷新失去响应的读取、离线积压高分、重试成功、同分并列、无本人行、本人重复行、历史云分高于本机，以及隐私声明错误和个人授权错误。通过游戏默认入口另行验证构筑局结算、点击刷新、挑战卡冷启动和切换到经典榜。[游戏入口回归](../../tests/standalone-runtime.test.js)
- 390 × 844 的浏览器竖屏预览正常绘制 648 × 360 的共享画布，可见五行独立构筑样例成绩和本机榜。微信模拟器已验证开放数据域通信和错误画面。两种环境分别覆盖渲染和平台拒绝路径，真实关系链传播须由真机确认。

全量自动测试 340 项通过，其中开放数据域测试 25 项通过。类型检查、微信小游戏构建和 itch.io 打包均通过。从微信包的 `game.json` 定位并执行实际打包的开放数据域入口，使用模拟微信接口复验两榜，均绘出了本人行和好友行。

## 真机验收与通过条件

1. 管理员确认隐私声明及同意流程生效。两台设备使用同一 AppID、同一新版体验版和两个已有微信好友账号；首次排查优先选择已互加超过两小时的好友。在榜区点 `Tap to refresh`，确认 `1026` 消失。
2. A、B 各在 Ship Foundry 正常完成一局，记录各自结算分数。双方刷新同模式榜，逐项比对对方昵称、最高分和排名。A 刷新纪录，B 再刷新应看到新分；A 再打一局低分，B 应继续看到高分。
3. 两人各完成一次 Boss Expedition。核对经典与构筑两榜各自的分数，并从挑战卡确认进入发起者的模式。
4. 在一台设备上断网完成一局并记下成绩，恢复网络后点榜单重试，另一台应看到该次有效高分。另测拒绝好友授权、从设置开启并返回，确认本机成绩可查看、授权后好友榜可恢复。

验收记录只需填写模式、双方结算分、刷新后各自看到的分数、时间与实际错误码。两个账号双向看见对方真实成绩，且高分刷新和模式隔离都符合预期，方可记为真机通过。
