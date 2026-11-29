# Agent July 定时任务迁移（开发版）

`prepare-july-schedules.mjs` 把旧版 `message` 任务转换为 **禁用状态** 的新配置草案，不启动定时器、不写入正在运行的安装。旧版 `at` 转换为 `runAt`；一次性任务只有旧状态明确显示尚未认领才保留未认领，否则保守设为已认领。旧版群日报和其他专属任务列为 `unsupported`，不会被跳过后当成已迁移。

准备本地输入 JSON，指定旧备份配置、旧备份 scheduler 状态、新配置和按应用 ID 索引的新会话状态的绝对路径。工具直接读取文件，不必手工复制内容；也支持传入相应的内存对象。状态与输出含私人内容，仅放受限本地目录：

```json
{
  "sourceConfigPath": "/absolute/private/backup/config/buddy.json",
  "sourceStatePath": "/absolute/private/backup/.private/scheduler.json",
  "targetConfigPath": "/absolute/private/staging/config/buddy.json",
  "targetStatePaths": {"main": "/absolute/private/staging/.private/main/state.json"}
}
```

```sh
node scripts/prepare-july-schedules.mjs /absolute/private/input.json /absolute/private/new-stage.json
```

目标文件必须不存在。输出包含完整禁用配置草案、各迁移任务的状态片段、原启用状态和源/目标摘要；**不是可直接覆盖生产的备份或自动安装包**。调用者须自行确认来源是停止所有写入后生成且经过恢复验证的一致性备份；输入逐文件检查无法证明跨文件同一时刻。请逐项核对任务内容、时区、原生提及、目标会话、原状态及下一次触发，合并时保留目标已有 scheduler 状态，不覆盖其他任务；未完成核对前保持禁用。

不兼容项须先实现或人工重建，再通过独立验收。启用前须停止旧消费者、确认只有一个应用事件和调度消费者、验证一致性备份和回退方案，并按用户原授权与时区核对 `nextAt`、运行记录和实际投递。不要将已占领、状态未知或错过的一次性任务直接重放。
