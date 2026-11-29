# 第 4 步：Muse 上的 GitHub 批准卡片——窄白名单自动批准

> 给 Muse 的任务指令。分支名：`muse/step-4-auto-approve`，开**普通 PR（不是 Draft）**指向 `main`，**不要合并**。
> **前提：PR #4（第 3 步调参二）已合并到 `main`，`manifest.json` 的 `version` 为 `0.3.3`。** 如果不是，请停下并告诉用户。
> 开始前先读 `README.md`、`docs/PLAN.md`、`docs/steps/step-3.md` 到 `docs/steps/step-3-tune2.md`。

## 背景与安全边界（必须读）

Muse 在代用户操作 GitHub 时，页面上会弹出一张批准卡片，标题类似
`Allow Cooper to perform this action on your GitHub account?`，下面列出 `Action`、`Account`、`Repository owner`、`Repository`、`Title`、`Base`、`Draft` 等字段，以及 **Allow** 和 **Deny** 两个按钮。卡片不及时批准会超时，用户希望插件在**严格受限**的范围内替他点 Allow。

**这个按钮是留给用户本人的确认关口，所以本功能必须遵守：**

1. **默认关闭。** 只有用户按快捷键手动打开才生效，并且**自动过期**（见下）。
2. **只点完全符合白名单的卡片。** 任何字段读不到、对不上、结构看不懂，一律**不点**，留给用户自己决定。
3. **危险动作永不自动批准**：合并、删除、强制推送、关闭、权限/设置/密钥/协作者/可见性/工作流等（见"拒绝清单"）。
4. **不读取、保存、输出卡片内容。** 卡片文字只在内存里用来对照白名单；日志里只允许出现"原因代码"，不得出现任何字段的值（账号、仓库名、标题、分支名等）。
5. 失灵时的方向是"不点"。绝不允许因为解析失败而默认放行。

## 只改这些文件

1. `manifest.json`：`version` 改为 `"0.4.0"`，在 `content_scripts` 里新增**第二个**条目：
   - `matches`：`https://muse.ai/*`、`https://*.muse.ai/*`（**只这两项**）
   - `js`：`["src/auto-approve.js"]`，`run_at`：`document_idle`，不开 `all_frames`
   - 不新增任何 `permissions`（已有的 `storage` 足够），不动第一个条目。
2. 新建 `src/auto-approve.js`（独立文件，**不要**改 `src/content.js`）。

不要改 `README.md` 或 `docs/`。

## src/auto-approve.js 要求

整个文件包在一个 IIFE 里，沿用项目的写法：防重复注入标志（用不同于 `content.js` 的名字，如 `relayAutoApproveInjected`）、`isContextValid()` 失联自清理、`try/catch` 包住所有 `chrome.storage` 调用并处理 `lastError`。

### 1. 配置（文件顶部 `const`，带注释，便于用户日后修改）

- `ALLOWED_ACCOUNT = "symbi"`
- `ALLOWED_OWNERS = ["symbi"]`
- `ALLOWED_REPOS = ["remember", "web-vibe-coding"]`
- `ALLOWED_ACTION_PATTERNS`（对 Action 文字做**不区分大小写**的匹配，先去掉首尾空白）：
  - 创建 PR：`/^create a github pull request$/i`
  - 创建分支：`/^create (a )?(github )?branch/i`
  - 推送或更新文件：`/(push|commit|create or update|update|create).*file/i`
  - 只读动作：`/^(get|list|search|read|fetch|view)\b/i`
- `DENY_ACTION_PATTERN`：`/(merge|delete|remove|close|force|reopen|transfer|archive|visibility|secret|token|key|collaborator|permission|setting|workflow|webhook|release|publish|fork|invite|admin)/i`，**优先于**白名单：命中即拒绝。
- `PROTECTED_BRANCHES = ["main", "master", "trunk", "default"]`
- `AUTO_APPROVE_TTL_MS = 2 * 60 * 60 * 1000`（打开后 2 小时自动失效）
- `MAX_CLICKS_PER_HOUR = 20`（熔断：超过则自动关闭并显示"已暂停"）
- `MIN_CLICK_GAP_MS = 2000`
- `SCAN_DEBOUNCE_MS = 300`
- `CLICK_VERIFY_MS = 3000`

