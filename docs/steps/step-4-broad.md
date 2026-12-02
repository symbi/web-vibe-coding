# 第 4 步补丁四（4d-broad）：改为"危险清单"模式——除危险动作外，自己账号下的 GitHub 修改都自动批准

> 给 Muse 的任务指令。
> **基线：** 先看 `muse/step-4-multifile` 对应的 PR 是否已合并。
> - 已合并：从最新 `main` 新建分支 `muse/step-4-broad`。
> - 没合并：从 `muse/step-4-multifile` 新建分支 `muse/step-4-broad`，PR 的 base 选 `muse/step-4-multifile` 并在描述里写明"依赖该 PR"。
> 开**普通 PR（不是 Draft）**，**不要合并**。
> 开始前先读 `README.md`、`docs/PLAN.md`，以及 `docs/steps/` 下所有 `step-4-*.md`。

## 背景

用户明确要求：不想一类一类收集或放行，希望自己账号下的 GitHub 修改基本都自动点 Allow，只把真正危险的留给本人。所以判定方式从"动作必须在白名单里"改为"动作不在危险清单里就放行"。
**安全底线不变：账号与仓库所有者必须是 `symbi`；保护分支、`.github/` 路径、危险动作、读不懂就不点、熔断、日志只含原因代码，全部保留。**

## 只改这些文件

1. `manifest.json`：只把 `version` 改为 `"0.5.0"`
2. `src/auto-approve.js`

不要创建别的文件，不要改 `src/content.js`、`README.md`、`docs/`，不要改 Tab Workspace 相关的任何文件。

## 要求

### 1. 判定规则改写（全部满足才点，任何一条不满足 → 不点）

1. `Action` 不命中危险清单（见第 2 条）。
2. `Account` 等于 `ALLOWED_ACCOUNT`（`symbi`，不区分大小写）。
3. **去掉**"`Action` 必须命中 `ALLOWED_ACTION_PATTERNS`"这一条要求，以及 `ALLOWED_REPOS` 仓库名单；改为：
   - 若卡片有 `Repository owner` 字段：必须属于 `ALLOWED_OWNERS`（`["symbi"]`）；`Repository` 字段只需存在（不再限定具体仓库名）。
   - 若卡片完全没有仓库相关字段：仅当 `Action` 命中**只读动作模式**（`/^(get|list|search|read|fetch|view)\b/i`）时放行；否则拒绝，原因代码 `field-missing`。
4. 对推送/更新文件类动作和创建分支类动作，保留现有的分支规则（受保护分支不点；推送/更新文件类读不到分支字段不点）和路径规则（含多文件：每个路径逐个检查、序号连续、截断迹象、`MAX_FILES_PER_PUSH`）。"推送/更新文件类"的识别模式请放宽为覆盖 `push`、`commit`、`update`、`create`、`add`、`upload` 与 `file`、`files`、`content` 的组合（沿用现有写法并补充）。
5. 若出现 `Base` 字段：值必须是 `main`（保持现有规则，用于创建 PR）。

### 2. 危险清单

- 把危险关键词放进一个常量数组 `DENY_KEYWORDS`，并用它构造正则（不区分大小写，匹配 `Action` 文字）。数组内容：
  `merge, delete, remove, close, force, reopen, transfer, archive, unarchive, visibility, secret, token, key, collaborator, permission, setting, workflow, webhook, release, publish, fork, invite, admin, protection, rename, ruleset, environment, pages, dispatch, deploy, lock, dependabot, codeowners, oauth, ssh, gpg, approve`
- 另加一条独立规则：`Action` 匹配 `/(create|new|add).*repositor/i`（创建仓库）→ 拒绝。
- 命中时的原因代码仍为 `denied-by-list`。

### 3. 路径规则补充

- `DENY_PATH_PREFIXES` 保持 `[".github/"]`。
- 新增：规范化后的路径，若其**文件名**（最后一段）等于 `codeowners`（不区分大小写），也拒绝，`path-denied`。

