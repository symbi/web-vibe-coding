# Chrome 原生 Tab Group 配色主题 — 可行性验证（PoC）

本目录是一个**独立的 Chrome Theme 实验**，与 Relay Highlighter 扩展本体无关
（不修改根目录 `manifest.json`、`src/` 或任何现有功能）。

要验证的问题只有一个：**能不能只靠 Chrome Theme，让原生顶部 Tab Strip 上
同一个 Tab Group 的每个 Tab 整体铺上分组颜色，并让当前活动 Tab 单独突出？**

先给结论（依据见下文“技术调查”，全部来自 Chromium 源码）：

| 用户期望 | 结论 |
|---|---|
| 同一个 Group 内所有 Tab 的完整标签区域显示 Group 颜色 | **不支持** |
| 当前活动 Tab 能够在原生 Tab Strip 中单独突出 | **不支持** |

**Real Chrome UI verification: NOT PERFORMED**
（本实验在没有真实 Chrome 的环境中完成源码调查与文件编写；渲染效果未经真机验证，
下文的安装/测试步骤供在真实 Chrome 中复核。不要把本文的源码结论当作截图证据。）

---

## 1. 技术调查（以 Chromium 源码为准，2026-11-29 核查）

### A. Chrome Theme 的 Tab Strip 相关颜色项

Theme 可以使用 Manifest V3（`manifest.json` 中 `"manifest_version": 3` 加
`"theme"` 键；主题解析代码不区分 MV2/MV3）。

当前 `chrome/browser/themes/browser_theme_pack.cc` 的
`kOverwritableColorTable`（主题可覆盖的完整颜色表）中，与 Tab Strip 直接
相关的键只有下面几个，请注意第一个键的命名陷阱：

| manifest 键 | 实际映射（源码） | 真实作用 |
|---|---|---|
| `background_tab` | `COLOR_TAB_BACKGROUND_INACTIVE_FRAME_ACTIVE` | **非活动（背景）Tab** 在活动窗口中的背景色。名字叫 background，是“背景标签页”的意思，不是活动 Tab |
| `background_tab_inactive` | `COLOR_TAB_BACKGROUND_INACTIVE_FRAME_INACTIVE` | 非活动 Tab 在非活动窗口中的背景色 |
| `tab_text` | `COLOR_TAB_FOREGROUND_ACTIVE_FRAME_ACTIVE` | **活动 Tab 的文字**颜色（只是文字，不是背景） |
| `tab_background_text` | `COLOR_TAB_FOREGROUND_INACTIVE_FRAME_ACTIVE` | 非活动 Tab 的文字颜色 |
| `toolbar` | `COLOR_TOOLBAR` | 工具栏颜色；同时也是活动 Tab 的实际底色（见下） |

关于“活动 Tab 背景”：

- `ThemeProperties` 中确实存在 `COLOR_TAB_BACKGROUND_ACTIVE_*` 内部颜色 ID，
  但它们位于 `NotOverwritableByUserThemeProperty` 枚举中——**主题文件无法设置**，
  只能由浏览器内部推导。
- `BrowserThemePack::GetColor()` 的源码注释写得很直白：
  “The toolbar is used as the foreground tab color”——活动 Tab 就是用
  `toolbar` 颜色绘制的，它与工具栏连成一体。
- 因此**不存在**一个能独立控制活动 Tab 背景、又不影响 Toolbar 的主题字段。
  想让活动 Tab 换底色，只能改 `toolbar`，而那会同时改变整个工具栏，
  不符合“单独突出”的要求。

关于“按 Group 给每个 Tab 铺色”：

- `theme.colors` 是全局键值表，没有任何按 Tab Group 索引的颜色项；
  主题系统在解析时根本不知道某个 Tab 属于哪个 Group。
- Tab Strip 的绘制代码决定每个 Tab 画什么颜色，主题只能提供上表那几个
  全局颜色。**不存在按 Group 分别设置每个 Tab 完整背景色的稳定主题接口。**

### B. 实验性 `tab_group_color_palette`（GSoC 2025 引入）

这个实验确实存在过，结构已从源码核实（Chromium 145.0.7632 标签的
`extensions/common/manifest_constants.h`、`chrome/browser/themes/browser_theme_pack.h/.cc`）：

