# 第 4 步补充二（4d-addendum2）：去掉多文件的多余检查，并拆分 field-missing

> 给 Muse 的任务指令。读完 `docs/steps/step-4-broad.md` 和 `docs/steps/step-4-broad-addendum.md` 后读本文件。**凡冲突，以本文件为准。**
> 在 `muse/step-4-broad` 分支**追加一个提交**，更新已有的 PR；如果该分支还没推送，直接把本文件的改动一并做进去。版本号仍为 `0.5.0`，不新开 PR，不合并。

## 背景（真实日志）

用户在真实卡片上实测（`Push files to GitHub`，一次推送很多关卡文件），0.4.3 日志显示 `[Relay-Approve] field-missing`，卡片没有被点击。`field-missing` 在代码里被至少七种情况共用，无法判断具体是哪一种。
最可能的原因：文件列表很长且可滚动，页面上出现了"还有 N 个"或"showing X of Y"之类的省略提示，或只渲染了部分条目，触发了"无法确认全部文件已检查"的保护。
而用户已经同意放开 `.github/`、`CODEOWNERS` 等路径，所以"编号连续、截断迹象、文件数上限"这几条检查已经没有任何东西可保护，只会卡住大型推送。

## 要求

### 1. 多文件检查大幅简化（覆盖之前任务书与 addendum 中的对应内容）

对"推送/更新文件类"动作，**删除**：
- 序号必须从 1 连续的检查；
- 序号重复的检查；
- 截断迹象的检查（`+N more`、`Showing X of Y`、`truncated`）；
- "必须至少有一个路径"的要求；
- `MAX_FILES_PER_PUSH` 常量和 `too-many-files` 原因代码；
- "编号标签后读不到路径值"导致拒绝的逻辑。

**保留**：
- 解析 `Files · N · File path` 和单个 `File path`（读到多少算多少，用于下一条检查）；
- 对**读到的每一个路径**：规范化后若含 `..` 路径段 → 拒绝，原因代码 `path-denied`。

### 2. 把 `field-missing` 拆分成具体的原因代码

`evaluateCard` 里所有输出 `field-missing` 的地方，按下面规则替换。这些都是固定常量，**不得**附带任何字段的值：

| 情况 | 新原因代码 |
|---|---|
| 读不到 `Action` | `missing-action` |
| 读不到 `Account` | `missing-account` |
| 读不到 `Repository owner` 或 `Repository`（仓库相关动作） | `missing-repo-fields` |
| 没有任何仓库字段，且动作不是只读动作 | `missing-repo-fields` |

删除"推送类动作读不到分支字段"和"推送类动作没有路径"导致拒绝的逻辑（addendum 已要求放开，此处确认删除）。
更新文件顶部注释，列出日志可能出现的全部原因代码。

### 3. 其余不变

默认开启、暂停快捷键、徽标、熔断（`MAX_CLICKS_PER_HOUR = 60`）、点击间隔、点击验证、失联清理、危险清单、账号和所有者必须是 `symbi`、日志只含原因代码和 `kw=` 常量，都不要改动。

## 验收标准（在原任务书基础上替换或新增）

- [ ] 一张 `Push files to GitHub` 卡片，`Files · 1..120 · File path`，并且卡片文字里含一行 `+114 more` 或 `Showing 6 of 120`：**点击**，日志 `clicked`
- [ ] 同上，编号缺号（1、2、4）：**点击**
- [ ] 同上，序号重复（1、2、2）：**点击**
- [ ] 同上，150 个文件：**点击**
- [ ] 推送类动作没有任何路径字段：**点击**
- [ ] 推送类动作没有分支字段：**点击**
- [ ] 任一文件路径含 `..` 段（如 `docs/../x`）：不点，`path-denied`
- [ ] 读不到 `Action`：不点，`missing-action`；读不到 `Account`：不点，`missing-account`
- [ ] 创建 PR 卡片缺 `Repository` 字段：不点，`missing-repo-fields`
- [ ] 没有仓库字段且 Action 为 `Create something`：不点，`missing-repo-fields`
- [ ] 日志里不再出现 `field-missing`、`too-many-files`、`base-not-main`、`branch-protected`
- [ ] 全部危险动作仍然不点（`delete`、`force`、`secret`、`token`、`key`、`collaborator`、`visibility`、`transfer`、`protection`、`ruleset` 等），`kw=` 仍然只含 `DENY_KEYWORDS` 里的常量
- [ ] 原有回归通过：默认开启、暂停/恢复、点击无效不重试、失联清理、熔断
- [ ] 断言：所有日志都不含测试里放入的账号、仓库名、分支名、文件路径、Action 文字
- [ ] 凡是无法在真实 Chrome 里验证的，请如实标为"未验证"

## 报告里额外说明

- 删除了哪些常量和原因代码
- 日志可能输出的原因代码最终列表
- 确认 `src/content.js` 和 Tab Workspace 文件未改动
