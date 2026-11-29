# 第 4 步补丁（4a-fix）：认识真实卡片的字段名，并拦截 .github 路径

> 给 Muse 的任务指令。**PR #5 已合并**，所以这次要**从最新的 `main` 新建分支 `muse/step-4-fix`，开一个新的普通 PR（不是 Draft）指向 `main`，不要合并。**
> 开始前先读 `README.md`、`docs/PLAN.md`、`docs/steps/step-4-auto-approve.md`。

## 背景（真实卡片）

用户实测：开启自动批准后，Muse 弹出的这张卡片**没有被点击**。真实卡片的字段（值为示意）：

| 标签 | 值 |
|---|---|
| Action | Create or update a GitHub file |
| Account | symbi |
| Branch or ref | muse/m1b-data-levels |
| Repository owner | symbi |
| Repository | remember |
| File path | tasks/README.md |
| Commit | （一串提交哈希） |

当前代码只认标签 `Branch`，而真实标签是 **`Branch or ref`**。于是对"推送/更新文件"类动作，代码读不到分支，按"读不到就不点"拒绝（原因代码 `field-missing`）。这是任务书里字段名猜错造成的，失败方向（不点）是正确的。

同时发现一个遗漏：当前规则只检查 `Action`，**不检查文件路径**，所以修改 `.github/workflows/` 下的文件也可能被自动批准，需要拦截。

## 只改这些文件

1. `manifest.json`：只把 `version` 改为 `"0.4.1"`，其他不动
2. `src/auto-approve.js`

不要创建别的文件，不要改 `src/content.js`、`README.md`、`docs/`，不要改 Tab Workspace 相关的任何文件。

## 要求

### 1. 认识真实标签

- `KNOWN_LABELS` 新增：`"Branch or ref"`、`"File path"`、`"Commit"`。
- 分支值的来源：`fields.Branch` 若存在则用它，否则用 `fields["Branch or ref"]`。
- 分支值判断前先规范化：去首尾空白、转小写、去掉开头的 `refs/heads/`。
- `PROTECTED_BRANCHES` 新增 `"head"`（用来拦截值为 `HEAD` 的情况）。判断时对规范化后的值做完全相等比较。
- 其余分支规则不变：推送/更新文件类动作读不到分支 → 拒绝（`field-missing`）；分支是受保护分支 → 拒绝（`branch-protected`）。

### 2. 文件路径规则（新增）

- 文件顶部配置区新增：`DENY_PATH_PREFIXES = [".github/"]`，带注释说明原因（这类路径下的文件可能触发带密钥的自动化流程）。
- 对**推送/更新文件类**动作（`isFilePush`）：
  - 必须读到 `File path`，读不到 → 拒绝（`field-missing`）。
  - 路径规范化：去首尾空白、转小写、去掉开头的 `./` 和 `/`、把反斜杠换成斜杠。
  - 规范化后若以 `DENY_PATH_PREFIXES` 里任一项开头，**或包含 `..` 路径段** → 拒绝，原因代码 `path-denied`。
- 其他动作（创建 PR、创建分支、只读）不要求 `File path`。

### 3. 日志

- 新增允许的原因代码：`path-denied`。
- 仍然**绝对不得**输出任何字段的值（账号、仓库名、标题、分支名、文件路径、Action 文字等），只能输出原因代码和时间。

### 4. 其余行为一律不变

开关、徽标、过期、熔断、点击间隔、点击验证、保护期、`WeakSet` 去重、失联清理等都不要改动。

### 5. 仍然禁止

`eval`、远程脚本、`innerHTML` 拼接、保存或输出卡片内容、第三方库、新增权限、新增站点。

## 验收标准（Muse 用 DOM 桩 / 虚拟时钟自测）

- [ ] `manifest.json` 合法，`version` 为 `0.4.1`，权限与站点匹配不变
- [ ] **按上面"真实卡片"表格构造的卡片（标签用 `Branch or ref`，路径 `tasks/README.md`，分支 `muse/m1b-data-levels`）：点击 Allow，日志 `clicked`**
- [ ] 同一张卡片，分支值为 `main`：不点，`branch-protected`
- [ ] 分支值为 `refs/heads/main`：不点，`branch-protected`
- [ ] 分支值为 `HEAD`：不点，`branch-protected`
- [ ] 路径为 `.github/workflows/ci.yml`：不点，`path-denied`
- [ ] 路径为 `./.GitHub/x`、`/.github/x`、`.github\\x`：不点，`path-denied`
- [ ] 路径为 `docs/../.github/x`：不点，`path-denied`
- [ ] 推送/更新文件类动作没有 `File path` 字段：不点，`field-missing`
- [ ] 推送/更新文件类动作没有任何分支字段：不点，`field-missing`
- [ ] 旧标签 `Branch`（而不是 `Branch or ref`）仍然有效
- [ ] 创建 PR 的卡片（没有分支、没有路径）：仍然可以点击
- [ ] 创建分支的卡片：仍然可以点击（分支不是受保护分支时）
- [ ] 其余原有验收项回归通过（默认关闭、仓库/账号/Action 拦截、点击无效不重试、熔断、过期、失联清理）
- [ ] 断言：所有日志都不含测试里放入的账号、仓库名、分支名、文件路径、Action 文字
- [ ] 凡是无法在真实 Chrome 里验证的，请如实标为"未验证"

## Git 步骤

1. 确认 `main` 已包含 PR #5 的合并，再从最新 `main` 创建分支 `muse/step-4-fix`
2. 提交信息用英文，一句话
3. 推送后开**普通 PR（不是 Draft）**指向 `main`；**不要合并**。如果无法开 PR，只推送分支并说明原因

## 报告格式

- 分支名与最新提交 SHA
- 创建/修改的文件清单，每个一句话
- 对照"验收标准"逐条回答：已验证 / 未验证（以及为什么）
- 没做的事、不确定的地方、偏离指令的地方
- PR 链接（若无法创建，说明原因）