- 位置：`theme` 键下，与 `colors` 平级：`"tab_group_color_palette": { ... }`。
- 字段：九个固定键 `grey_override`、`blue_override`、`red_override`、
  `yellow_override`、`green_override`、`pink_override`、`purple_override`、
  `cyan_override`、`orange_override`，与九个 `TabGroupColorId` 一一对应。
- 取值：整数，表示 HCT 色彩空间中的 **Hue（色相，0–360）**；`-1` 表示无色相
  （灰色系）。浏览器用固定的一组 Chroma/Tone 配方，由单个 Hue 生成该分组色
  的整套标准色阶（50–900 等），再供各 UI 位置按上下文取用。
- 它改变的是**九个分组标准色本身的色相**——也就是分组名药丸、分组下划线/
  高亮线、分组对话框、右键菜单等所有“用到分组色的地方”一起变色。
  它**不改变绘制模型**：每个 Tab 的背景仍然来自 frame / `background_tab` /
  `toolbar` 那套全局颜色，分组色不会因此铺满任何 Tab。
- 开关：feature `CustomizeTabGroupColorPalette`
  （`chrome/common/chrome_features.cc`，Chromium 140 标签核实），
  **默认关闭**（`FEATURE_DISABLED_BY_DEFAULT`，仅 Win/Mac/Linux/ChromeOS）；
  对应 `chrome://flags` 条目名为 “Customize tab group color palette”，
  说明原文：“Enables parsing of the `tab_group_color_palette` key in the
  manifest.json file… Disabling this flag will cause the key to be ignored.”
  即 flag 关闭时该键被**直接忽略**，主题其余部分照常生效。

### C. 关键变化：该实验已从当前 Chromium HEAD 移除

2026-11-29 对 Chromium HEAD 逐文件核查，结果一致显示整套实现已被删除：

- `extensions/common/manifest_constants.h`（HEAD）：`manifest_keys` 中只剩
  `colors` / `images` / `properties` / `tints`，`kThemeTabGroupColorPalette`
  常量已不存在（145 标签中还有）。
- `chrome/common/extensions/manifest_handlers/theme_handler.cc`（HEAD）：
  只加载 images/colors/tints/properties，没有 palette 的读取与校验。
- `chrome/browser/themes/browser_theme_pack.h` / `.cc`（HEAD）：
  `TabGroupColorPaletteShadesPair` 结构、`SetTabGroupColorPaletteShadesFromJSON`
  解析函数、向颜色管线注入分组色的 `AddColorMixers` 均已不存在；
  theme pack 版本号已由 105 升至 106。
- `chrome/common/chrome_features.cc`（HEAD）：C 区段已无
  `kCustomizeTabGroupColorPalette` 定义。

含义：在**当前** Chrome / Chromium 构建中，`tab_group_color_palette`
是一个不被识别的键——即使写进 manifest，也不会有任何效果（至多被当作
未知键忽略）。它只在包含该实验代码的历史构建（如 140–145 一带、且手动
开启 flag）中才可能生效。本目录的 manifest 仍按源码核实过的结构写出该键，
是为了让验证在旧构建上也可复现，并作为字段结构的存档；**这不是伪造一个
在当前 Chrome 上“看起来正确”的配置——它在当前 Chrome 上预期无效果，
这正是本次验证要记录的事实。**

---

## 2. 本目录的 Theme 做了什么

`manifest.json`（MV3，独立 Theme，无任何权限、无脚本）：

- `theme.colors` 只设四项中性色（`frame` 浅灰、`toolbar` 白、
  `tab_text` 近黑、`tab_background_text` 深灰），目的是让主题可识别、
  且不牺牲工具栏与标签文字可读性；不碰其他区域。
- `theme.tab_group_color_palette` 按源码结构给出九个高区分度色相，
  让九个分组标准色彼此尽量拉开（grey 保持 `-1` 灰色系）：
  blue 210 / red 0 / yellow 55 / green 140 / pink 320 / purple 265 /
  cyan 185 / orange 30。

---

## 3. 安装与测试（请在真实 Chrome 中执行）

> ⚠️ Theme 会改变**整个浏览器**的外观。恢复方法：打开
> `chrome://settings/appearance`，在“主题”处选择恢复默认/移除该主题，
> 或在 `chrome://extensions` 中移除/停用本实验 Theme。请先记下这一步再安装。

