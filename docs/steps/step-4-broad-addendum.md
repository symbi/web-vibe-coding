# 第 4 步补充（4d-addendum）：放宽危险清单，以本文件为准

> 给 Muse 的任务指令。**先读 `docs/steps/step-4-broad.md`，再读本文件。凡两者冲突，以本文件为准。** 基线、分支名（`muse/step-4-broad`）、Git 步骤、报告格式都沿用原任务书。
> 如果你已经按原任务书开工，请直接按本文件调整后再提交；如果已经推送，请在同一分支追加一个提交。

## 背景

用户明确表示：合并、推送（包括直接推到主分支）、workflow、发布版本、批准别人的 PR、新建仓库、修改 `.github/` 目录与各类文件、webhook，都可以自动批准。
**仍然保留给用户本人点击的，只有"无法撤回"和"交出账号钥匙"这两类。** 其余安全底线（账号与所有者必须是 `symbi`、读不懂就不点、熔断、日志只含原因代码）不变。

## 要求（覆盖原任务书中的对应内容）

### 1. 危险清单 `DENY_KEYWORDS` 改为只含以下关键词

`delete, remove, force, transfer, visibility, secret, token, key, ssh, gpg, oauth, collaborator, invite, permission, admin, setting, protection, ruleset`

- 原任务书里的这些关键词**全部删除**：`merge, close, reopen, archive, unarchive, workflow, webhook, release, publish, fork, rename, environment, pages, dispatch, deploy, lock, dependabot, codeowners, approve`。
- **删除**"创建仓库"那条独立规则（`/(create|new|add).*repositor/i`）以及对应的 `kw=create-repo` 日志。
- 命中时仍为 `denied-by-list`，`kw=` 仍只输出 `DENY_KEYWORDS` 数组里的常量。

### 2. 分支规则放开

- `PROTECTED_BRANCHES` 改为空数组 `[]`，注释写明"用户明确同意直接推送到主分支，如需恢复保护在此填入"。分支不再因为是 `main`、`master`、`HEAD` 而拒绝，`branch-protected` 原因代码不再产生（保留代码路径，数组为空即可）。
- **推送/更新文件类动作读不到分支字段不再拒绝**（原来是 `field-missing`）。
- `Base` 字段**不再要求**必须是 `main`，删除 `base-not-main` 这一条检查。

### 3. 路径规则放开

- `DENY_PATH_PREFIXES` 改为空数组 `[]`，注释写明"用户明确同意修改 `.github/` 等路径"。
- **删除** `CODEOWNERS` 文件名检查。
- **保留**含 `..` 路径段即拒绝（`path-denied`）。
- 多文件相关保留：序号必须连续、截断迹象即拒绝、**必须至少有一个路径**（`field-missing`）。`MAX_FILES_PER_PUSH` 改为 `100`。

### 4. 熔断

- `MAX_CLICKS_PER_HOUR` 改为 `60`（一次大任务可能连续弹出很多张卡），其他熔断行为不变。

### 5. 不变的底线

账号必须是 `symbi`；仓库所有者必须是 `symbi`；非 GitHub 授权框不点；缺必需字段不点；没有仓库字段的卡片，只有只读动作才放行；点击后验证与 `click-ineffective` 不重试；失联清理；日志不含任何字段的值。

## 验收标准（替换原任务书中对应项）

- [ ] 账号、所有者均为 `symbi`，任意仓库名：`Merge a pull request`、`Approve a pull request review`、`Create a GitHub release`、`Run a workflow`（Action 里带 workflow）、`Create a GitHub repository`、`Close an issue`：**都点击**，日志 `clicked`
- [ ] 推送文件到分支 `main`，路径 `.github/workflows/ci.yml`：**点击**
- [ ] 推送文件时没有分支字段：**点击**（有路径的前提下）
- [ ] 创建 PR 的 `Base` 为 `develop`：**点击**
- [ ] `Delete a branch`、`Force push`、`Create a secret`、`Add a deploy key`、`Add a collaborator`、`Change repository visibility`、`Transfer repository`、`Update branch protection`、`Create a repository ruleset`、`Create a personal access token`：**都不点**，`denied-by-list`，`kw=` 为数组里对应的常量
- [ ] 路径含 `..`：不点，`path-denied`
- [ ] 多文件：序号缺号、重复、截断迹象：不点，`field-missing`；101 个文件：不点，`too-many-files`；100 个：可以点
- [ ] 推送类动作没有任何路径：不点，`field-missing`
- [ ] 所有者不是 `symbi`：不点，`repo-not-allowed`；账号不是 `symbi`：不点，`account-mismatch`
- [ ] 没有仓库字段：Action 为 `Get user profile` 点击；Action 为 `Create something` 不点，`field-missing`
- [ ] 非 GitHub 授权框：不点，`not-github-card`
- [ ] 熔断：第 61 次点击前触发暂停并显示 `paused (rate limit)`
- [ ] 原有回归全部通过：默认开启、暂停/恢复、点击无效不重试、失联清理
- [ ] 断言：所有日志都不含测试里放入的账号、仓库名、分支名、文件路径、Action 文字；`kw=` 之后只能是 `DENY_KEYWORDS` 里的常量
- [ ] 凡是无法在真实 Chrome 里验证的，请如实标为"未验证"

## 报告里额外说明

- 删除或清空了哪些常量，`DENY_KEYWORDS` 的最终内容
- 确认 `src/content.js` 和 Tab Workspace 文件未改动
