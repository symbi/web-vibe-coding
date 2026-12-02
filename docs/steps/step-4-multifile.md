# 第 4 步补丁三（4c-multifile）：支持"一次推送多个文件"的批准卡片

> 给 Muse 的任务指令。
> **基线：从 `muse/step-4-default-on`（头部 `05ee72e4…`）新建分支 `muse/step-4-multifile`。** 该分支已经包含 PR #8（0.4.1）的全部改动和 0.4.2（默认开启）。
> 开**一个**普通 PR（不是 Draft），**base 选 `main`**，标题写明 `Step 4: auto-approve (labels, path deny, default-on, multi-file)`，描述里写明"包含 PR #8 与 0.4.2 的全部改动，合并后 PR #8 可关闭"。**不要合并**。
> 开始前先读 `README.md`、`docs/PLAN.md`、`docs/steps/step-4-auto-approve.md`、`docs/steps/step-4-fix.md`、`docs/steps/step-4-default-on.md`。

## 背景（真实卡片）

用户实测：开启自动批准后，下面这张卡片**没有被点击**：

| 标签 | 值（示意） |
|---|---|
| Action | `Push files to GitHub` |
| Account | `symbi` |
| Branch or ref | `muse/m5a-full-catalog` |
| Repository owner | `symbi` |
| Repository | `remember` |
| Files · 1 · File path | `data/raw/openjlpt-n1.json` |
| Files · 2 · File path | `data/raw/openjlpt-n2.json` |
| …（后面还有更多文件，卡片内部可滚动） | |

多文件推送的路径标签不是 `File path`，而是 **`Files · N · File path`**（N 是文件序号，中间的分隔符是一个点号字符）。当前代码对推送类动作要求必须读到 `File path`，读不到就拒绝（`field-missing`）——失败方向正确，但功能没生效。

## 只改这些文件

1. `manifest.json`：只把 `version` 改为 `"0.4.3"`，其他不动
2. `src/auto-approve.js`

不要创建别的文件，不要改 `src/content.js`、`README.md`、`docs/`，不要改 Tab Workspace 相关的任何文件。

## 要求

### 1. 解析多文件路径

- 在 `parseFields` 里，除了已有的固定标签，再识别**按序号编号的文件路径标签**：片段经"空白归一化"（把各种空白包括不间断空格压成一个普通空格，去首尾）后，匹配正则
  `/^files\s*[^\w\s]\s*(\d+)\s*[^\w\s]\s*file path$/i`
  （中间分隔符是一个非字母数字非空白的字符，如 `·`；不要把具体字符写死成唯一一种）。
- 匹配时取该片段**后面紧跟的下一个片段**作为路径值；若下一个片段本身是已知标签或另一个文件路径标签，视为该项缺失。
- 把结果收集为 `filePaths: Map<序号, 路径>`；序号取正则捕获的数字。
- **其他**形如 `Files · N · <别的标签>`（例如内容、大小、编码）的片段：一律**忽略**，不当作字段，也不要影响上一个路径的取值（路径值只取紧跟其后的那一个片段）。

### 2. 文件路径的收集与判定（对"推送/更新文件类"动作，即 `isFilePush` 为真）

- 路径列表 = （若存在单个 `File path` 字段则包含它）+ `filePaths` 中的全部路径。
- **必须至少有一个路径**，否则拒绝（`field-missing`）。
- **序号必须完整**：如果存在 `Files · N · File path` 条目，序号必须从 1 开始连续、无缺号、无重复；否则拒绝（`field-missing`）。
- **截断迹象即拒绝**：容器文字的任一片段若匹配 `/^\+?\s*\d+\s+more\b/i` 或 `/^showing\s+\d+\s+of\s+\d+/i` 或包含 `truncated`（不区分大小写）→ 拒绝（`field-missing`），因为无法确认全部文件都已检查。
- 新增配置 `MAX_FILES_PER_PUSH = 50`：路径数量超过它 → 拒绝，新的原因代码 `too-many-files`。
- **每一个路径**都要通过现有的路径规则（规范化后不得以 `DENY_PATH_PREFIXES` 里任一项开头，不得含 `..` 路径段）；只要有一个不通过 → 整张卡拒绝，`path-denied`。
- 其余判定（账号、仓库所有者、仓库、分支、拒绝清单、`Action` 白名单）全部不变。`Action` 为 `Push files to GitHub` 必须能通过白名单（现有的推送/更新文件正则应当已能匹配，请写一个回归断言确认）。

### 3. 日志

- 新增允许的原因代码：`too-many-files`。其余不变。
- 仍然**绝对不得**输出任何字段的值（账号、仓库名、分支名、文件路径、Action 文字、文件数量对应的具体路径等）。允许输出文件**数量**这个数字吗？**不允许**，只输出原因代码和时间，保持最小。

### 4. 其余一律不变

默认开启、暂停快捷键、徽标、熔断、点击间隔、点击验证、`WeakSet` 去重、失联清理、其他拒绝规则都**不要改动**。

### 5. 仍然禁止

`eval`、远程脚本、`innerHTML` 拼接、保存或输出卡片内容、第三方库、新增权限、新增站点。

## 验收标准（Muse 用 DOM 桩 / 虚拟时钟自测）

- [ ] `manifest.json` 合法，`version` 为 `0.4.3`，权限与站点匹配不变
- [ ] **按上面表格构造的多文件卡片**（Action `Push files to GitHub`，`Files · 1 · File path` 到 `Files · 5 · File path`，路径 `data/raw/…json`，分支 `muse/x`）：点击 Allow，日志 `clicked`
- [ ] 其中第 3 个文件路径是 `.github/workflows/ci.yml`：不点，`path-denied`
- [ ] 序号缺号（1、2、4）：不点，`field-missing`
- [ ] 序号重复（1、2、2）：不点，`field-missing`
- [ ] 卡片里出现 `+3 more` 或 `Showing 5 of 8`：不点，`field-missing`
- [ ] 51 个文件：不点，`too-many-files`；50 个文件：可以点
- [ ] 路径标签中间用不同的点号字符（如 `·`、`•`）都能识别；标签里有不间断空格也能识别
- [ ] 存在 `Files · 1 · Content` / `Files · 1 · Size` 这类其他标签：被忽略，不影响路径解析
- [ ] 单个 `File path` 的旧写法（推送一个文件）仍然可以点
- [ ] 推送类动作没有任何路径：不点，`field-missing`
- [ ] 分支是 `main` 的多文件推送：不点，`branch-protected`
- [ ] 原有回归全部通过：默认开启、暂停/恢复、仓库/账号/Action 拦截、拒绝清单、熔断、点击无效不重试、失联清理
- [ ] 断言：所有日志都不含测试里放入的账号、仓库名、分支名、文件路径、Action 文字
- [ ] 凡是无法在真实 Chrome 里验证的，请如实标为"未验证"

## Git 步骤

1. 确认 `muse/step-4-default-on` 的头部是 `05ee72e4…`，再创建分支 `muse/step-4-multifile`
2. 提交信息用英文，一句话
3. 推送后开**一个普通 PR（不是 Draft）指向 `main`**；**不要合并**。如果无法开 PR，只推送分支并说明原因

## 报告格式

- 分支名、基线、最新提交 SHA
- 创建/修改的文件清单，每个一句话
- 对照"验收标准"逐条回答：已验证 / 未验证（以及为什么）
- 没做的事、不确定的地方、偏离指令的地方
- PR 链接（若无法创建，说明原因）