1. （仅旧构建需要）打开 `chrome://flags`，搜索
   `Customize tab group color palette`，设为 **Enabled**，按提示重启 Chrome。
   **在当前 Chrome 上这一步预期搜不到该条目**——这本身就是“C 节结论”的
   可复核证据，请把结果记录在下面的测试记录表里。
2. 打开 `chrome://extensions`，开启右上角 **Developer mode**。
3. 点击 **Load unpacked**，选择本目录
   `experiments/chrome-theme-tab-group-palette-poc/`（含 manifest.json 的这一层）。
4. 主题生效后应能看到 frame/toolbar 变为本 Theme 的中性色——这说明 Theme
   本身被正确加载；分组色是否变化则取决于构建是否还带 palette 实验。

### 测试场景

1. 新建两个 Tab Group，分别选不同颜色（如蓝色组、橙色组），每组至少放两个 Tab。
2. 在同一 Group 内点击不同 Tab 切换，观察活动/非活动 Tab 的区别。
3. 在两个 Group 之间来回切换，重复观察。
4. 重点观察：活动 Tab 与非活动 Tab 的区别是否只是“与工具栏连成一体的那块
   底色 + 形状”，分组色是否**仍然只出现在分组名药丸和分组下方的细线**上。
5. 对照问题：Group 颜色有没有覆盖到每个 Tab 的**完整标签区域**？
   按源码结论，预期答案是“没有”——请以实际观察为准并记录。

### 测试记录（请填写后回填本文件或 PR 评论）

| 项目 | 结果 |
|---|---|
| Chrome 版本 / 操作系统 | |
| `chrome://flags` 中能否找到 Customize tab group color palette | |
| Theme 是否成功加载（frame/toolbar 是否变色） | |
| 分组药丸/下划线的颜色是否随 palette 改变 | |
| 分组色是否覆盖每个 Tab 的完整标签区域 | |
| 活动 Tab 是否有独立于工具栏的突出效果 | |
| 截图（请附文件，勿用模拟图） | |

---

## 4. 最终判定与后续方向

- **Group 整组铺色：不支持。** Theme API 没有按 Group 设置 Tab 背景的接口；
  `tab_group_color_palette` 即使在有效时也只改分组标准色的色相（药丸/下划线等
  指示元素），不改 Tab 的绘制方式；而该实验已从 Chromium HEAD 移除，
  当前 Chrome 连这一步也做不到。
- **当前活动 Tab 单独突出：不支持。** 活动 Tab 的底色就是 `toolbar` 颜色，
  主题侧没有独立字段；改 `toolbar` 是全工具栏一起变，不构成“单独突出”。
  主题能单独调的只有活动 Tab 的**文字**色（`tab_text`），那不等于背景突出。
- 要真正实现这两个目标，需要 **Chromium 本身的改造**：在 Tab Strip 绘制层
  按 Tab 的 `groupId` 取分组色绘制 Tab 背景、并为活动 Tab 增加独立的主题
  颜色通道。这超出 Theme/扩展 API 的能力边界。本任务到此为止，不展开
  Chromium fork 方案。

## 5. 源码依据（2026-11-29 核查）

- `chrome/browser/themes/browser_theme_pack.cc`（HEAD）：
  `kOverwritableColorTable` 颜色键映射；`GetColor()` 关于 toolbar 即
  foreground tab 颜色的注释。
- `chrome/browser/themes/theme_properties.h`：
  `COLOR_TAB_BACKGROUND_ACTIVE_*` 位于 NotOverwritable 枚举；
  `COLOR_TAB_GROUP_TABSTRIP_*` 为分组色在 Tab Strip 的颜色 ID。
- `extensions/common/manifest_constants.h`：145 标签含
  `kThemeTabGroupColorPalette`，HEAD 已删除。
- `chrome/common/chrome_features.cc`：140 标签中
  `kCustomizeTabGroupColorPalette` 为 `FEATURE_DISABLED_BY_DEFAULT`；
  HEAD 已删除。
- `chrome/browser/flag_descriptions.h`：flag 名称与说明原文。
- GSoC 2025 项目总结（实现者 Jay Kapadia）及其 CL 列表：
  palette 的字段结构、HCT Hue 语义与色阶生成方式。
