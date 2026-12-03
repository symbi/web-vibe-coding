# 第 4 步补充四（4e-upload）：放行"上传文件并创建公开链接"卡片（带限制）

> 给 Muse 的任务指令。先读 `step-4-broad.md` 及其三份补充（`-addendum.md`、`-addendum2.md`、`-addendum3.md`），再读本文件。
> **在 `muse/step-4-broad` 分支上追加一个提交，更新已有的 PR #10。** 版本号改为 `0.5.1`。不新开 PR，不合并。
> 不要改 `src/content.js`，不要改 Tab Workspace 相关的任何文件。

## 背景（真实卡片）

用户在真实页面上看到一张**不是 GitHub** 的批准卡，标题是 `Allow Cooper to upload this file and create a public link?`，字段如下：

| 标签 | 值（示意） |
|---|---|
| File | `m7-screenshots.zip` |
| Size | `881674 B` |
| Visibility | `Anyone with the link can access this file` |
| Expires | `In 48 hr` |

当前代码只认标题含 `perform this action on your GitHub account` 的卡片，所以日志是 `not-github-card`，没有点击。
同一轮日志里，`[Relay-Approve] clicked` 之后**没有**出现 `click-ineffective`，说明 Muse 网站接受脚本触发的点击。

用户明确同意放行这类卡片。它会把文件放到"知道链接的任何人都能访问"的地址，所以必须带下面的限制。

## 只改这些文件

1. `manifest.json`：只把 `version` 改为 `"0.5.1"`
2. `src/auto-approve.js`

## 要求

### 1. 识别第二种卡片

- 新增常量 `UPLOAD_CARD_TITLE_PHRASE = "upload this file and create a public link"`。
- `findCardContainer`：向上最多 10 层，找第一个文字（小写）包含 `CARD_TITLE_PHRASE`（GitHub）**或** `UPLOAD_CARD_TITLE_PHRASE` 的祖先。返回容器和卡片类型（`"github"` 或 `"upload"`）。
- 容器内仍须有文字恰好为 `Deny` 的按钮，否则按 `not-github-card` 处理。
- 两种标题都不包含的授权框，仍然输出 `not-github-card` 并且不点。
- `evaluateCard`：按卡片类型分流；GitHub 卡走现有逻辑，**不要改动**。

### 2. 上传卡的解析

- 与现有解析相同：取容器 `innerText`，按换行和制表符拆片段，去空白；已知标签 `File`、`Size`、`Visibility`、`Expires`（对标签做空白归一化后精确匹配），取后面紧跟的下一个片段为值；值若本身是已知标签则视为缺失。
- 这四个字段**都必须读到**，任何一个读不到 → 拒绝，原因代码 `missing-upload-fields`。

### 3. 上传卡的判定（全部满足才点，任何一条不满足 → 不点）

新增配置常量（文件顶部，带注释）：

- `UPLOAD_ALLOWED_EXTENSIONS = ["png","jpg","jpeg","gif","webp","zip","pdf","txt","md","json","csv","mp4","mov","webm","mp3","wav","m4a"]`
- `UPLOAD_DENY_NAME_KEYWORDS = ["env","key","secret","token","password","passwd","credential","pem","id_rsa","id_ed25519","p12","pfx","har","cookie","sqlite","keychain","wallet","seed","private","ssh","kdbx","npmrc","netrc","auth","session"]`
- `UPLOAD_MAX_BYTES = 52428800`（50 MB）
- `UPLOAD_MAX_EXPIRY_HOURS = 72`

判定顺序与原因代码：