### 2. 开关与状态

- 状态存在 `chrome.storage.local` 的键 `relay.autoApproveUntil`（数字，毫秒时间戳；不存在或已过期 = 关闭）。
- 快捷键 `Option+Shift+A`（`event.code === "KeyA"`，`altKey` 且 `shiftKey`，**捕获阶段**，忽略 `event.repeat`，触发时 `preventDefault()`）：关闭时 → 写入 `now + AUTO_APPROVE_TTL_MS`；已开启时 → 删除该键（关闭）。
- 监听 `chrome.storage.onChanged`，多个 Muse 标签页之间状态同步。
- **可见提示**：开启时在页面一角（建议左下角）显示一个小徽标，文字 `Auto-approve ON until HH:MM`（本地时间）；熔断暂停时显示 `Auto-approve paused`。徽标放在 Shadow DOM 里，`position: fixed`、`pointer-events: none`、最高层级，不得挡住点击。关闭或过期时移除。
- 过期要靠定时器（每秒检查一次即可）真正关闭，不能只在下次点击时才判断。

### 3. 找卡片（只按文字，不依赖具体 DOM 结构）

- 只在开关处于开启状态时才扫描。用 `MutationObserver` 监视 `document.body`（`childList` + `subtree`），变化后以 `SCAN_DEBOUNCE_MS` 防抖再扫描；不要在关闭状态下做任何扫描。
- 扫描：遍历 `button` 元素，找到去除空白后文字**恰好等于** `Allow`（不区分大小写）的按钮。
- 从该按钮向上最多 **10 层**祖先，找第一个其文字同时包含 `perform this action on your GitHub account`（不区分大小写）的祖先元素，作为"卡片容器"。找不到 → **忽略这个按钮**（它可能是别的服务的授权框，不是本功能的范围）。
- 容器内必须同时存在文字恰好为 `Deny` 的按钮，否则忽略。
- 用 `WeakSet` 记录已处理过的卡片容器，同一张卡片只处理一次。

### 4. 解析字段

- 取容器的 `innerText`，按换行和制表符拆成片段，去空白、去空串。
- 已知标签：`Action`、`Account`、`Repository owner`、`Repository`、`Title`、`Base`、`Branch`、`Draft`。对每个标签，取它**后面紧跟的下一个片段**作为值（该片段若本身也是已知标签，视为"该字段缺失"）。
- 必须读到：`Action`、`Account`。对仓库相关动作（创建 PR、创建分支、推送/更新文件）还必须读到 `Repository owner` 和 `Repository`。读不到 → 拒绝（原因代码 `field-missing`）。

### 5. 判定（全部满足才点；任何一条不满足 → 不点）

1. `Action` **不**命中 `DENY_ACTION_PATTERN`。
2. `Action` 命中 `ALLOWED_ACTION_PATTERNS` 中至少一条。
3. `Account` 等于 `ALLOWED_ACCOUNT`（不区分大小写）。
4. 对仓库相关动作：`Repository owner` 属于 `ALLOWED_OWNERS`，`Repository` 属于 `ALLOWED_REPOS`（不区分大小写，完全相等，不做包含匹配）。
5. 若出现 `Branch` 字段（或创建分支/推送文件类动作）：其值不在 `PROTECTED_BRANCHES` 里；若是推送/更新文件类动作却读不到 `Branch` 字段 → 拒绝。
6. 若出现 `Base` 字段：值必须是 `main`（创建 PR 的正常目标）。

### 6. 点击

- 距上一次点击不足 `MIN_CLICK_GAP_MS` → 推迟到间隔满足后再处理（最多推迟一次，之后重新扫描）。
- 最近一小时内点击次数达到 `MAX_CLICKS_PER_HOUR` → 立即关闭自动批准（删除状态键），徽标显示 `Auto-approve paused`，不点。
- 满足条件则对 Allow 按钮调用 `.click()`。**不要**伪造 `isTrusted` 事件之外的花样，也不要连续重试。
- 点击后 `CLICK_VERIFY_MS` 毫秒检查该按钮是否仍在页面中：仍在 → 记一条 `click-ineffective` 日志，**不再对这张卡片重试**（已在 `WeakSet` 里）。网站可能忽略脚本点击，这是预期可能出现的情况，必须如实暴露而不是死循环。

