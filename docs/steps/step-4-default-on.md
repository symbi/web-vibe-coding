# 第 4 步补丁二（4b-default-on）：自动批准默认开启，取消 2 小时过期

> 给 Muse 的任务指令。**先确认 PR #8（`muse/step-4-fix`）是否已合并：**
> - 如果已合并：从最新 `main` 新建分支 `muse/step-4-default-on`。
> - 如果**还没合并**：从 `muse/step-4-fix` 新建分支 `muse/step-4-default-on`，PR 的 base 选 `muse/step-4-fix`，并在 PR 描述里写明"依赖 PR #8"。
> 开**普通 PR（不是 Draft）**，**不要合并**。
> 开始前先读 `README.md`、`docs/PLAN.md`、`docs/steps/step-4-auto-approve.md`、`docs/steps/step-4-fix.md`。

## 背景

用户实测觉得"打开自动批准、2 小时过期"太麻烦，要求：**默认永久开启，不需要按任何键，不要过期。**
安全边界保持不变：白名单、拒绝清单、分支和路径规则、熔断、点击验证、日志只含原因代码，**一律不改**。变化的只有"开关和过期"这一层。

## 只改这些文件

1. `manifest.json`：只把 `version` 改为 `"0.4.2"`，其他不动
2. `src/auto-approve.js`

不要创建别的文件，不要改 `src/content.js`、`README.md`、`docs/`，不要改 Tab Workspace 相关的任何文件。

## 要求

### 1. 默认开启，去掉过期

- **页面加载后自动开启**：不再需要用户按键。初始状态为"开"，直接 `startObserver()`、显示徽标。
- 删除 `AUTO_APPROVE_TTL_MS` 以及所有与过期相关的逻辑（每秒检查是否过期、`expired` 日志、`relay.autoApproveUntil` 键的读写）。
- 保留每秒一次的定时器，**只用来检查 `isContextValid()`**（失联后安静关闭），不再做过期判断。

### 2. 用户暂停开关（`Option+Shift+A` 的新含义）

- 快捷键保持 `Option+Shift+A`（`event.code === "KeyA"`，`altKey` 且 `shiftKey`，捕获阶段，忽略 `event.repeat`，`preventDefault()`），但含义改为**暂停 / 恢复**。
- 暂停状态存在 `chrome.storage.local` 的键 `relay.autoApproveOff`（布尔值）：`true` = 用户暂停；不存在或 `false` = 开启（默认）。
- 暂停时：停止观察器，不点任何卡片。恢复时：重新开始观察并立即扫描一次。
- 监听 `chrome.storage.onChanged`，多个 Muse 标签页之间同步暂停状态。
- 页面加载时读取一次 `relay.autoApproveOff`，已暂停则保持暂停。
- 所有 `chrome.storage` 调用继续用 `try/catch` 和 `lastError` 处理。**读取失败或超时一律按"默认开启"处理**（不要因为读取失败而卡在关闭状态），初始化不要等待存储读取完成才开始工作：先开启，读到"已暂停"再关闭。

### 3. 徽标（常驻，不挡点击）

- 开启时：`Auto-approve ON`。
- 用户暂停时：`Auto-approve OFF (Option+Shift+A to resume)`（样式要比"开"更暗淡一些，但仍然可见）。
- 熔断暂停时：`Auto-approve paused (rate limit)`。
- 徽标仍在 Shadow DOM 里，`position: fixed`、`pointer-events: none`、最高层级。

### 4. 熔断行为微调

- 一小时内点击达到 `MAX_CLICKS_PER_HOUR` 时：停止观察、显示 `paused (rate limit)`，**仅在内存中暂停**（`paused = true`），**不要写 `relay.autoApproveOff`**。页面刷新后恢复，或用户按 `Option+Shift+A` 手动恢复（恢复时同时清除熔断状态并清空点击时间戳）。

### 5. 其余一律不变

白名单与拒绝清单、`PROTECTED_BRANCHES`、`DENY_PATH_PREFIXES`、`.github/` 与 `..` 路径规则、点击间隔、点击后验证（`click-ineffective`）、`WeakSet` 去重、失联清理、日志规则（只含原因代码和时间）都**不要改动**。
日志允许的原因代码里**去掉** `expired`，其余不变。

### 6. 仍然禁止

`eval`、远程脚本、`innerHTML` 拼接、保存或输出卡片内容、第三方库、新增权限、新增站点。

## 验收标准（Muse 用 DOM 桩 / 虚拟时钟自测）

- [ ] `manifest.json` 合法，`version` 为 `0.4.2`，权限与站点匹配不变
- [ ] **不按任何键**：页面加载后出现徽标 `Auto-approve ON`，出现合规卡片（账号 `symbi`、仓库 `remember`、Action `Create or update a GitHub file`、`Branch or ref` 为 `muse/x`、`File path` 为 `tasks/a.md`）时点击 Allow，日志 `clicked`
- [ ] 虚拟时钟快进超过 3 小时：仍然开启，仍然可以点击（没有任何过期逻辑残留）
- [ ] 按 `Option+Shift+A`：暂停，徽标变为 OFF 样式，合规卡片**不点**
- [ ] 再按一次：恢复，立即扫描，合规卡片被点击
- [ ] 一个标签页暂停，另一个 Muse 标签页同步暂停和恢复
- [ ] 存储读取失败（桩里让 `chrome.storage.local.get` 报错或不回调）：**仍然是开启状态**，可以点击
- [ ] 刷新页面后，用户暂停的状态保持
- [ ] 熔断：超过上限后暂停并显示 `paused (rate limit)`；`relay.autoApproveOff` 未被写入；按 `Option+Shift+A` 恢复；点击时间戳已清空
- [ ] 拒绝类场景全部回归通过：仓库不在白名单、账号不对、含 merge/delete/force 的动作、路径在 `.github/` 下、分支为 `main`/`refs/heads/main`/`HEAD`、缺字段、非 GitHub 授权框
- [ ] 点击无效不重试（`click-ineffective`）、失联后徽标和观察器安静清理
- [ ] 断言：所有日志都不含测试里放入的账号、仓库名、分支名、文件路径、Action 文字，且不再有 `expired` 日志
- [ ] 凡是无法在真实 Chrome 里验证的，请如实标为"未验证"

## Git 步骤

1. 按上面开头说明的两种情况选择基线，创建分支 `muse/step-4-default-on`
2. 提交信息用英文，一句话
3. 推送后开**普通 PR（不是 Draft）**；**不要合并**。如果无法开 PR，只推送分支并说明原因

## 报告格式

- 分支名、基线（`main` 还是 `muse/step-4-fix`）、最新提交 SHA
- 创建/修改的文件清单，每个一句话
- 对照"验收标准"逐条回答：已验证 / 未验证（以及为什么）
- 没做的事、不确定的地方、偏离指令的地方
- PR 链接（若无法创建，说明原因）
