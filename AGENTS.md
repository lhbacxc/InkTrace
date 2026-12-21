# 项目指令

## 项目定位

InkTrace 是一个无构建依赖的 Obsidian JavaScript 插件，记录 Markdown 笔记的实际编辑区段，并提供写作活动时间线。

## 文件职责

- `manifest.json` — Obsidian 插件元数据
- `main.js` — 追踪逻辑、frontmatter 汇总、命令、设置和时间线视图
- `styles.css` — 状态栏、中央弹窗及共用的时间线容器样式
- `README.md` — 安装和功能说明

## 开发约定

- 文本文件使用 UTF-8
- 插件运行时依赖 Obsidian 内置 API，不新增 npm 依赖
- 空闲阈值默认 5 分钟
- 时间线支持 1、7、30、90、365 天范围，实时空闲进度默认开启
- 总览共用横向时间轴并对重叠区段分轨，顶部热力图按北京时间汇总笔记创建和最近修改日期及写作区段。普通笔记的日期优先读取 YAML，缺失时回退到文件系统时间。排除笔记参与热力图时仅取文件系统的创建和修改时间。单篇详情按日期倒序显示双端时长条，使用单篇最长有效时长计算长度和颜色深度，历史图标独立表示快照状态。操作说明见 `README.md`
- 甘特图缩放通过 Ctrl + 滚轮触发，按时间范围存入插件设置的 `ganttZoom`
- 完整写作区段历史存储在插件 `data.json`，笔记 frontmatter 只保存汇总属性
- frontmatter 使用方案 A 属性名（`date created`、`date modified`、`date completed`、`writing time`、`writing sessions`、`writing status`），三个日期属性的北京时间格式由 `dateFormat`、`dateWeekdayLanguage` 控制。初始化转换日期格式时保留原时间点，额外属性和排列顺序由 `extraProperties`、`propertyOrder` 设置控制，统一经 `queuePropertyWrite` 串行写入。属性说明见 `README.md`
- 正文标签迁移仅在手动初始化时按 `moveInlineTags` 设置执行，使用 Obsidian 当前文本的标签解析位置并验证原文，通过 `vault.process` 一次性写入 YAML 和正文；插件内部迁移不计入写作时间
- 缺失的创建和修改日期使用写入前 `vault.adapter.stat` 返回的文件系统时间；属性初始化、追踪、属性写入、待完成列表和写作时间线遵守 `excludedFiles`、`excludedFolders` 路径规则（每行一个相对路径），排除不删除既有写作记录。仓库概况和热力图分别通过 `includeExcludedInVaultSummary`、`includeExcludedInHeatmap` 控制排除路径是否参与统计，默认均开启
- 排除路径的逐项热力图显示设置通过 `heatmapExcludedFiles` 和 `heatmapExcludedFolders` 保存未勾选的文件和文件夹。已有的热力图专用文件规则统一显示在「排除文件」列表，恢复勾选即可取消该规则。文件夹规则适用于仍在排除列表中的文件夹及其后代。关闭 `includeExcludedInHeatmap` 会隐藏全部排除路径。每日详情中的原笔记通过 Obsidian 新标签页打开
- 只改变 frontmatter 的编辑事件会被过滤，用于兼容 Linter 自动更新 `date modified`
- 文件恢复读取集中在 `getFileRecovery` 与 `readSnapshots`，使用只读事务。内部接口不可用时保留时间线和区段预览

## 验证

- 使用 `node --check main.js` 检查 JavaScript 语法
- 将目录复制到 vault 的 `.obsidian/plugins/inktrace/` 后，在 Obsidian 中启用插件进行端到端验证
- 桌面端开启 CLI 后，可用 `obsidian plugin:reload id=inktrace` 重载，用 `obsidian command id=inktrace:open-timeline` 打开时间线
