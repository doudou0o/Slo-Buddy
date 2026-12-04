# 多目录备份与恢复（开发版）

当应用状态、群工作区和个人上下文分布在多个目录时，可用 `scripts/multi-root-backup.mjs` 将它们分别保存，并在新目录恢复时重新映射所登记来源之间的符号链接。工具不会跟随来源中的链接复制额外目录；目标不属于登记来源的链接、硬链接和特殊文件会使备份失败。文件内容逐个计算 SHA-256；复制全部来源后再次核对文件清单、内容和链接，发现变化即停止并且不生成有效清单。来源会被读取两遍，大型备份会需要更长时间。校验和恢复均拒绝不安全的路径及备份内符号链接。

**这不是在线一致性快照。** 操作者必须先停止或排空所有可能写入这些来源的程序，再开始备份；`quiesced: true` 只是操作者声明，不是程序证明。提供 `serviceLock` 时工具会在开始和结束检查该进程是否运行，但指定的运行锁本身不会被备份。它无法检测所有其他写入者、远端资源或不同目录之间的一致性；第二次读取之间仍可能发生变化，不能代替停写或原子快照。数据库应先正常关闭或使用数据库自身的一致性备份。失败后产生的目录没有有效清单，不得用作恢复点。

默认遇到悬空符号链接会停止。只有操作者检查后在备份输入中显式设置 `quarantineDanglingLinks: true`，才将其位置及原始链接目标保存在私有清单中；不会读取目标，也不会在恢复目录重建这些链接。恢复时另生成 `unresolved-links.json` 供人工核对。备份、校验和恢复结果会报告 `quarantinedLinks` 数量；其依赖仍未恢复，不能把哈希通过当成所有内容完整可用。此选项不允许跟随或恢复指向已存在但不属于登记来源的链接，清单也可能包含私人路径，须妥善保护。

将配置保存在受保护的本地文件（不要提交到 Git）：

```json
{
  "roots": {"app": "/absolute/path/to/app", "groups": "/absolute/path/to/group-data", "personal": "/absolute/path/to/personal-data"},
  "excluded": {"app": ["node_modules", ".git"]},
  "destination": "/absolute/path/to/new-backup",
  "serviceLock": "/absolute/path/to/app/.private/service.lock",
  "quiesced": true
}
```

来源目录之间不能嵌套，备份和恢复目标必须是尚不存在的独立目录。只排除确认可重建的内容；排除依赖目录后，恢复的链接可能暂时悬空，恢复结果中的 `missingLinkTargets` 会报告数量。重新安装对应依赖后应再次检查链接及功能。

```sh
node scripts/multi-root-backup.mjs backup /absolute/path/to/local-config.json
node scripts/multi-root-backup.mjs verify /absolute/path/to/new-backup
node scripts/multi-root-backup.mjs restore /absolute/path/to/new-backup /absolute/path/to/new-restore
```

恢复结果按来源名称置于新目录，绝不覆盖原目录。备份可能包含个人记忆和私密运行数据，应由本人妥善保护，不要发布或上传公开仓库。备份校验只验证已纳入的文件及链接，并不证明排除项完整、数据库业务状态正确、远端文档可访问或任务不会重复执行。生产切换前仍需完整恢复演练，核对实际配置、群隔离与单一消息消费者。