### 7. 日志（`console.debug`，前缀 `[Relay-Approve]`）

只允许输出：时间 `at=HH:MM:SS`、结论和**原因代码**。允许的原因代码：`clicked`、`denied-by-list`、`action-not-allowed`、`account-mismatch`、`repo-not-allowed`、`branch-protected`、`base-not-main`、`field-missing`、`not-github-card`、`rate-limited`、`click-ineffective`、`expired`。
**绝对不得**输出任何字段的值（账号、仓库名、标题、分支名、Action 文字等）或卡片文字。

### 8. 仍然禁止

`eval`、远程脚本、`innerHTML` 拼接、保存或输出页面/卡片内容、第三方库、新增权限、新增站点（除上面指定的 muse.ai 条目）。**不要**自动点击 Deny 或除 `Allow` 以外的任何按钮。

## 验收标准（Muse 用 DOM 桩 / 虚拟时钟自测）

- [ ] `manifest.json` 合法，`version` 为 `0.4.0`，`permissions` 仍只有 `storage`；第二个条目只匹配 muse.ai；第一个条目不变
- [ ] 默认关闭：不按快捷键时，出现完全合规的卡片也**不点**
- [ ] 按 `Option+Shift+A` 开启后，出现合规卡片（账号 `symbi`、仓库 `remember`、Action `Create a GitHub pull request`、Base `main`）：**点击 Allow**，日志 `clicked`
- [ ] 仓库不在白名单：不点，`repo-not-allowed`
- [ ] 账号不是 `symbi`：不点，`account-mismatch`
- [ ] Action 含 merge / delete / force 等：不点，`denied-by-list`
- [ ] Action 不在白名单里的陌生动作：不点，`action-not-allowed`
- [ ] 任一必需字段缺失或标签对不上：不点，`field-missing`
- [ ] 标题不含 `perform this action on your GitHub account` 的授权框：不点，`not-github-card`
- [ ] 推送文件类动作的 `Branch` 为 `main`，或读不到 `Branch`：不点
- [ ] `Base` 不是 `main`：不点
- [ ] 同一张卡片只处理一次，点击后按钮仍在：记 `click-ineffective`，不重试
- [ ] 超过 `MAX_CLICKS_PER_HOUR`：自动关闭并显示 paused，不点
- [ ] 开启 2 小时后（虚拟时钟）自动失效，徽标消失
- [ ] 失联后徽标和观察器安静清理，不报错
- [ ] 徽标 `pointer-events: none`，不挡点击
- [ ] 断言：所有日志都不含测试里放入的账号、仓库名、标题、分支名、Action 文字
- [ ] `src/content.js` 的红框检测、快捷键、跨页面同步功能回归通过（本步不得改动该文件）
- [ ] 凡是无法在真实 Chrome 里验证的，请如实标为"未验证"；**特别请说明脚本触发的 `.click()` 是否可能被网站忽略，你无法验证这一点**

## Git 步骤

1. 确认 `main` 已包含 PR #4 的合并（`manifest.json` 的 `version` 为 `0.3.3`），再从最新 `main` 创建分支 `muse/step-4-auto-approve`
2. 提交信息用英文，一句话
3. 推送后开**普通 PR（不是 Draft）**指向 `main`；**不要合并**。如果无法开 PR，只推送分支并说明原因

## 报告格式

- 分支名与最新提交 SHA
- 创建/修改的文件清单，每个一句话
- 对照"验收标准"逐条回答：已验证 / 未验证（以及为什么）
- 所有配置常量的当前值
- 没做的事、不确定的地方、偏离指令的地方
- PR 链接（若无法创建，说明原因）

## 已知风险（供审查参考）

- 网站可能只认真人点击而忽略脚本点击；此时功能表现为"不生效"，不会造成危害。
- 卡片文字或标签改版后，解析会失败并进入"不点"，需要用户提供新卡片的 HTML 后更新。
- 白名单里的 Action 文字是根据一张卡片（创建 PR）推断的，创建分支、推送文件的实际卡片文案尚未见到，需要用户遇到时截图后校正。
