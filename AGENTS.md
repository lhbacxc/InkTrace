# 项目指令

## 项目定位

InkTrace 是一个使用 TypeScript 和 esbuild 的 Obsidian 插件，记录 Markdown 笔记的实际编辑区段，并提供写作活动时间线。

## 文件职责

- `manifest.json` — Obsidian 插件元数据
- `src/main.ts` — 追踪逻辑、frontmatter 汇总、命令、设置和时间线视图
- `src/dates.ts` — 北京时间格式化、旧日期解析和日期属性规范化
- `src/heatmap-bars.ts` — 立体日历的投影、柱体和月份刻度
- `src/hover-tooltip.ts` — 统一文本提示与富内容预览的白色浮层
- `src/property-initialization.ts` — 单篇和批量初始化的属性对应确认页
- `src/types.ts` — 写作区段、热力图和 Obsidian 内部接口类型
- `esbuild.config.mjs` — 打包插件并收集安装文件，输出到 `dist/`
- `styles.css` — 状态栏、中央弹窗及共用的时间线容器样式
- `README.md` — 安装和功能说明

## 开发约定

- InkTrace 的鼠标悬浮提示和预览统一使用 `src/hover-tooltip.ts`，每个窗口只显示一个白底深色文字浮层。保留 `aria-label` 等无障碍语义，插件界面用 `--no-tooltip: true` 关闭 Obsidian 的悬浮提示。文本提示用 `data-inktrace-tooltip`，避免 HTML `title`、SVG `<title>` 和宿主 `setTooltip` 再生成提示
- 代码索引使用 CodeGraph。首次在仓库根目录运行 `codegraph init --yes`，查询时向 CodeGraph MCP 传入当前项目路径。本地索引 `.codegraph/` 由 Git 忽略
- 文本文件使用 UTF-8
- npm 依赖用于开发和构建，`obsidian` 由宿主提供。维护 `src/` 中的源码，使用 `npm run build` 更新仓库跟踪的三个 `dist/` 安装文件。打包发布时将这三个文件分别上传为 GitHub Release 附件，标签使用与 `manifest.json` 一致的版本号
- 空闲阈值默认 5 分钟。时间线、桌面状态栏和命令支持手动结束写作区段，终点取最后一次有效编辑时间，保留累计有效秒数并立即保存；后续编辑开启新区段。写回区段汇总前先保存对应 Markdown 编辑器中的待保存正文，避免 YAML 写入与未保存正文冲突
- 时间线的「当天」从北京时间 00:00 起算，1、3、7、30、90、365 天从当前时刻按每 24 小时回推。累计统计、甘特图和图例共用该范围，跨范围起点的区段按重叠比例计入有效时长。实时空闲进度默认开启
- 总览共用横向时间轴并对重叠区段分轨，顶部热力图按北京时间汇总笔记创建和最近修改日期及写作区段。普通笔记的日期优先读取 YAML，缺失时回退到文件系统时间。排除笔记参与热力图时默认取文件系统的创建和修改时间，支持按排除路径指定 YAML 属性。单篇详情按日期倒序显示双端时长条，使用单篇最长有效时长计算长度和颜色深度，历史图标独立表示快照状态。操作说明见 `README.md`
- 甘特图通过 Shift + 滚轮或底部滚动条横向移动，通过 Ctrl + 滚轮或图表按钮平滑缩放。默认视图按容器宽度缩放并聚焦最近区段，手动缩放和视口中心按时间范围存入 `ganttZoom`。横移时复用时间刻度并保持轨道和图表高度稳定，缩放或宽度变化时按卡片占用宽度重新分轨。区段卡片和时长条从实际起点向右延伸，空间不足时只显示时长条。卡片限制在区段覆盖的日期内，跨午夜区段保持单条轨道并在时长条上显示同色光晕。横移到没有区段的视口时显示轻量提示。新标签页复制原视图的热力图筛选与甘特图视口模式
- 写作时间线支持甘特图和笔记时间轴两种模式，设置保存在 `timelineStyle`。笔记时间轴按 `noteTimelineDate` 选择创建时间或最后修改时间，默认使用最后修改时间。每篇笔记显示一个条目，悬停条目时复用 Obsidian MarkdownRenderer 延迟显示正文预览，点击条目在新标签页打开笔记
- 热力图日期范围、统计指标和选中日期通过插件实例共享到所有已打开的时间线视图。「当月」覆盖北京时间本月 1 日至当天。热力图范围与下方甘特图范围独立选择，互不改写
- 甘特图的北京时间午夜分界线使用当前时间线主题的强调色，切换主题时同步更新
- 写作热力图提供平面、实色立体和斜纹立体，默认使用实色立体，切换后的样式保存在 `heatmapStyle`。三种样式共用每日数据、筛选和详情，全部时间从最早有效活动日期开始按自然年纵向排列，共用统计指标的颜色与柱高比例，点击年度或具体日期进入单年视图
- `heatmapFitWidth` 默认开启，允许三种图表按日期范围和可用宽度放大，窄栏仍可横向滚动
- 立体柱面透明度按样式独立保存，斜纹默认 60%，实色默认 15%。透明度仅作用于柱面填色
- 完整写作区段历史和设置存储在插件 `data.json`，笔记 frontmatter 保存汇总属性，热力图动态计算。删除笔记或文件夹时清理对应区段，手动刷新补充清理不存在的笔记；文件或文件夹重命名保留历史记录
- frontmatter 使用方案 A 属性名（`date created`、`date modified`、`date completed`、`writing time`、`writing sessions`、`writing status`），三个日期属性的北京时间格式由 `dateFormat`、`dateWeekdayLanguage` 控制。初始化转换日期格式时保留原时间点，额外属性和排列顺序由 `extraProperties`、`propertyOrder` 设置控制，统一经 `queuePropertyWrite` 串行写入。属性说明见 `README.md`
- 单篇和批量初始化命令通过确认页选择本次 YAML 字段对应关系。已有目标值优先保留，标签和别名合并去重，缺失、空白或不适用的来源继续使用默认规则
- 正文标签迁移仅在手动初始化时按 `moveInlineTags` 设置执行，使用 Obsidian 当前文本的标签解析位置并验证原文，通过 `vault.process` 一次性写入 YAML 和正文；插件内部迁移不计入写作时间
- 缺失的创建和修改日期使用写入前 `vault.adapter.stat` 返回的文件系统时间；属性初始化、追踪、属性写入、待完成列表和写作时间线遵守 `excludedFiles`、`excludedFolders` 路径规则（每行一个相对路径），排除不删除既有写作记录。仓库概况和热力图分别通过 `includeExcludedInVaultSummary`、`includeExcludedInHeatmap` 控制排除路径是否参与统计，默认均开启
- 排除路径的逐项热力图显示设置通过 `heatmapExcludedFiles` 和 `heatmapExcludedFolders` 保存未勾选的文件和文件夹。`heatmapDateSources` 保存各排除路径的创建、修改日期 YAML 字段名，精确文件或最具体的文件夹规则优先，空值、缺失和不可解析的日期分别回退到文件系统时间；应用设置时通过 Notice 提示配置字段的具体回退结果，元数据变更和文件增删触发统计更新。已有的热力图专用文件规则统一显示在「排除文件」列表，恢复勾选即可取消该规则。文件夹规则适用于仍在排除列表中的文件夹及其后代。关闭 `includeExcludedInHeatmap` 会隐藏全部排除路径。每日详情中的原笔记通过 Obsidian 新标签页打开
- 只改变 frontmatter 的操作不计入写作区段。单篇日期变更增量更新热力图，手动刷新经属性写入队列校正日期。行为说明见 `README.md`
- 文件恢复读取集中在 `getFileRecovery` 与 `readSnapshots`，使用只读事务。内部接口不可用时保留时间线和区段预览

## 验证

- 使用 `npm ci` 安装开发依赖，`npm run check` 执行严格类型检查，`npm run build` 检查并生成安装文件，`npm run dev` 监听源码和安装文件
- 将 `dist/` 中的三个安装文件复制到 vault 的 `.obsidian/plugins/inktrace/` 后，在 Obsidian 中启用插件进行端到端验证
- 首先查看是否开启了 obsidian cli，如果开启，可用 `obsidian plugin:reload id=inktrace` 重载，用 `obsidian command id=inktrace:open-timeline` 打开时间线
    没有开启时，建议用户在 obsidian 设置中开启 cli 功能，然后再进行下一步的测试。
