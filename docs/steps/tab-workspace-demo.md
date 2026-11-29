> **SUPERSEDED — DO NOT USE.** This task brief was created from the pre-Step-4 `main` before PR #5 was merged. The valid Tab Workspace task is now on branch `muse/tab-workspace-demo-v2`, based on the post-Step-4 `main`. Do not implement from this old branch or open a PR from it.

# Tab Workspace Demo：当前窗口分组侧边栏

> 给 Muse 的实现任务。目标是在现有 Relay Highlighter 扩展中增加一个可实际运行的 Tab Workspace 侧边栏 Demo。
>
> **当前分支已经由项目维护者创建：** `muse/tab-workspace-demo`  
> **基线：** `main` / `f8e09b8b1f6b274c06671eef6b00164613d85e9a`  
> **不要再创建新分支。** 直接在当前分支完成实现、提交并创建普通 PR 指向 `main`。不要合并。

## 1. 开始前必须确认

1. 阅读 `README.md`。
2. 阅读 `docs/PLAN.md`，了解原项目的协作约定和现有 Relay 功能。注意：该文件的状态日志没有跟进 11 月 29 日的最新合并，不能用其中的旧进度清单覆盖本任务。
3. 阅读本文件全文。
4. 检查当前分支、当前 `manifest.json` 和实际源码。确认当前分支是 `muse/tab-workspace-demo`，其历史起点是上述基线。即使 `main` 在此后继续前进，也只在当前 Demo 分支工作；不要自行 rebase、merge main、覆盖其他分支或改动 PR #5。最终报告注明当前 `main` 是否已前进，以及 PR 是否需要在后续审查时同步基线。
5. PR #5（Muse GitHub 自动批准）在创建本分支时尚未合并；本 Demo 不依赖也不得复制 PR #5 的代码。

## 2. Demo 的用户目标

用户在 Chrome 顶部使用原生 Tab Groups，但原生分组色只是一条窄色带，整组范围不够醒目；当前活动 Tab 也不够突出。

本 Demo 不尝试修改 Chrome 自己绘制的顶部标签栏。它增加一个 Chrome Side Panel，在侧边栏中把当前浏览器窗口的分组显示为完整的彩色工作区：

- 每个 Tab Group 是一个完整的圆角彩色卡片。
- 卡片背景使用分组颜色的浅色版本；不是只给标题加一小条色带。
- 每组内部列出属于该组的全部标签页。
- 当前活动 Tab 有清晰、强对比的高亮状态。
- 点击任意一行，激活对应标签页。
- 没有分组的标签页显示在单独的 Ungrouped 区域。
- 标签页的新增、关闭、切换、改名、分组变化应自动反映在侧边栏中。

这是一个视觉与交互 Demo，优先让用户在自己的 Chrome 里加载后看到效果并试用；不要扩展成完整的标签管理器。

## 3. 视觉规格

### 整体布局

- Side Panel 宽度自适应 Chrome，主要按约 300–380px 的可用宽度设计。
- 顶部标题：`Tab Workspace`。
- 标题附近显示轻量说明：`此窗口`。
- 下方提供搜索框，按可见标签标题过滤。
- 页面背景简洁、低对比；分组卡片应是最醒目的视觉对象。
- 不做模态框、弹窗式遮罩或花哨动画。
- 支持系统浅色和深色模式（`prefers-color-scheme`），深色模式下仍要保持分组色可辨认。

### 分组颜色

Chrome Tab Group 的颜色值可能为：

`grey`, `blue`, `red`, `yellow`, `green`, `pink`, `purple`, `cyan`, `orange`。

为每一种颜色定义一致的 UI 映射：
- 卡片：明显但柔和的浅色底，填满卡片整个背景区域。
- 标题/标识：使用对应的较深或饱和色。
- Tab row：在卡片内部仍然容易区分；不要把整卡做成刺眼的高饱和纯色。
- 不认识的颜色值要安全回退到中性灰色。

### 标签页行

- favicon（若可用）+ 标题 + 当前活动状态。
- 当前活动 Tab 要比普通行明显：建议浅色/白色独立底、清晰边框或左侧强调条，并显示 `当前` 小标签。
- 普通 Tab 不要用过重边框。
- 很长的标题单行截断，完整标题通过原生 title 属性提供悬停提示。
- 点击一行切换到对应 Tab。
- 搜索时，只显示标题匹配的标签页；没有匹配项显示友好的空状态。
- 无分组标签显示在单独的中性卡片中。

## 4. 实现范围与允许改动文件

只允许新增或修改以下文件：

1. 修改 `manifest.json`。
2. 新建 `background/service-worker.js`。
3. 新建 `sidepanel/index.html`。
4. 新建 `sidepanel/sidepanel.js`。
5. 新建 `sidepanel/sidepanel.css`。

