# 梅花易数与八字日运

两份 Skill 位于 `skills/meihua-divination` 和 `skills/bazi-daily`，Codex 的全局安装链接到同一源目录；Slo 通过 `read_skill` 读取相同说明，通过只读 MCP 工具调用相同计算模块。依赖固定版本 `lunar-javascript@1.7.8`。

## 使用

- “我们起一卦：……”或报三个正整数，使用梅花易数。没有具体问题时先问清，不猜心事。
- “看看我的今日运势”，按本机个人出生档案和北京时间日期计算。
- 梅花时间法、三数变体、互卦与零点口径详见 Skill 的 `references/method.md`。
- 原始流日材料仍由程序确定性计算；综合判读改为 `bazi-assessment-v1`，由同一 Skill 指导模型结合本命、时运和反证解释，详见 `docs/BAZI-ASSESSMENT.md`。

## 私人档案与权限

档案固定在 `.private/divination/profile.json`，包含 calendar（solar/lunar）、year/month/day/hour/minute、timezone（当前仅 Asia/Shanghai）、place、可选 leap 布尔值，以及 owner: {app,user}。这些真实值不写入 Skill、测试、示例、公共文档或 Git。

MCP 查询需同时满足本人绑定的应用、用户ID、所有者标志。只返回当天流日材料，不返回生日、出生地、完整本命四柱。Codex 在本机可用 `scripts/daily.mjs --chart` 核对本人出生资料。其他人不能通过自己的所有者权限读取该档案。

## 每日条件提醒

任务 type 为 `bazi-daily`，以已有 Slo Scheduler 执行。配置 timezone: Asia/Shanghai，cron: `0 7 * * *`；app/chatId 指向已授权群，ownerId 必须与私有档案绑定一致，mentions 仅可为该本人，testChatId 指向独立测试群。任务在配置中心“定时任务”中显示为“条件运势卡片”，可暂停、恢复、手动执行。

发送前重查群授权、本人仍配对以及档案身份。用户只接受值得特别关注的大吉、大凶提醒。本命分析、当日解释和特别关注候选的反证复核通过模型工作流执行。普通、分歧、引用无效、节气边界或复核降级都静默。程序声明版本与局限，正反提示同时呈现。每天同应用同群最多一张；发送前独占创建私人状态记录并落盘，重启或并发不会重发。结果不明和读回失败需核对原消息，不自动补发。

调度沿用既有离线规则：错过超过5分钟则跳过，不补发过时运势。初次启动在下一次07:00执行。电脑及后台服务需在线。测试预览强制独立测试群，状态按群隔离，不消耗正式群额度。

## 验证

`node --test test/divination.test.mjs` 覆盖公农历与立春、闰月、全部64卦与六动爻、100组十神、身份边界、非法输入、并发去重、发送不明、读回失败、测试与正式隔离以及 CLI 参数。真实模型选择 Skill、调用 MCP 和飞书发送读回需另作运行验证；单元测试不等于真实群交付。