1. **文件名**：把 `File` 的值转小写。
   - 以 `.` 开头（隐藏文件）、含 `..` 段、含 `/` 或 `\`、或包含 `UPLOAD_DENY_NAME_KEYWORDS` 里任一关键词 → 拒绝，`upload-name-denied`。
   - 取最后一个 `.` 之后的部分为扩展名；没有扩展名，或不在 `UPLOAD_ALLOWED_EXTENSIONS` 里 → 拒绝，`upload-type-denied`。
2. **大小**：解析 `Size`，格式为一个数字（可带小数）加单位，单位 `B`、`KB`、`MB`、`GB`（不区分大小写，按 1024 进制换算）。无法解析 → 拒绝 `missing-upload-fields`；字节数大于 `UPLOAD_MAX_BYTES` → 拒绝，`upload-too-large`（恰好等于上限可以点）。
3. **访问范围**：`Visibility` 值（空白归一化、小写）必须以 `anyone with the link` 开头；否则拒绝，`upload-visibility`。
4. **有效期**：解析 `Expires`，接受形如 `In 48 hr`、`in 2 days`、`48 hours`、`30 min`（单位 `min`/`minute(s)`、`hr`/`hour(s)`、`day(s)`，不区分大小写）。换算成小时，必须 ≤ `UPLOAD_MAX_EXPIRY_HOURS`；无法解析、或是 `Never` 之类 → 拒绝，`upload-expiry`。
5. 通过后，沿用现有的**点击流程**：熔断（与 GitHub 卡共用 `clickTimestamps` 和 `MAX_CLICKS_PER_HOUR`）、最小点击间隔、点击后验证（`click-ineffective` 不重试）、`WeakSet` 去重。

### 4. 日志

- 新增允许的原因代码：`upload-name-denied`、`upload-type-denied`、`upload-too-large`、`upload-visibility`、`upload-expiry`、`missing-upload-fields`。
- 通过时仍输出 `clicked`。
- 仍然**绝对不得**输出文件名、大小数值、访问范围文字、有效期文字或卡片内容；日志里只有原因代码和时间。更新文件顶部注释里的原因代码列表。

### 5. 其余不变

默认开启、暂停快捷键、徽标、熔断、GitHub 卡的全部判定（危险清单、删除单个文件的例外、账号与所有者、路径 `..` 检查、多文件处理）都不要改动。

## 验收标准（Muse 用 DOM 桩 / 虚拟时钟自测）

- [ ] `manifest.json` 合法，`version` 为 `0.5.1`，权限与站点匹配不变
- [ ] 按上表构造的卡片（`m7-screenshots.zip`、`881674 B`、`Anyone with the link can access this file`、`In 48 hr`）：**点击**，日志 `clicked`
- [ ] 变体能点：`.png`/`.pdf`/`.mp4` 文件；`1.5 MB`；`In 2 days`（48 小时）；`In 72 hr`；`52428800 B`（恰好 50 MB）
- [ ] 文件名 `.env`、`secrets.zip`、`id_rsa.txt`、`private-key.pdf`、`my.har`、`cookies.json`、`db.sqlite`、`../x.zip`、`a/b.zip`：不点，`upload-name-denied`
- [ ] 扩展名 `run.exe`、`script.sh`、`page.html`、`image.svg`、无扩展名 `README`：不点，`upload-type-denied`
- [ ] `52428801 B`、`60 MB`、`1 GB`：不点，`upload-too-large`
- [ ] Visibility 为 `Public on the internet`、`Anyone can search and find`、`Only you`：不点，`upload-visibility`
- [ ] Expires 为 `In 7 days`、`In 73 hr`、`Never`、`soon`：不点，`upload-expiry`
- [ ] 缺 `File`、`Size`、`Visibility`、`Expires` 任一字段，或 `Size` 无法解析：不点，`missing-upload-fields`
- [ ] 标题为 `Allow Cooper to send an email?` 等其他授权框：不点，`not-github-card`
- [ ] 点击后按钮仍在：`click-ineffective`，不重试；熔断与 GitHub 卡共用计数
- [ ] GitHub 卡的全部原有验收项回归通过（危险清单、`kw=`、删除单个文件例外、多文件推送、默认开启、暂停/恢复、失联清理）
- [ ] 断言：所有日志都不含测试里放入的文件名、大小、访问范围文字、有效期文字
- [ ] 凡是无法在真实 Chrome 里验证的，请如实标为"未验证"

## Git 步骤

1. 在 `muse/step-4-broad` 上追加**一个**提交（英文一句话），推送，PR #10 自动更新
2. **不要新开 PR，不要合并**

## 报告格式

- 分支名、新提交 SHA、PR 链接
- 修改的文件清单，每个一句话
- 对照"验收标准"逐条回答：已验证 / 未验证（以及为什么）
- 新增常量的最终值
- 没做的事、不确定的地方、偏离指令的地方
- 确认 `src/content.js` 和 Tab Workspace 文件未改动