不要修改：
- `src/content.js`（现有红框与回复检测必须保持原样）。
- `src/auto-approve.js`（该文件目前属于未合并 PR #5，不在本分支基线中）。
- `README.md`。
- `docs/PLAN.md` 或本任务文件。
- 任何其他文件，除非实现确实无法完成；如有必要，先在报告中说明，不要擅自扩大范围。

保持项目原有风格：Manifest V3、原生 JavaScript、无构建步骤、无第三方依赖。不要引入 React、Vue、打包器或 CDN。

## 5. Manifest 与 API 设计

### 必须保留

- `manifest_version: 3`。
- 现有名称、版本（本 Demo 分支不做版本号变更）和描述。
- 现有 `storage` 权限。
- 现有 content_scripts 的匹配站点、文件和运行方式，不能改动。
- 不要把本分支的实现依赖在 PR #5 上。

### 增加的 Manifest 能力

- 增加 `sidePanel` 和 `tabGroups` 到必要的 `permissions`。
- 将 `tabs` 放进 `optional_permissions`，不要作为安装时的必需权限。
- 声明 `side_panel.default_path` 指向 `sidepanel/index.html`。
- 声明 `background.service_worker` 指向 `background/service-worker.js`。
- 声明一个不带 `default_popup` 的 `action`，标题例如 `Open Tab Workspace`。
- 不要增加 host_permissions，不要扩大 content_scripts 匹配范围。

### 打开 Side Panel

在 service worker 中使用 Chrome Side Panel API 的 `chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true })`，让用户点击扩展工具栏图标打开侧边栏。

不要同时配置 `action.default_popup`，否则会和点击图标打开 Side Panel 的行为冲突。

需要捕获并妥善记录 API 初始化错误；不得让初始化错误影响现有 content script。

### 权限和隐私

`tabs` 是可选权限，因为标题、URL 和 favicon 属于较敏感的标签元数据。侧边栏首次打开时：

- 使用 `chrome.permissions.contains({ permissions: ["tabs"] })` 检查是否已授权。
- 没有授权时，仍然显示分组、分组颜色、标签页数量、当前活动状态；标签名可暂时用 `标签页 1`、`标签页 2` 这样的回退文字，favicon 使用本地占位图形/文字，不要读取或猜测 URL。
- 显示一个清楚、简短的权限说明和按钮，例如：`启用网页标题和图标`。
- 只有用户点击这个按钮时，才在该点击处理函数内调用 `chrome.permissions.request({ permissions: ["tabs"] })`。
- 获得授权后重新读取 Tab 数据并渲染标题与 favicon。
- 用户拒绝授权时，功能仍可用：可切换标签页、看分组和数量，只是不能看到完整标题和图标。
- 不要把标题、URL、favicon URL 或标签页清单写入 storage、日志、网络或任何服务器；只在侧边栏内存中使用。
- 搜索功能没有读取标题权限时，应显示权限提示或禁用搜索，不要假装搜索有效。

`tabGroups` 用于读取分组标题和颜色；`tabs` 用于当前窗口 Tab 查询、激活标签和（获准后）读取标题/URL/favicon。只查询当前窗口，不要收集其他窗口的标签页。

## 6. 当前窗口的数据和交互

### 加载数据

建议流程：
1. 查询最后聚焦窗口的活动 Tab，取得 `windowId`。
2. 用 `chrome.tabs.query({ windowId })` 查询该窗口的标签页。
3. 用 `chrome.tabGroups.query({ windowId })` 查询该窗口的分组。
4. 根据 `tab.groupId` 把标签页映射到分组；`groupId === -1` 或没有分组的 Tab 归入 Ungrouped。
5. 保留 Chrome 的 Tab 顺序（`tab.index`）；分组卡片按组内第一个 Tab 的位置排序。
6. 当前活动标签由 `tab.active` 决定。

如果查询不到活动窗口或 API 返回异常，显示可理解的空状态/错误提示，不要让页面白屏。

### 点击切换

点击 Tab 行时，只调用：
`chrome.tabs.update(tabId, { active: true })`。

本 Demo 只显示侧边栏所属的当前窗口，因此不实现跨窗口管理，不需要新增 `windows` 权限。

### 更新机制

在侧边栏中监听适当的 Chrome 事件，并做轻量 debounce 后重新读取和渲染：
- `chrome.tabs.onActivated`
- `chrome.tabs.onCreated`
- `chrome.tabs.onUpdated`
- `chrome.tabs.onMoved`
- `chrome.tabs.onRemoved`
- `chrome.tabs.onAttached` / `chrome.tabs.onDetached`（如适用）
- `chrome.tabGroups.onCreated`
- `chrome.tabGroups.onUpdated`
- `chrome.tabGroups.onRemoved`

