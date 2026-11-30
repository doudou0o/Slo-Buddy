# Agent July 应用身份迁移草案

`scripts/prepare-july-app.mjs` 可将旧版同 ID 应用转换成新配置中的**禁用**应用，不读取或复制密钥，不连接飞书，也不启动服务。草案只覆盖指定目标应用条目，其余目标配置保留。目标条目必须已存在且禁用；尚不支持的凭证来源会拒绝自动转换。

输入是受保护的本地 JSON，包含 `sourceConfigPath`、`targetConfigPath`（绝对路径）、`appId`；若旧应用使用系统安全存储，还需提供本机明确核验的 `keychainMapping`，含 `expectedSourceDigest`、`service`、`account`。摘要可通过模块 `inspectJulyApp(sourceConfig, appId)` 对旧应用只读计算。草案仍包含应用标识和本机来源配置，必须保存在私有位置，不提交公开仓库。工具不会迁移安全存储条目，也不会确认新机器有权限读取它。

```sh
node scripts/prepare-july-app.mjs /absolute/private/input.json /absolute/private/new-app-stage.json
```

使用一致性备份作为来源，核对应用、目标配置、当前授权、目标机器人身份和源/目标摘要；备份、恢复及真实连接验收完成前不要启用。此文件是待审草案，不覆盖安装、不自动迁移群策略或计划任务。
