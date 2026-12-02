# 第 4 步补充三（4d-addendum3）：放行"删除单个文件"

> 给 Muse 的任务指令。读完 `step-4-broad.md`、`step-4-broad-addendum.md`、`step-4-broad-addendum2.md` 后读本文件。**凡冲突，以本文件为准。**
> 在 `muse/step-4-broad` 分支**追加一个提交**，更新已有的 PR；如果该分支还没推送，直接把本文件的改动一并做进去。版本号仍为 `0.5.0`，不新开 PR，不合并。

## 背景（真实卡片）

用户在真实卡片上看到 `Delete a GitHub file`（账号 `symbi`，仓库 `remember`，分支 `muse/m5b-500-playable`，字段 `File path`、`Content`），被危险清单里的 `delete` 拦下（日志 `denied-by-list`）。Muse 在做的 M5b 要把关卡文件从一个目录搬到另一个目录，每搬一个文件就弹一张删除卡，用户需要一张张手动点。
用户明确同意放行。理由：删除仓库里的**单个文件**可以从 Git 历史恢复，属于可撤回操作；真正不可撤回的（删除仓库、分支、标签、版本发布、密钥等）仍然拦截。

## 要求

### 1. 新增一个"删除单个文件"的例外，仅此一种

- 新增常量 `ALLOWED_DELETE_ACTION_PATTERN = /^delete (a |an )?(github )?files?( from github)?$/i`。它**必须匹配整个 `Action` 文字**（首尾锚定），对 `Action` 先做空白归一化再匹配。
- 判定流程中，危险清单检查改为：
  - 若 `Action` 完整匹配 `ALLOWED_DELETE_ACTION_PATTERN` → **不因 `delete` 关键词拒绝**（这一条动作视为已通过危险清单）；
  - 否则照旧用 `DENY_KEYWORDS` 检查。
- **不得**放宽任何其他含 `delete` 的动作。尤其以下必须继续拒绝：`Delete a branch`、`Delete a GitHub repository`、`Delete a tag`、`Delete a release`、`Delete a secret`、`Delete a GitHub file and a branch`（多出来的词使它不能完整匹配）、`Delete files and repository`。
- 其余检查对这类动作**照常生效**：`Account` 必须是 `symbi`；`Repository owner` 必须是 `symbi` 且 `Repository` 字段存在（否则 `repo-not-allowed` 或 `missing-repo-fields`）；`File path`（若读到）规范化后含 `..` 路径段则拒绝，`path-denied`。
- 删除文件例外**只对 `delete` 这一个关键词生效**。如果 `Action` 文字里还命中其他危险关键词，仍然拒绝（由于是整句锚定匹配，这种情况在实际中不应出现）。

### 2. 日志

- 通过该例外的卡片，正常点击后输出 `clicked`。
- 仍然**绝对不得**输出任何字段的值（账号、仓库名、分支名、文件路径、Action 文字、`Content` 内容等）。
- 不新增原因代码。

### 3. 注释

在文件顶部的配置区，给 `ALLOWED_DELETE_ACTION_PATTERN` 加注释说明：用户明确同意放行"删除单个文件"，因为它可从 Git 历史恢复；其他删除类动作仍然拦截。

### 4. 其余不变

默认开启、暂停快捷键、徽标、熔断、点击间隔、点击验证、失联清理、危险清单（除上述单个例外）、账号和所有者必须是 `symbi`、日志规则都不要改动。

## 验收标准（新增项）

- [ ] 账号、所有者均为 `symbi`，仓库 `remember`，Action 为 `Delete a GitHub file`，带 `File path`、`Content` 字段（`Content` 里放一段较长的文字）：**点击**，日志 `clicked`
- [ ] Action 为 `Delete a file`、`Delete files from GitHub`、`Delete a GitHub file`（大小写不同）：**点击**
- [ ] Action 为 `Delete a branch`、`Delete a GitHub repository`、`Delete a tag`、`Delete a release`、`Delete a secret`、`Delete a GitHub file and a branch`、`Delete files and repository`：**都不点**，`denied-by-list`，`kw=delete`
- [ ] `Delete a GitHub file` 但所有者不是 `symbi`：不点，`repo-not-allowed`；账号不是 `symbi`：不点，`account-mismatch`
- [ ] `Delete a GitHub file` 且 `File path` 含 `..` 段：不点，`path-denied`
- [ ] `Delete a GitHub file` 缺 `Repository owner`/`Repository`：不点，`missing-repo-fields`
- [ ] 其余所有原有验收项回归通过（危险清单仍拦截 `force`、`secret`、`token`、`key`、`collaborator`、`visibility`、`transfer`、`protection`、`ruleset` 等）
- [ ] 断言：所有日志都不含测试里放入的账号、仓库名、分支名、文件路径、Action 文字、`Content` 文字
- [ ] 凡是无法在真实 Chrome 里验证的，请如实标为"未验证"

## 报告里额外说明

- 例外的最终正则，以及它没有放行的其他删除类动作的测试结果
- 确认 `src/content.js` 和 Tab Workspace 文件未改动