### 4. 日志

- `denied-by-list` 的那一行日志，允许附带命中的**关键词**，写成 `kw=<关键词>`；关键词**必须取自 `DENY_KEYWORDS` 数组里的常量**（命中后用数组里的字符串输出，不要输出从卡片里截取的文字）。例如：`[Relay-Approve] denied-by-list kw=merge at=14:32:07`。
- 创建仓库规则命中时输出 `kw=create-repo`（固定常量）。
- 其余日志仍然**绝对不得**输出任何字段的值（账号、仓库名、分支名、文件路径、Action 文字等）。

### 5. 其余一律不变

默认开启、暂停快捷键、徽标、熔断、点击间隔、点击验证、`WeakSet` 去重、失联清理都**不要改动**。`ALLOWED_ACTION_PATTERNS` 和 `ALLOWED_REPOS` 这两个常量如果已无用，请删除并清理引用，不要留下死代码。

### 6. 仍然禁止

`eval`、远程脚本、`innerHTML` 拼接、保存或输出卡片内容、第三方库、新增权限、新增站点。

## 验收标准（Muse 用 DOM 桩 / 虚拟时钟自测）

- [ ] `manifest.json` 合法，`version` 为 `0.5.0`，权限与站点匹配不变
- [ ] 账号 `symbi`、所有者 `symbi`、仓库 `some-new-repo`（不在原名单里）、Action `Create an issue comment`：**点击**，日志 `clicked`
- [ ] 创建 PR、创建分支、推送单个文件、推送多个文件（分支 `muse/x`）：都点击
- [ ] Action 含 `Merge`、`Delete`、`Force push`、`Close`、`Update branch protection`、`Approve a pull request review`、`Create a workflow dispatch`：都不点，`denied-by-list`，日志含对应的 `kw=` 常量
- [ ] `Create a GitHub repository`：不点，日志 `kw=create-repo`
- [ ] 仓库所有者不是 `symbi`：不点，`repo-not-allowed`
- [ ] 账号不是 `symbi`：不点，`account-mismatch`
- [ ] 推送目标分支是 `main` / `refs/heads/main` / `HEAD`：不点，`branch-protected`
- [ ] 文件路径在 `.github/` 下，或文件名是 `CODEOWNERS`（含 `docs/CODEOWNERS`、`.GITHUB/CODEOWNERS`）：不点，`path-denied`
- [ ] 多文件卡片中有一个文件在 `.github/` 下：不点，`path-denied`
- [ ] 完全没有仓库字段、Action 为 `Get user profile`：点击；Action 为 `Create something` 且没有仓库字段：不点，`field-missing`
- [ ] 推送类动作缺 `File path` 或缺分支字段：不点，`field-missing`
- [ ] `Base` 为 `develop`：不点，`base-not-main`
- [ ] 非 GitHub 授权框：不点，`not-github-card`
- [ ] 原有回归全部通过：默认开启、暂停/恢复、熔断、点击无效不重试、失联清理、多文件的序号连续与截断迹象与 `too-many-files`
- [ ] 断言：所有日志都不含测试里放入的账号、仓库名、分支名、文件路径、Action 文字；`kw=` 之后出现的内容必须全部是 `DENY_KEYWORDS` 里的常量或 `create-repo`
- [ ] 凡是无法在真实 Chrome 里验证的，请如实标为"未验证"

## Git 步骤

1. 按上面"基线"说明创建分支 `muse/step-4-broad`
2. 提交信息用英文，一句话
3. 推送后开**普通 PR（不是 Draft）**；**不要合并**。如果无法开 PR，只推送分支并说明原因

## 报告格式

- 分支名、基线、最新提交 SHA
- 创建/修改的文件清单，每个一句话
- 对照"验收标准"逐条回答：已验证 / 未验证（以及为什么）
- 删除了哪些常量
- 没做的事、不确定的地方、偏离指令的地方
- PR 链接（若无法创建，说明原因）