也可以在侧边栏重新变为可见时刷新一次。

避免为每个事件立即触发多次完整渲染；使用一个可清理的短 debounce timer。避免重复注册监听器。

### 分组展开/收起

可以在侧边栏卡片内部提供展开/收起按钮，但第一版只改变 Side Panel 内的显示，不要修改 Chrome 原生 Tab Group 的 collapsed 状态。按钮和状态要有正确的 aria 属性。

## 7. 安全与代码质量

- 所有页面文字（包括 Tab 标题、Group 标题）都使用 `textContent` 或 DOM 属性安全插入。
- 不要用 `innerHTML` 拼接标签标题、URL 或分组名称。
- 不要使用 `eval`、`new Function`、远程脚本、CDN、第三方依赖。
- 不要创建 content script 去读取浏览网页 DOM；本功能只使用 Chrome Tabs / TabGroups API。
- 不要访问或操作页面正文内容。
- 不要自动关闭、移动、重组、固定、创建 Tab；第一版只读分组与标签信息、激活用户点击的 Tab，以及在侧边栏内展开/收起卡片。
- 不要引入 service worker 以外的后台轮询。
- API 调用使用 Promise/async-await，并处理权限缺失、无效 Tab ID、窗口关闭、API 拒绝等情况。
- 不能因为 Side Panel 代码异常而破坏现有 Relay content script。

## 8. 自测和验收标准

完成后逐项报告：

### 文件与 Manifest
- [ ] `manifest.json` 可解析为合法 JSON。
- [ ] 仍然是 Manifest V3。
- [ ] 现有 content_scripts 的 matches、js、run_at 与基线完全一致。
- [ ] 保留现有 `storage` 权限；新增 `sidePanel`、`tabGroups`；`tabs` 是 optional permission。
- [ ] 没有新增 host_permissions、外部库、CDN 或打包步骤。
- [ ] service worker 能正常注册；点击工具栏图标可打开 Side Panel。

### 视觉与行为
- [ ] 当前窗口内至少有两个分组时，显示两个独立的完整彩色卡片。
- [ ] 每个卡片整块背景都使用对应分组色的浅色版本，不只是标题色条。
- [ ] 支持 Chrome 的九种分组颜色；未知值有中性回退。
- [ ] 分组标题、Tab 数量、Tab 顺序正确。
- [ ] Ungrouped 标签显示在独立区域。
- [ ] 当前活动 Tab 有明显高亮。
- [ ] 点击普通 Tab 行后，Chrome 实际切换到该 Tab。
- [ ] 切换活动 Tab 后，侧边栏活动状态更新。
- [ ] 新建、关闭、移动 Tab，或修改分组名称/颜色后，侧边栏自动更新。
- [ ] 展开/收起只影响面板自身，不修改原生 Group 状态。
- [ ] 搜索能过滤标题；无匹配时有空状态。

### 权限与隐私
- [ ] 未授权 `tabs` 时仍能显示分组、数量、活动状态并切换 Tab。
- [ ] 点击授权按钮后才弹出 `tabs` 权限请求。
- [ ] 用户拒绝授权时不会报错或白屏。
- [ ] 授权后标题与 favicon 显示正确。
- [ ] 不把 Tab 信息写入 storage、日志或网络请求。
- [ ] 没有读取网页正文，也没有新增网站权限。

### 回归
- [ ] `src/content.js` 未修改。
- [ ] 现有 Relay 红框、快捷键和回复检测逻辑未修改。
- [ ] Node 可用时，对所有新增 JS 运行 `node --check`。
- [ ] 用脚本解析 Manifest JSON。
- [ ] 真实 Chrome 测试项目必须明确标记为“已验证”或“未验证”；不能把 DOM stub 测试说成真实浏览器测试。

## 9. Git 与提交要求

- 当前分支已经存在：`muse/tab-workspace-demo`。继续在此分支提交，不要再创建分支。
- 只提交第 4 节允许的代码文件；本任务文档由项目维护者预先放入分支，不要修改它。
- 提交信息使用英文，一句话描述改动。
- 创建一个普通 PR（不是 Draft），base 为 `main`，head 为 `muse/tab-workspace-demo`。
- **不要合并 PR**。
- 不要修改或关闭 PR #5。

## 10. 最终报告格式

1. 分支名、起始 SHA、最新提交 SHA。
2. 新建/修改文件清单，每个文件说明职责。
3. 实现的 UI 和交互说明。
4. 权限请求方式与未授权时的降级行为。
5. 自测结果：逐条列出已通过、未通过、未验证。
6. 真实 Chrome 测试是否完成；未测试的项目必须明确写出。
7. 未实现的功能、已知限制、需要用户手动验证的事项。
8. PR 链接；确认 PR 未合并。
