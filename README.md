# 长江雨课堂 · 课程视频自动连续播放工具

一个基于 **Node.js + Playwright Core + 浏览器原生 HTML5 Video 事件** 的课程视频连续播放工具。它读取学习空间左侧知识树，按目录顺序定位尚未完成的视频知识点，使用网站自己的播放按钮开始播放；当 `<video>` 触发真实的 `ended` 事件后，确认目录出现完成标记，再进入下一个待播视频。遇到加载失败、卡顿或意外暂停会有限重试；遇到登录失效、验证码等页面状态会停止并提示人工处理。

> **使用边界**：工具只做两件正常用户也会做的事——点击知识点、点击网站原生播放器控件。它**不修改 `currentTime`、不拖动进度条、不伪造媒体事件、不调用学习记录写入接口、不绕过登录或验证码**。请仅用于辅助自己按顺序观看已合法选修的课程，并遵守学校及平台的学习规范。考试、图文阅读、课堂签到等非视频任务不在本工具范围内。

> **下载 Release 1.0（v1.0.0）**：[GitHub Releases 页面](https://github.com/Rui757/changjiang-yuketang-autoplayer/releases/tag/v1.0.0) · [直接下载 Windows 发布包](https://github.com/Rui757/changjiang-yuketang-autoplayer/releases/download/v1.0.0/changjiang-yuketang-autoplayer-v1.0.0.zip) · [SHA-256 校验文件](https://github.com/Rui757/changjiang-yuketang-autoplayer/releases/download/v1.0.0/changjiang-yuketang-autoplayer-v1.0.0.zip.sha256)。发布包不含 `node_modules`、本地日志或登录数据；首次使用仍按下方步骤执行 `npm install`。

## 功能概览

- **知识树驱动**：从实际页面读取全部知识点，按“类型=视频 且 没有完成标记”筛选待播项，不写死 108 这个数量。
- **事件驱动结束判断**：为当前 `<video>` 注册一次性的 `ended` 监听器；播放期间只做低频健康检查，不靠高频轮询猜结束。
- **原生控件操作**：用网站播放按钮开始/恢复，用网站倍速菜单切换速度，不直接写 `video.playbackRate` 或 `currentTime`。
- **顺序可配置**：支持知识树顺序 `curriculumOrder`，或从当前选中项开始向后回绕的 `continueFromActive`。
- **超时与有限重试**：页面/视频加载、播放总时长、完成标记确认、卡顿、意外暂停均有阈值；每个视频最多重试 `maxPerVideo` 次，达到上限即停止并记录原因。
- **人工介入保护**：检测到登录页或“验证码 / 安全验证”等页面标记时尽力暂停、记录日志并以专用退出码停止。
- **独立配置**：全部可变参数集中在 [config.json](config.json)（基础配置）与可选的 `config.local.json`（本地覆盖）；每个配置项有相邻的 `_comment_*` 中文说明。
- **结构化日志**：每次运行生成 `.log`、`.jsonl`、`.summary.json` 三种日志，包含待播队列、切换、进度、结束事件、完成标记、重试与最终核验。

## 普通用户快速上手（推荐先看这里）

如果你只想使用工具，不需要先理解 Playwright、CDP 或内部代码。按照下面步骤操作即可。**首次使用需要自行准备 Node.js、安装项目依赖，并填写自己的课程入口；不需要单独安装 Python，也不需要下载 Playwright 浏览器。**

### 你需要准备什么

| 项目 | 是否需要自行准备 | 说明 |
| --- | --- | --- |
| Windows 10/11 电脑 | 是 | 当前项目主要面向 Windows 环境。 |
| Microsoft Edge | 是 | 请提前安装；工具会启动一个独立的 Edge 窗口。 |
| Node.js 20 或更高版本 | 是 | 用来运行本工具。建议从 [Node.js 官网](https://nodejs.org/en/download/) 下载 LTS 版本并安装。 |
| `playwright-core` | 否，安装依赖时自动安装 | 执行 `npm install` 后由 npm 根据项目依赖安装。它不会另行下载浏览器。 |
| 雨课堂账号 | 是 | 需要能够正常登录并访问目标课程。工具不会替你登录。 |

### 第一步：安装并检查 Node.js

1. 从 [Node.js 官网](https://nodejs.org/en/download/) 下载 Windows 安装包，安装 Node.js 20 或更高版本。
2. 打开 Windows PowerShell 或终端，分别执行：

```powershell
node -v
npm -v
```

能显示版本号即可。如果提示命令不存在，先重新打开终端；仍不行则检查 Node.js 是否安装成功及是否加入 PATH。

### 第二步：下载并解压项目

推荐在 [GitHub Releases](https://github.com/Rui757/changjiang-yuketang-autoplayer/releases/tag/v1.0.0) 下载 `changjiang-yuketang-autoplayer-v1.0.0.zip` 并解压（可用同页的 `.sha256` 文件核验完整性）。也可以在项目 GitHub 页面选择 **Code → Download ZIP**，或使用 `git clone` 获取仓库。后续命令都要在包含 `package.json` 和 `src` 文件夹的项目根目录中执行。

### 第三步：安装项目依赖

在项目根目录打开 PowerShell，执行：

```powershell
npm install
```

等待安装完成即可。**不需要执行 `npx playwright install`**，因为项目使用 `playwright-core` 连接本机已安装的 Edge。

### 第四步：填写自己的课程地址

先复制一份本地配置文件，避免直接修改仓库的公共基础配置：

```powershell
Copy-Item config.json config.local.json
notepad config.local.json
```

在打开的文件中找到 `user.courseUrl`，将占位地址替换成你自己的雨课堂课程入口完整 URL。可以从浏览器地址栏复制课程视频页地址，或使用旧版学习日志页地址。**只需要先修改课程地址；其他配置通常可以保持默认。**

保存时请保持 JSON 格式：不要删除逗号或引号，也不要在 JSON 中添加 `//` 注释。`config.local.json` 已被 Git 忽略，不应上传到公开仓库；不要在配置中填写密码、Cookie 或 Token。

### 第五步：启动工具专用浏览器并登录

执行：

```powershell
node src/cli.js browser --config config.local.json
```

工具会打开一个独立的 Edge 窗口。首次使用时，在**这个新窗口**中手动登录雨课堂，并进入目标课程，确认页面能正常显示课程内容和知识点目录。这个窗口使用独立的浏览器配置目录，不会自动继承你平时使用的 Edge 登录状态；首次登录后，同一配置目录通常会保留登录状态。

请不要关闭这个自动化浏览器窗口。遇到登录失效或安全验证时，按提示在窗口中人工处理；工具不会替你输入账号密码或绕过验证码。

### 第六步：先检查课程，不会播放视频

另开一个 PowerShell 窗口（保持自动化 Edge 窗口开启），在项目根目录执行：

```powershell
node src/cli.js check --config config.local.json
node src/cli.js inspect --config config.local.json
```

`check` 用于检查配置；`inspect` 用于读取课程目录并显示待播放视频计划，不会播放视频。请先确认课程和待播视频列表正确。如果检查提示无法连接浏览器，确认第五步启动的 Edge 窗口仍在运行，并检查 `config.local.json` 中的调试端口设置是否保持默认。

### 第七步：先试播一个视频

确认目录无误后，先只运行一个待播视频：

```powershell
node src/cli.js run --config config.local.json --limit 1
```

这一步会真实播放一个视频。请观察它是否进入了正确知识点、是否正常播放，并在自然结束后出现完成标记。确认无误后再进行下一步。

### 第八步：连续播放剩余视频

```powershell
node src/cli.js run --config config.local.json
```

运行期间建议保持自动化 Edge 窗口可见、位于前台且不要最小化；不要在该窗口中手动切换知识点或启动第二个相同任务。工具会按配置顺序处理尚未完成的视频，并在结束后核验剩余待播视频数量。

如果中途停止或电脑/网络出现问题，修复原因后重新运行即可：工具会重新读取课程目录，跳过已经出现完成标记的视频，继续处理仍未完成的项目。

### 日常使用时还需要配置什么？

一般只需要在首次使用时填写 `config.local.json` 里的 `user.courseUrl`。以下内容通常无需修改：

- `user.browser.cdpEndpoint`、`profileDir`：保持默认即可；
- `user.selectors`：只有雨课堂页面结构改版、工具无法识别目录或播放器时才需要调整；
- `timeoutsMs`、`retries`：只有网络环境或课程加载情况特殊时才考虑调整；
- `coreLogic.targetSpeed`：默认原速 `1`。如果希望使用播放器本身提供的倍速，可按后文配置教程修改。

如果 Edge 安装在非默认位置，或启动时提示找不到浏览器，再按后文说明修改 `user.browser.executablePath`。普通用户不需要一开始就修改 CSS 选择器或核心逻辑参数。

> **重要提醒**：请遵守学校和雨课堂的平台规则。工具只通过页面目录和播放器原生控件辅助观看视频，不处理考试、签到、图文任务，也不伪造观看进度或学习记录。运行时生成的日志保存在本地 `logs/` 目录。

---

## 工作原理

```text
连接已启动的调试浏览器
        │
        ▼
等待/进入学习空间知识树 ── 登录失效/验证码 ──► 停止并提示人工处理
        │
        ▼
读取全部 .leaf-item：索引、类型、标题、是否有完成图标、是否当前选中
        │
        ▼
筛选未完成的视频 ──► 按配置排序 / --only-index 或 --limit 子集
        │
        ▼
点击目标知识点标题 ──► 等待当前标题与目标一致、video 元数据和 duration 就绪
        │                    └─ 超时或媒体 error ──► 记录 + 退避重试
        ▼
用播放器界面选择目标倍速 ──► 点击原生播放按钮 ──► 验证时间实际前进
        │
        ▼
armEndedEvent() 注册真实 ended 事件；同时低频检查暂停/卡顿/异常跳转/人工介入
        │
        ├─ ended 事件触发
        ▼
轮询目录直到出现完成图标 ──► 仍无标记则重试（刷新页面），不跳过、不误报
        │
        ▼
重新读取目录，进入下一个待播视频；全部结束后再次核验剩余待播视频为 0
```

### 结束与完成的标准

1. 浏览器 `<video>` 元素真的播放到结尾并触发 `ended` 事件，`currentTime` 接近 `duration`；
2. 目录中该知识点出现配置的完成图标 `user.selectors.completedMarker`；
3. 两者都确认后才记录为完成并前进。若 1 发生但 2 在 `completionStatusTimeoutMs` 内未出现，会作为 `COMPLETION_NOT_CONFIRMED` 异常进行有限重试，不会把它算作成功。

脚本不会通过进度条拖动、倍速界面之外的 API 或直接改 `video.currentTime` 来改变进度。`targetSpeed` 仅调用播放器原生倍速控件；若控件不可用会报 `SPEED_NOT_APPLIED`，不会悄悄换速度继续。

## 运行环境与依赖

- **操作系统**：Windows 10/11（Windows 下文件路径和 Edge 路径按本机情况设置）
- **Node.js**：20 或更高（本仓库实测 Node.js 24.22.3）
- **浏览器**：Microsoft Edge 或 Chromium 内核浏览器（实测 Edge 159；需能放在前台运行视频）
- **依赖**：仅一个运行依赖 `playwright-core`。它不会自动下载浏览器，脚本使用你已安装的 Edge。
- 需要一个已登录、网络可访问 `changjiang.yuketang.cn` 的浏览器窗口。脚本**不保存、不读取、不提交账号密码、Cookie 或 Token**。

诊断过的页面版本：雨课堂新版「AI 工作空间 / 学习空间」路由 `/ai-workspace/lms-graph/<classroom>/video/<leaf>`，旧版入口为 `/v2/web/studentLog/<classroom>?tab=unfinished`。如果平台改版，请按[配置修改教程](#配置修改教程)更新选择器。

## 安装

在本项目目录执行（`npm` 或 `pnpm` 均可）：

```powershell
npm install
# 或者：pnpm install
```

`playwright-core` 是纯 Node 依赖，不需要运行 `npx playwright install`；若提示找不到 Edge，请修改 `user.browser.executablePath`。

## 项目目录结构

```text
changjiang-yuketang-autoplayer/
├─ config.json                 基础配置；含每个字段的中文注释，可直接修改
├─ config.example.json         与基础配置相同的示例副本
├─ config.local.json           可选本地覆盖（已被 .gitignore 忽略，不提交）
├─ package.json                依赖与 npm 脚本
├─ pnpm-lock.yaml              pnpm 锁文件（本仓库使用 pnpm 安装）
├─ README.md
├─ .gitignore                  忽略 node_modules、浏览器 profile、日志、本地配置
├─ src/
│  ├─ cli.js                   命令入口：check / browser / inspect / run
│  ├─ config.js                配置读取、深度覆盖、中文校验错误
│  ├─ errors.js                错误分类：配置、连接、可重试、人工介入、致命
│  ├─ logger.js                JSONL + 文本 + summary 日志
│  ├─ browser.js               连接 CDP、查找/进入课程学习空间、人工介入检测
│  ├─ browser-launch.js        用独立 profile 启动可调试 Edge
│  ├─ course-tree.js           读取知识树、筛选待播视频、规划队列
│  ├─ video-player.js          播放器状态、加载等待、原生控件播放/倍速、ended 监听
│  ├─ playback-monitor.js      播放期低频健康检查、事件等待、异常分类
│  ├─ retry.js                 指数退避的有限重试工具
│  └─ auto-player.js           核心状态机：切换→播放→确认→下一步 / 重试
└─ tests/
   ├─ config.test.js           配置合法性、注释覆盖、覆盖合并、错误提示
   ├─ course-tree.test.js      待播筛选、两种排序、回绕、唯一匹配
   └─ retry.test.js            重试上限、退避、不可重试错误、倍速文字解析
```

运行时生成的 `logs/` 目录、`.browser-profile/` 目录都在 `.gitignore` 中，不应提交到 GitHub。

## 命令行操作参考（进阶）

本节提供各命令的完整参数与执行细节。普通用户可先按上方“普通用户快速上手”完成首次运行。下面的命令均在项目根目录执行。Windows PowerShell 中如 `npm run ... -- ...` 传参不习惯，可直接使用 `node src/cli.js ...`。

### 1. 准备本地配置

把 [config.json](config.json) 复制为 `config.local.json`（已在 `.gitignore`），至少填写你的真实课程入口：

```json
{
  "user": {
    "courseUrl": "https://changjiang.yuketang.cn/v2/web/studentLog/你的班级ID?tab=unfinished"
  },
  "coreLogic": {
    "order": "curriculumOrder",
    "targetSpeed": 1
  }
}
```

基础配置文件里的 `user.courseUrl` 是占位符，直接运行 `check` 可以通过格式校验，但真正运行前必须替换或用 `config.local.json` 覆盖。`--config` 指定的文件是**覆盖层**，只写要修改的键即可，其余字段仍来自基础 `config.json`；数组会整体替换。

### 2. 启动独立调试浏览器并手动登录

```powershell
node src/cli.js browser --config config.local.json
```

它用独立的 `.browser-profile/` 启动 Edge，并开放本机回环 `http://127.0.0.1:9222`。首次打开时**请在这个自动化窗口里人工完成雨课堂登录并回到课程**。不要把密码、Cookie、验证码发给任何人，也不要写进配置文件或日志。之后同一 profile 会保存登录状态；若失效，重新在该窗口登录即可。

> Chromium 136+ 不允许对默认个人 Profile 开启远程调试。本工具因此使用独立 profile 的调试窗口，而不是读取你的个人 Cookie 数据库。`npm run browser` 检测到端点已运行时会直接复用，不会重复开窗。

### 3. 只读检查

```powershell
node src/cli.js inspect --config config.local.json
# 等价：node src/cli.js run --config config.local.json --dry-run
```

输出课程 URL、知识点统计、当前选中项与本次计划队列，不播放任何视频。确认：

- 页面没有被重定向到登录页；
- `planned` 是你想按目录顺序补完的未完成视频；
- 统计里的 `pendingVideos` 与网页「未完成 → 视频」数量一致。

### 4. 先做小范围实测

```powershell
# 只处理队列中第一个待播视频，便于观察真实切换、倍速、结束标记
node src/cli.js run --config config.local.json --limit 1
```

或只测试知识树里的某个特定未完成视频（下面的 `77` 仅为示例，请以 `inspect` 输出为准）：

```powershell
node src/cli.js run --config config.local.json --only-index 77
```

测试会真实播放一个视频并在自然结束后验证目录完成标记。确认 `logs/` 中该次运行的状态为 `partial_completed`、目标视频确实完成、没有跳转错项后，再执行全量运行。任何问题应先改配置/代码并用 `npm test` 回归。

### 5. 完整连续运行

```powershell
node src/cli.js run --config config.local.json
```

建议保持自动化窗口可见、不要最小化、不要在该标签页里做其他操作，网络保持稳定。运行中不要再次启动同一课程的另一实例，以免重复点击。正常结束时打印 `运行完成：本次完成 N 个视频；知识树待播视频剩余 0`，退出码为 0。

## 配置修改教程

### 注释约定与覆盖层

- 配置是**严格 JSON**（不支持 `//` 注释）。每个配置项旁边的 `_comment_字段名` 是普通字符串字段，只是中文说明；程序读取时忽略所有 `_` 开头的键。
- 修改常用项时推荐新建 `config.local.json` 作为覆盖层，再以 `--config config.local.json` 运行。也可以直接修改 `config.json`，但提交 GitHub 前应保持占位 URL、不要把个人班级 ID 或任何凭据带进公开文件。
- 每次改完先执行 `node src/cli.js check --config config.local.json`。校验失败会列出带完整路径的错误（如 `user.selectors.video 必须是非空字符串`）并以退出码 2 结束。
- `config.example.json` 是 [config.json](config.json) 的完整副本，便于对照恢复。

### 改课程入口 / 换班

打开正确的课程视频页或旧版学习日志页，复制完整 HTTPS 地址到 `user.courseUrl`。

- 若复制的是新版视频页 `.../ai-workspace/lms-graph/.../video/...`，脚本直接读取该页左侧目录并继续。
- 若复制的是旧版 `.../studentLog/...?tab=unfinished`，脚本点击「未完成」列表的第一个「视频」进入学习空间，然后按知识树顺序/当前项策略处理**所有待播视频**，而不是只处理旧列表中的当前行。
- 如果已经在正确的知识树页面执行 `run`，脚本不会强制刷新回入口，方便断点续跑；如果当前页不是知识树，会导航到 `user.courseUrl`。

### 页面改版：只改选择器

在自动化窗口按 `F12` → Elements，确认新结构，然后只改 `user.selectors`：

| 配置键 | 作用 | 当前默认值 |
| --- | --- | --- |
| `courseTree` | 知识树根节点 | `.learning-space-student-chapter-nav` |
| `leafItem` | 每个知识点条目，文档顺序=课程顺序 | `.learning-space-student-chapter-nav .leaf-item` |
| `leafTag` | 条目类型文字（相对于条目） | `.leaf-item-tag` |
| `leafTitle` | 标题文字 / 点击目标（相对于条目） | `.leaf-item-title` |
| `completedMarker` | 存在即“已完成”（相对于条目） | `.leaf-item-status .icon-yuanquangou-mianzhuang` |
| `activeLeaf` | 当前选中条目 | `.leaf-item.is-active` |
| `unitTitle` | 播放器区域当前标题 | `.unit-title` |
| `video` | HTML5 视频元素 | `#video-box video` |
| `playButton` | 原生播放/恢复按钮 | `.xt_video_player_play_btn` |
| `speedButton` | 原生倍速控件 | `.xt_video_player_speed` |
| `speedLabel` | 倍速文字（相对于 `speedButton`） | `.xt_video_player_common_value` |
| `speedOption` | 倍速选项模板，`{speed}` 自动替换为数字 | `li[data-speed="{speed}"]` |
| `playerAlert` | 播放器错误/状态提示文字 | `.xt_alerttext` |
| `legacyUnfinishedItem` / `legacyType` / `legacyGoButton` | 旧版未完成列表入口的行、类型、进入按钮 | 见配置文件 |

修改前建议 `node src/cli.js inspect --config config.local.json` 验证 `hasTree`、`leafCount` 和队列；如果选择器错，脚本会报 `COURSE_TREE_NOT_FOUND` 或 `VIDEO_LOAD_TIMEOUT` 并有限重试后停止，不会盲点非视频元素。

### 人工介入检测

- `user.manualIntervention.urlIncludes`：URL 包含数组里任一字符串即视为登录/验证页（当前包含 `/web/?next=`、`/login`）。
- `user.manualIntervention.textMarkers`：页面可见文字包含任一标记即暂停并报人工处理（如“验证码”“请完成安全验证”“登录已失效”）。
- 这些标记只在页面确实出现时生效；脚本不会尝试点击验证、滑块、输入账号或使用其他途径绕过。若误报课程正文，可把文案改得更具体。

### 超时与重试

| 配置键 | 默认 | 何时调整 |
| --- | --- | --- |
| `timeoutsMs.pageLoadTimeoutMs` | 30000 | 打开入口、等目录出现慢时调大 |
| `timeoutsMs.videoLoadTimeoutMs` | 30000 | 切换后等 `video` 元数据/时长慢时调大 |
| `timeoutsMs.videoPlaybackTimeoutMs` | 5400000（90 分钟） | 单视频墙钟上限，应大于最长视频/目标倍速；防止无声卡死 |
| `timeoutsMs.completionStatusTimeoutMs` | 30000 | 自然结束后等目录完成图标的时间；提交慢时调大 |
| `timeoutsMs.completionPollIntervalMs` | 1000 | 结束后的确认读取间隔 |
| `timeoutsMs.playbackProgressCheckMs` | 2000 | 点播放后验证 `currentTime` 确实前进的观察窗 |
| `retries.maxPerVideo` | 3 | 每个视频首次失败后额外重试次数（总尝试=`maxPerVideo+1`）；上限 20，0=不重试 |
| `retries.baseDelayMs` / `backoffFactor` / `maxDelayMs` | 3000 / 1.5 / 30000 | 重试等待按指数退避并封顶 |

`coreLogic.healthCheckIntervalMs`（15000）是播放中低频状态/卡顿检查间隔，**不是**结束判断轮询；`ended` 事件会立即唤醒。`stallTimeoutMs`（60000）内未暂停但 `currentTime` 没前进会报 `PLAYBACK_STALLED` 并重试。`pauseGraceMs`（8000）与 `maxResumeAttempts`（2）控制意外暂停后自动点播放恢复的次数。

### 顺序与倍速

- `coreLogic.order = "curriculumOrder"`：待播视频按知识树中从上到下的顺序播放，无视当前选中的是哪一个。
- `coreLogic.order = "continueFromActive"`：当前选中项如果是未完成视频就排第一；否则从它之后最近的待播视频开始，走到目录末尾后回到开头补播更早的待播项。适合从当前学习位置续播。
- `coreLogic.targetSpeed`：默认 `1`（原速）；支持播放器提供的 `0.5 / 1 / 1.25 / 1.5 / 2`。要在播放器界面选 2 倍速，把本地覆盖写成 `"targetSpeed": 2`。脚本会要求 `speedLabel` 与 `video.playbackRate` 都等于目标值；`requireTargetSpeed=true` 时切速失败会重试并最终报错，不会偷偷降速。
- 当前播放器的倍速菜单需要指针在控件上出现真实的短距离移动才响应；`ensurePlaybackSpeed()` 用 Playwright 的浏览器鼠标事件完成这一正常交互，只点原生菜单，不直接写 `video.playbackRate`。

### 核心逻辑参数速查

| 配置键 | 用途 |
| --- | --- |
| `coreLogic.videoTypeText` | 只把标签文字等于它的未完成条目当视频（默认 `视频`） |
| `coreLogic.endedEvent` / `mediaErrorEvent` | 真实结束事件 / 媒体错误事件的名称（默认 `ended` / `error`） |
| `coreLogic.healthCheckIntervalMs` | 播放期低频健康检查间隔（默认 15000ms） |
| `coreLogic.stallTimeoutMs` | 未暂停但进度停滞多久判卡顿（默认 60000ms） |
| `coreLogic.pauseGraceMs` / `maxResumeAttempts` | 意外暂停的恢复宽限与最多自动恢复次数 |
| `coreLogic.maxProgressBackwardSeconds` | 进度明显倒退判定阈值（默认 3 秒；脚本本身从不拖动/回退） |

## 完整配置文件示例

下面是仓库中 [config.json](config.json) 的完整内容（每个可编辑项都有相邻中文注释；`config.example.json` 与此相同）。个人真实课程 URL、个人偏好倍速等请放到不提交的 `config.local.json`。

```json
{
  "version": 1,
  "_readme": "【说明】带下划线前缀的键只是中文注释，程序会忽略。user 是用户配置，coreLogic 是核心逻辑参数。修改前请先运行 npm run check 验证；敏感信息不要写入本文件。",

  "user": {
    "_comment_courseUrl": "【用途】课程入口 URL；【格式】必须是 https:// 开头的完整网址；【修改】复制你浏览器中该课程的视频页或旧版学习日志页网址。不要写入密码、Cookie 或 Token。",
    "courseUrl": "https://changjiang.yuketang.cn/v2/web/studentLog/YOUR_CLASSROOM_ID?tab=unfinished",

    "browser": {
      "_comment_cdpEndpoint": "【用途】Playwright 连接的浏览器调试地址；【格式】http://主机:端口；【修改】与 npm run browser 使用的调试端口保持一致。",
      "cdpEndpoint": "http://127.0.0.1:9222",
      "_comment_profileDir": "【用途】独立浏览器配置目录，用于保存登录状态；【格式】相对项目根目录的路径；【修改】保持默认即可，该目录已被 .gitignore 排除。",
      "profileDir": ".browser-profile",
      "_comment_executablePath": "【用途】启动独立浏览器时使用的 Edge/Chrome 可执行文件；【格式】绝对路径字符串，Windows 反斜杠需双写为 \\\\；【修改】如安装位置不同，改为你的 msedge.exe 或 chrome.exe 实际路径。",
      "executablePath": "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe"
    },

    "selectors": {
      "_comment_courseTree": "【用途】定位课程知识树根节点；【格式】CSS 选择器；【修改】页面改版导致目录消失时，在 DevTools 中检查新的目录根节点并替换。",
      "courseTree": ".learning-space-student-chapter-nav",
      "_comment_leafItem": "【用途】定位知识树中每个知识点条目；【格式】CSS 选择器，按文档顺序对应实际课程顺序；【修改】选择器变化时替换，必须能匹配全部 108 个知识点条目。",
      "leafItem": ".learning-space-student-chapter-nav .leaf-item",
      "_comment_leafTag": "【用途】读取知识点类型（视频、图文、考试等）；【格式】相对于 leafItem 的 CSS 选择器；【修改】仅当条目内部结构变化时修改。",
      "leafTag": ".leaf-item-tag",
      "_comment_leafTitle": "【用途】读取知识点标题并定位要点击的文字；【格式】相对于 leafItem 的 CSS 选择器；【修改】页面改版导致标题读不到时替换。",
      "leafTitle": ".leaf-item-title",
      "_comment_completedMarker": "【用途】判断知识点是否已完成。存在该元素=已完成，不存在=未完成；【格式】相对于 leafItem 的 CSS 选择器；【修改】若平台更换完成图标类名，用新的唯一类名替换。",
      "completedMarker": ".leaf-item-status .icon-yuanquangou-mianzhuang",
      "_comment_activeLeaf": "【用途】识别当前选中的知识点；【格式】CSS 选择器；【修改】通常保持默认。",
      "activeLeaf": ".leaf-item.is-active",
      "_comment_unitTitle": "【用途】读取播放器上方当前知识点标题，用于确认切换正确；【格式】CSS 选择器；【修改】若标题区域改版，替换为显示当前知识点标题的元素。",
      "unitTitle": ".unit-title",
      "_comment_video": "【用途】定位当前 HTML5 <video> 播放器；【格式】CSS 选择器；【修改】站点换播放器时，在 DevTools 中确认新的 video 元素选择器。",
      "video": "#video-box video",
      "_comment_playButton": "【用途】点击以开始或恢复播放（使用网站原生播放按钮，不直接伪造播放事件）；【格式】CSS 选择器；【修改】仅当播放器控件改版时替换。",
      "playButton": ".xt_video_player_play_btn",
      "_comment_speedButton": "【用途】打开播放器原生倍速菜单的控件；【格式】CSS 选择器；【修改】仅当倍速控件改版时替换。",
      "speedButton": ".xt_video_player_speed",
      "_comment_speedLabel": "【用途】读取当前倍速文字；【格式】相对于 speedButton 的 CSS 选择器；【修改】通常保持默认。",
      "speedLabel": ".xt_video_player_common_value",
      "_comment_speedOption": "【用途】在倍速菜单内选择目标速度；【格式】相对于 speedButton 的 CSS 选择器，{speed} 会替换为数字（如 2、1.5）；【修改】保持 {speed} 占位符，只改周围的选择器。",
      "speedOption": "li[data-speed=\"{speed}\"]",
      "_comment_playerAlert": "【用途】读取播放器错误提示（如加载失败）；【格式】CSS 选择器；【修改】提示框改版时替换。",
      "playerAlert": ".xt_alerttext",
      "_comment_legacyUnfinishedItem": "【用途】仅当入口是旧版学习日志页时，定位“未完成”列表中的任务行；【格式】CSS 选择器；【修改】仅旧版入口页面改版时替换。",
      "legacyUnfinishedItem": ".unfinished-study__list > .unfinished-study__item",
      "_comment_legacyType": "【用途】读取旧版任务行类型，以挑选第一个视频进入新版学习空间；【格式】相对于 legacyUnfinishedItem 的 CSS 选择器；【修改】通常保持默认。",
      "legacyType": ".unfinished-study__type-text",
      "_comment_legacyGoButton": "【用途】点击旧版任务行的进入按钮；【格式】相对于 legacyUnfinishedItem 的 CSS 选择器；【修改】通常保持默认。",
      "legacyGoButton": ".unfinished-study__arrow"
    },

    "manualIntervention": {
      "_comment_urlIncludes": "【用途】URL 含下列任一文本时，判定为登录页/验证页并要求人工处理；【格式】字符串数组，区分大小写；【修改】只添加登录或验证页面独有的路径片段，不要写泛化的 '/'。",
      "urlIncludes": [
        "/web/?next=",
        "/login"
      ],
      "_comment_textMarkers": "【用途】可见页面文字含下列任一标记时暂停并交还人工处理；【格式】中文字符串数组；【修改】按平台实际验证文案增删，保持文案足够具体以避免误判课程正文。",
      "textMarkers": [
        "请完成安全验证",
        "请完成验证",
        "拖动滑块",
        "滑块验证",
        "验证码",
        "登录已失效",
        "请重新登录"
      ]
    },

    "timeoutsMs": {
      "_comment_pageLoadTimeoutMs": "【用途】连接浏览器、打开课程入口、等待课程目录出现的总超时；【格式】正整数，毫秒；【修改】网络慢时可调大，建议 15000–120000。",
      "pageLoadTimeoutMs": 30000,
      "_comment_videoLoadTimeoutMs": "【用途】切换到知识点后，等待 video 元素、元数据和时长就绪的最长时间；【格式】正整数，毫秒；【修改】网络慢时调大，建议 15000–120000。",
      "videoLoadTimeoutMs": 30000,
      "_comment_videoPlaybackTimeoutMs": "【用途】单个视频允许播放的最长墙钟时间，防止无声卡死导致无限运行；【格式】正整数，毫秒；【修改】应大于最长视频在目标倍速下的时长，默认 90 分钟。",
      "videoPlaybackTimeoutMs": 5400000,
      "_comment_completionStatusTimeoutMs": "【用途】视频触发 ended 后，等待目录出现“已完成”标记的最长时间；【格式】正整数，毫秒；【修改】网络提交慢时可调大，建议 10000–120000。",
      "completionStatusTimeoutMs": 30000,
      "_comment_completionPollIntervalMs": "【用途】等待“已完成”标记时的读取间隔；【格式】正整数，毫秒；【修改】建议 500–3000，仅用于结束后的状态确认。",
      "completionPollIntervalMs": 1000,
      "_comment_playbackProgressCheckMs": "【用途】启动播放后，验证时间确实前进的观测窗口；【格式】正整数，毫秒；【修改】建议 1000–5000，过短可能误判缓冲。",
      "playbackProgressCheckMs": 2000,
      "_comment_loadPollIntervalMs": "【用途】等待目录/播放器加载时的读取间隔；【格式】正整数，毫秒；【修改】建议 250–1000。",
      "loadPollIntervalMs": 500
    },

    "retries": {
      "_comment_maxPerVideo": "【用途】每个视频失败后最多重试几次（不含首次尝试）；【格式】非负整数；【修改】默认 3 次，0 表示不重试；达到上限会停止并报错，不会无限循环。",
      "maxPerVideo": 3,
      "_comment_baseDelayMs": "【用途】首次重试前等待时间，后续按 backoffFactor 递增；【格式】非负整数，毫秒；【修改】网络不稳可改为 5000。",
      "baseDelayMs": 3000,
      "_comment_backoffFactor": "【用途】重试等待时间的递增倍数；【格式】大于等于 1 的数字；【修改】默认 1.5，即 3s、4.5s、6.75s。",
      "backoffFactor": 1.5,
      "_comment_maxDelayMs": "【用途】单次重试等待时间上限；【格式】非负整数，毫秒；【修改】默认 30000。",
      "maxDelayMs": 30000
    }
  },

  "coreLogic": {
    "_comment_order": "【用途】选择待播放视频的排队顺序；【格式】curriculumOrder=从知识树最前面开始按目录顺序；continueFromActive=从当前选中项开始向后，到末尾后回到开头补播；【修改】默认 curriculumOrder，续播当前学习位置用 continueFromActive。",
    "order": "curriculumOrder",
    "_comment_targetSpeed": "【用途】期望播放倍速，必须使用播放器界面提供的倍速；【格式】数字，当前站点支持 0.5 / 1 / 1.25 / 1.5 / 2；【修改】1 表示原速；2 表示播放器原生 2 倍速。脚本不会直接写 currentTime 或伪造事件。",
    "targetSpeed": 1,
    "_comment_requireTargetSpeed": "【用途】是否要求倍速切换成功后继续；【格式】true/false；【修改】true 时若所选倍速不可用会按异常处理并重试，不会悄悄降速运行。",
    "requireTargetSpeed": true,
    "_comment_videoTypeText": "【用途】区分视频知识点的标签文字；【格式】与目录条目类型文字完全一致；【修改】默认“视频”，只有平台更改类型名称时修改。",
    "videoTypeText": "视频",
    "_comment_endedEvent": "【用途】判断视频自然播放结束的 HTML5 Video 事件名；【格式】浏览器事件名字符串；【修改】默认 ended，通常无需修改。",
    "endedEvent": "ended",
    "_comment_mediaErrorEvent": "【用途】播放器媒体出错事件名；【格式】浏览器事件名字符串；【修改】默认 error，通常无需修改。",
    "mediaErrorEvent": "error",
    "_comment_healthCheckIntervalMs": "【用途】视频播放期间低频健康检查（状态、卡顿、页面异常）的间隔；【格式】正整数，毫秒；【修改】默认 15000；结束判断不依赖此轮询，而由 ended 事件立即触发。",
    "healthCheckIntervalMs": 15000,
    "_comment_stallTimeoutMs": "【用途】未暂停但 currentTime 持续多久不前进时，判定播放卡住并重试；【格式】正整数，毫秒；【修改】默认 60000，网络差可调大。",
    "stallTimeoutMs": 60000,
    "_comment_pauseGraceMs": "【用途】发现视频意外暂停后，等待多久再自动点击播放恢复；【格式】正整数，毫秒；【修改】默认 8000，避免把短暂缓冲误当成暂停。",
    "pauseGraceMs": 8000,
    "_comment_maxResumeAttempts": "【用途】同一视频播放中最多自动恢复播放的次数；【格式】非负整数；【修改】默认 2，超过则交给外层重试/报错，避免无限点击。",
    "maxResumeAttempts": 2,
    "_comment_maxProgressBackwardSeconds": "【用途】允许的正常进度回退误差；明显倒退视为异常并重试；【格式】非负数字，秒；【修改】默认 3，脚本本身不执行任何拖动进度操作。",
  on`。

```json
{
  "version": 1,
  "_readme": "【说明】带下划线前缀的键只是中文注释，程序会忽略。user 是用户配置，coreLogic 是核心逻辑参数。修改前请先运行 npm run check 验证；敏感信息不要写入本文件。",

  "user": {
    "_comment_courseUrl": "【用途】课程入口 URL；【格式】必须是 https:// 开头的完整网址；【修改】复制你浏览器中该课程的视频页或旧版学习日志页网址。不要写入密码、Cookie 或 Token。",
    "courseUrl": "https://changjiang.yuketang.cn/v2/web/studentLog/YOUR_CLASSROOM_ID?tab=unfinished",

    "browser": {
      "_comment_cdpEndpoint": "【用途】Playwright 连接的浏览器调试地址；【格式】http://主机:端口；【修改】与 npm run browser 使用的调试端口保持一致。",
      "cdpEndpoint": "http://127.0.0.1:9222",
      "_comment_profileDir": "【用途】独立浏览器配置目录，用于保存登录状态；【格式】相对项目根目录的路径；【修改】保持默认即可，该目录已被 .gitignore 排除。",
      "profileDir": ".browser-profile",
      "_comment_executablePath": "【用途】启动独立浏览器时使用的 Edge/Chrome 可执行文件；【格式】绝对路径字符串，Windows 反斜杠需双写为 \\\\；【修改】如安装位置不同，改为你的 msedge.exe 或 chrome.exe 实际路径。",
      "executablePath": "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe"
    },

    "selectors": {
      "_comment_courseTree": "【用途】定位课程知识树根节点；【格式】CSS 选择器；【修改】页面改版导致目录消失时，在 DevTools 中检查新的目录根节点并替换。",
      "courseTree": ".learning-space-student-chapter-nav",
      "_comment_leafItem": "【用途】定位知识树中每个知识点条目；【格式】CSS 选择器，按文档顺序对应实际课程顺序；【修改】选择器变化时替换，必须能匹配全部 108 个知识点条目。",
      "leafItem": ".learning-space-student-chapter-nav .leaf-item",
      "_comment_leafTag": "【用途】读取知识点类型（视频、图文、考试等）；【格式】相对于 leafItem 的 CSS 选择器；【修改】仅当条目内部结构变化时修改。",
      "leafTag": ".leaf-item-tag",
      "_comment_leafTitle": "【用途】读取知识点标题并定位要点击的文字；【格式】相对于 leafItem 的 CSS 选择器；【修改】页面改版导致标题读不到时替换。",
      "leafTitle": ".leaf-item-title",
      "_comment_completedMarker": "【用途】判断知识点是否已完成。存在该元素=已完成，不存在=未完成；【格式】相对于 leafItem 的 CSS 选择器；【修改】若平台更换完成图标类名，用新的唯一类名替换。",
      "completedMarker": ".leaf-item-status .icon-yuanquangou-mianzhuang",
      "_comment_activeLeaf": "【用途】识别当前选中的知识点；【格式】CSS 选择器；【修改】通常保持默认。",
      "activeLeaf": ".leaf-item.is-active",
      "_comment_unitTitle": "【用途】读取播放器上方当前知识点标题，用于确认切换正确；【格式】CSS 选择器；【修改】若标题区域改版，替换为显示当前知识点标题的元素。",
      "unitTitle": ".unit-title",
      "_comment_video": "【用途】定位当前 HTML5 <video> 播放器；【格式】CSS 选择器；【修改】站点换播放器时，在 DevTools 中确认新的 video 元素选择器。",
      "video": "#video-box video",
      "_comment_playButton": "【用途】点击以开始或恢复播放（使用网站原生播放按钮，不直接伪造播放事件）；【格式】CSS 选择器；【修改】仅当播放器控件改版时替换。",
      "playButton": ".xt_video_player_play_btn",
      "_comment_speedButton": "【用途】打开播放器原生倍速菜单的控件；【格式】CSS 选择器；【修改】仅当倍速控件改版时替换。",
      "speedButton": ".xt_video_player_speed",
      "_comment_speedLabel": "【用途】读取当前倍速文字；【格式】相对于 speedButton 的 CSS 选择器；【修改】通常保持默认。",
      "speedLabel": ".xt_video_player_common_value",
      "_comment_speedOption": "【用途】在倍速菜单内选择目标速度；【格式】相对于 speedButton 的 CSS 选择器，{speed} 会替换为数字（如 2、1.5）；【修改】保持 {speed} 占位符，只改周围的选择器。",
      "speedOption": "li[data-speed=\"{speed}\"]",
      "_comment_playerAlert": "【用途】读取播放器错误提示（如加载失败）；【格式】CSS 选择器；【修改】提示框改版时替换。",
      "playerAlert": ".xt_alerttext",
      "_comment_legacyUnfinishedItem": "【用途】仅当入口是旧版学习日志页时，定位“未完成”列表中的任务行；【格式】CSS 选择器；【修改】仅旧版入口页面改版时替换。",
      "legacyUnfinishedItem": ".unfinished-study__list > .unfinished-study__item",
      "_comment_legacyType": "【用途】读取旧版任务行类型，以挑选第一个视频进入新版学习空间；【格式】相对于 legacyUnfinishedItem 的 CSS 选择器；【修改】通常保持默认。",
      "legacyType": ".unfinished-study__type-text",
      "_comment_legacyGoButton": "【用途】点击旧版任务行的进入按钮；【格式】相对于 legacyUnfinishedItem 的 CSS 选择器；【修改】通常保持默认。",
      "legacyGoButton": ".unfinished-study__arrow"
    },

    "manualIntervention": {
      "_comment_urlIncludes": "【用途】URL 含下列任一文本时，判定为登录页/验证页并要求人工处理；【格式】字符串数组，区分大小写；【修改】只添加登录或验证页面独有的路径片段，不要写泛化的 '/'。",
      "urlIncludes": [
        "/web/?next=",
        "/login"
      ],
      "_comment_textMarkers": "【用途】可见页面文字含下列任一标记时暂停并交还人工处理；【格式】中文字符串数组；【修改】按平台实际验证文案增删，保持文案足够具体以避免误判课程正文。",
      "textMarkers": [
        "请完成安全验证",
        "请完成验证",
        "拖动滑块",
        "滑块验证",
        "验证码",
        "登录已失效",
        "请重新登录"
      ]
    },

    "timeoutsMs": {
      "_comment_pageLoadTimeoutMs": "【用途】连接浏览器、打开课程入口、等待课程目录出现的总超时；【格式】正整数，毫秒；【修改】网络慢时可调大，建议 15000–120000。",
      "pageLoadTimeoutMs": 30000,
      "_comment_videoLoadTimeoutMs": "【用途】切换到知识点后，等待 video 元素、元数据和时长就绪的最长时间；【格式】正整数，毫秒；【修改】网络慢时调大，建议 15000–120000。",
      "videoLoadTimeoutMs": 30000,
      "_comment_videoPlaybackTimeoutMs": "【用途】单个视频允许播放的最长墙钟时间，防止无声卡死导致无限运行；【格式】正整数，毫秒；【修改】应大于最长视频在目标倍速下的时长，默认 90 分钟。",
      "videoPlaybackTimeoutMs": 5400000,
      "_comment_completionStatusTimeoutMs": "【用途】视频触发 ended 后，等待目录出现“已完成”标记的最长时间；【格式】正整数，毫秒；【修改】网络提交慢时可调大，建议 10000–120000。",
      "completionStatusTimeoutMs": 30000,
      "_comment_completionPollIntervalMs": "【用途】等待“已完成”标记时的读取间隔；【格式】正整数，毫秒；【修改】建议 500–3000，仅用于结束后的状态确认。",
      "completionPollIntervalMs": 1000,
      "_comment_playbackProgressCheckMs": "【用途】启动播放后，验证时间确实前进的观测窗口；【格式】正整数，毫秒；【修改】建议 1000–5000，过短可能误判缓冲。",
      "playbackProgressCheckMs": 2000,
      "_comment_loadPollIntervalMs": "【用途】等待目录/播放器加载时的读取间隔；【格式】正整数，毫秒；【修改】建议 250–1000。",
      "loadPollIntervalMs": 500
    },

    "retries": {
      "_comment_maxPerVideo": "【用途】每个视频失败后最多重试几次（不含首次尝试）；【格式】非负整数；【修改】默认 3 次，0 表示不重试；达到上限会停止并报错，不会无限循环。",
      "maxPerVideo": 3,
      "_comment_baseDelayMs": "【用途】首次重试前等待时间，后续按 backoffFactor 递增；【格式】非负整数，毫秒；【修改】网络不稳可改为 5000。",
      "baseDelayMs": 3000,
      "_comment_backoffFactor": "【用途】重试等待时间的递增倍数；【格式】大于等于 1 的数字；【修改】默认 1.5，即 3s、4.5s、6.75s。",
      "backoffFactor": 1.5,
      "_comment_maxDelayMs": "【用途】单次重试等待时间上限；【格式】非负整数，毫秒；【修改】默认 30000。",
      "maxDelayMs": 30000
    }
  },

  "coreLogic": {
    "_comment_order": "【用途】选择待播放视频的排队顺序；【格式】curriculumOrder=从知识树最前面开始按目录顺序；continueFromActive=从当前选中项开始向后，到末尾后回到开头补播；【修改】默认 curriculumOrder，续播当前学习位置用 continueFromActive。",
    "order": "curriculumOrder",
    "_comment_targetSpeed": "【用途】期望播放倍速，必须使用播放器界面提供的倍速；【格式】数字，当前站点支持 0.5 / 1 / 1.25 / 1.5 / 2；【修改】1 表示原速；2 表示播放器原生 2 倍速。脚本不会直接写 currentTime 或伪造事件。",
    "targetSpeed": 1,
    "_comment_requireTargetSpeed": "【用途】是否要求倍速切换成功后继续；【格式】true/false；【修改】true 时若所选倍速不可用会按异常处理并重试，不会悄悄降速运行。",
    "requireTargetSpeed": true,
    "_comment_videoTypeText": "【用途】区分视频知识点的标签文字；【格式】与目录条目类型文字完全一致；【修改】默认“视频”，只有平台更改类型名称时修改。",
    "videoTypeText": "视频",
    "_comment_endedEvent": "【用途】判断视频自然播放结束的 HTML5 Video 事件名；【格式】浏览器事件名字符串；【修改】默认 ended，通常无需修改。",
    "endedEvent": "ended",
    "_comment_mediaErrorEvent": "【用途】播放器媒体出错事件名；【格式】浏览器事件名字符串；【修改】默认 error，通常无需修改。",
    "mediaErrorEvent": "error",
    "_comment_healthCheckIntervalMs": "【用途】视频播放期间低频健康检查（状态、卡顿、页面异常）的间隔；【格式】正整数，毫秒；【修改】默认 15000；结束判断不依赖此轮询，而由 ended 事件立即触发。",
    "healthCheckIntervalMs": 15000,
    "_comment_stallTimeoutMs": "【用途】未暂停但 currentTime 持续多久不前进时，判定播放卡住并重试；【格式】正整数，毫秒；【修改】默认 60000，网络差可调大。",
    "stallTimeoutMs": 60000,
    "_comment_pauseGraceMs": "【用途】发现视频意外暂停后，等待多久再自动点击播放恢复；【格式】正整数，毫秒；【修改】默认 8000，避免把短暂缓冲误当成暂停。",
    "pauseGraceMs": 8000,
    "_comment_maxResumeAttempts": "【用途】同一视频播放中最多自动恢复播放的次数；【格式】非负整数；【修改】默认 2，超过则交给外层重试/报错，避免无限点击。",
    "maxResumeAttempts": 2,
    "_comment_maxProgressBackwardSeconds": "【用途】允许的正常进度回退误差；明显倒退视为异常并重试；【格式】非负数字，秒；【修改】默认 3，脚本本身不执行任何拖动进度操作。",
    "maxProgressBackwardSeconds": 3
  }
}
```

本地覆盖示例（`config.local.json`，不进入 Git）：

```json
{
  "user": {
    "courseUrl": "https://changjiang.yuketang.cn/v2/web/studentLog/YOUR_CLASSROOM_ID?tab=unfinished"
  },
  "coreLogic": {
    "order": "continueFromActive",
    "targetSpeed": 2
  }
}
```

> 上述示例中的数字只是演示哪些键可以覆盖；你自己的课程请替换为浏览器地址栏里的真实 URL。不要提交自己的 `config.local.json`。

## 日志、状态与退出码

每次 `browser` / `inspect` / `run` 都会在 `logs/` 写入：

- `run-<runId>.log`：便于人阅读的时间戳文本；
- `run-<runId>.jsonl`：一行一事件的机器可读日志；
- `run-<runId>.summary.json`：最终状态、初始/最终统计、完成条目、剩余待播、错误摘要。

常见事件：`run_planned`、`queue_item`、`video_attempt_start`、`open_leaf`、`video_loaded`、`speed_switched_via_ui`、`click_native_play`、`video_playing`、`playback_monitor_started`、`video_progress`、`ended_event_received`、`completion_marked`、`video_completed`、`video_retry_scheduled`、`run_completed`、`run_aborted`。`summary.status` 可能是 `completed`、`partial_completed`、`dry_run`、`manual_intervention_required`、`failed`、`stopped`。

退出码：

| 退出码 | 含义 |
| --- | --- |
| 0 | `check`/`inspect` 成功，或 `run` 完成计划（全量要求最终待播视频为 0） |
| 1 | 运行失败、重试耗尽或最终核验发现仍有待播视频 |
| 2 | 配置错误（含非法命令行参数） |
| 3 | 需要人工登录或验证；请到自动化窗口处理后重新运行 |
| 4 | 无法连接调试浏览器 |
| 130 | 收到停止请求；脚本尝试用原生按钮暂停 |

**断点续跑**：没有额外的隐藏状态文件。再次执行 `run` 时会重新读取页面完成图标，已完成项自动跳过，未完成项继续；这也能纠正上次中断留下的不一致。若同一目标重试，脚本会 `page.reload()` 后依靠平台保存的观看进度续播，不写入/修改任何学习记录。

## 异常处理与人工介入

- **加载超时 / 视频元素消失 / 媒体 error**：记录 `VIDEO_LOAD_TIMEOUT`、`MEDIA_ERROR` 等，进入有限重试；等待按 `baseDelayMs × backoffFactor^(n-1)` 递增并封顶。
- **意外暂停**：等待 `pauseGraceMs` 后最多自动点击播放 `maxResumeAttempts` 次；仍暂停则交给外层重试/最终失败。
- **卡顿**：未暂停但 `currentTime` 超过 `stallTimeoutMs` 没前进，判 `PLAYBACK_STALLED`；重试前刷新页面。
- **错误跳转 / 当前标题变了**：`UNEXPECTED_NAVIGATION`，不把别的内容计入完成，进入重试。
- **视频结束但目录没完成标记**：`COMPLETION_NOT_CONFIRMED`，重试确认；若一直不出现最终停止，绝不会报告成功或悄悄跳下一个。
- **重试耗尽**：`RETRIES_EXHAUSTED`，记录目标索引、标题、最后错误码，退出 1。
- **登录失效 / 验证码 / 安全验证**：`ManualInterventionError`，专用退出码 3；若正在播放会尽力点击原生按钮暂停。**不会自动填账号密码、破解验证码或绕过安全机制**。请在同一自动化浏览器窗口手动完成后重新运行。
- **停止**：支持 Ctrl+C / SIGTERM 设置停止标志，下一次健康检查时暂停并写 `stopped` 摘要。

## 测试

```powershell
npm test
```

离线测试使用 Node 内置测试运行器，覆盖：

1. 配置合法性与中文错误提示（非法 URL、协议、超时、顺序、倍速、重试上限、`{speed}` 占位符）；
2. 每个可编辑配置项都有相邻中文注释；
3. 本地覆盖只改指定字段、非法 JSON 提示；
4. 泛型知识树 fixture：只挑未完成视频、两种排序、回绕、重复标题唯一匹配、统计；
5. 重试退避、最大尝试次数、不可重试错误立即抛出、倍速文字解析。

**真实页面实测建议**：

1. `inspect` 核对 `leafCount`/`pendingVideos`/计划队列；
2. 先跑 `--limit 1` 或 `--only-index N`，观察日志里出现 `speed_switched_via_ui`、`click_native_play`、`video_playing`、`ended_event_received`、`completion_marked`、`video_completed`；
3. 对比测试前后目录：只应多一个已完成图标，没有其他视频被错误点完成、没有重复条目；
4. 再跑全量并在结束后核对 `summary.status === "completed"` 且 `final.remainingPendingVideos` 为空。

本项目发布于 GitHub 前的开发实测环境：Windows、Microsoft Edge 159、Node.js 24.22.3、`playwright-core` 1.66.1。

## 常见问题（FAQ）

**Q1：`check` 通过但 `inspect` 报无法连接 `http://127.0.0.1:9222`？**

先执行 `node src/cli.js browser --config config.local.json`。若仍失败，确认端口没有被其他程序占用、`user.browser.cdpEndpoint` 与启动端口一致、Edge/Chrome 路径正确。脚本只连接你指定的本机调试端点。

**Q2：打开自动化窗口后是登录页？**

这是正常现象：工具用独立 profile，不会读取默认浏览器的登录状态。请直接在该窗口扫码/登录，并在同一窗口确认能看到课程视频和左侧目录。登录失效时重新运行也会以退出码 3 提示，脚本不会尝试绕过。

**Q3：`inspect` 的目录和网页「未完成」数量不一致？**

`inspect` 用知识树完成图标统计，包含所有未完成的「视频」条目；网页「未完成」还混合了图文、考试、课堂等。用 `pendingVideos` 对应网页的「视频」待办数量。非视频待办不会由本工具处理，所以全量视频完成后网页可能仍有非视频待办/考试。

**Q4：运行时窗口失去焦点、被最小化或切到其他标签？**

视频播放可能被浏览器节能/后台节流，标签页也可能停止解码或心跳。建议保持自动化窗口在**前台且不要最小化**，运行期间不要手动暂停、切知识点、切换页面或再次执行脚本。

**Q5：报 `SPEED_NOT_APPLIED` 或 `PLAYBACK_SPEED_MISMATCH`？**

检查 `coreLogic.targetSpeed` 是否是页面倍速菜单中存在的值（当前站点为 0.5/1/1.25/1.5/2），以及 `speedButton`/`speedOption` 选择器是否仍正确。该播放器要求指针在速度控件内有移动后选项点击才会生效，脚本已做短距离移动；如果平台更新了交互，需要更新选择器或适配。若不想倍速，设 `targetSpeed: 1`。若无法切到目标倍速且 `requireTargetSpeed: true`，脚本会重试后失败，避免耗时长却不合预期。

**Q6：报 `COMPLETION_NOT_CONFIRMED`？**

说明 `ended` 已收到，但目录的完成图标在限定时间内没出现。可能网络提交慢、平台判定未满足完成条件、完成图标类名变了，或需要刷新。先 `inspect` 看该条目是否已完成；已完成为已完成图标选择器正确但可能延迟，可调大 `completionStatusTimeoutMs`；未完成为平台侧计时/提交问题，脚本不会跳过或伪造。

**Q7：如何只重试一个失败的知识点？**

`inspect` 输出每个计划项的 `index`；确认它仍未完成后运行 `node src/cli.js run --config config.local.json --only-index <index>`。若它已完成，脚本会提示不是待播视频。重试不会重复播放已完成项。

**Q8：为什么不直接把用户的默认 Edge 窗口拿来做 CDP？**

新版 Chromium 会忽略对默认用户数据目录开启远程调试的开关；复制默认 Profile 的 Cookie 又涉及敏感凭据且做法不可靠。本工具改用独立 profile + 手动登录，配置和仓库中永远不需要出现 Cookie、Token 或密码。

**Q9：它会把图文/考试/课堂签到也做完吗？**

不会。`videoTypeText` 默认只匹配「视频」。未完成图文、课堂、考试等 11 项在视频全完成后仍会保留。请自己完成需要阅读、答题或签到的内容。工具也不适合用于规避监考、刷课或其他违规目的。

**Q10：页面改版了怎么办？**

先用 `inspect` 定位是目录还是播放器选择器失效，再在 `user.selectors` 中替换对应 CSS 选择器；核心逻辑无需改。若页面路由/加载方式变了，才需改 `src/browser.js`。改完先 `npm test`，再用 `--limit 1` 验证。

## 已知边界与后续改进

- 页面的 CSS 类名和交互结构由平台控制，存在改版风险；本工具所有页面特征均集中在 `config.json`，但不能预测结构以外的变化。
- 只支持当前观察到的「新版 AI 工作空间知识树页」及旧版 `tab=unfinished` 入口；其他课程类型（如旧版单独的播放页、需要插件/DRM/客户端的内容）未验证。
- 视频加载/完成为平台异步行为；若平台延迟更新完成图标超过超时，可调大 `completionStatusTimeoutMs` 后重跑。
- 登录/验证码/考试等需要人工的环节始终不自动处理。若课程限制访问时间或要求交互式弹题，脚本会停在异常或无法确认完成处，而不是绕过。
- 无头模式未用于实测（部分视频/反爬/省电策略在无界面环境可能不同）；建议使用可见的前台独立浏览器窗口。
- 当前播放器倍速由平台 UI 决定；如果平台隐藏/禁用倍速，脚本会按配置失败，不会绕过前端限制。

## 安全与隐私

- 公开的基础配置只有占位 URL 和页面特征，不含账号、密码、Cookie、Token、Session ID 或个人浏览器 Profile。
- `.browser-profile/`、`config.local.json`、`logs/` 均被 `.gitignore` 排除；提交前请运行 `git status`、`git diff --cached` 并确认没有敏感文件/真实班级 URL 一旦不想公开。
- 日志只保存在本地，包含知识点标题、时间、进度和错误码；不会上传到任何第三方服务。
- 脚本仅连接本机回环调试端口，不发送数据到外部服务器，也不访问 GitHub 或学习记录的写接口（页面自身正常心跳/观看请求由原站点播放器发出）。
