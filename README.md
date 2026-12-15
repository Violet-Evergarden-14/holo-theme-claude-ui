<p align="center">
  <img src="docs/cover.jpg" width="100%" alt="Holo Claude：赫萝主题的 Claude Code 桌面客户端">
</p>

<h1 align="center">Holo Claude</h1>

<p align="center">
  <b>给 Claude Code 的一层赫萝主题桌面壳</b><br>
  羊皮纸、麦金、12 秒开场、会偷看的她，以及能展开的工作流。
</p>

<p align="center">
  <img alt="license" src="https://img.shields.io/badge/license-MIT-c8a04a">
  <img alt="version" src="https://img.shields.io/badge/version-0.3.20-c8a04a">
  <img alt="platform" src="https://img.shields.io/badge/Windows-x64-c8a04a">
  <img alt="electron" src="https://img.shields.io/badge/Electron-45-c8a04a">
  <img alt="engine" src="https://img.shields.io/badge/engine-Claude%20Code%20Agent%20SDK-c8a04a">
</p>

> 作者：**Violet-Evergarden-14** · [GitHub](https://github.com/Violet-Evergarden-14)
>
> 这不是另一个 agent。模型、工具、skills、hooks、子 agent、权限、上下文压缩全部来自
> **Claude Code**；这个项目只重做桌面界面、模型接入和工作流展示。

### 设计灵感与致谢

这个项目的视觉方向来自下面几位作者和项目，在此明确致谢：

- B 站作者空间：[440970219](https://space.bilibili.com/440970219)
- B 站作者空间：[2101057](https://space.bilibili.com/2101057)
- GitHub 项目：[1015677515/dsh-theme-holo](https://github.com/1015677515/dsh-theme-holo)

借鉴的部分主要包括：

- 赫萝主题的暖纸/麦金配色与视觉气质；
- 开场动画、偷看挂件、侧栏麦田、会话头像、羊皮纸便笺等装饰思路；
- 「赫萝的黄昏酒馆」独立场景的组织方式；
- README 的封面、目录和截图展示结构。

Claude Code 引擎与 Agent SDK 归 Anthropic 所有；本项目只做桌面壳和界面整合，不修改引擎。

---

## 目录

| 章节 | 内容 |
|---|---|
| [这是什么](#这是什么) | Claude Code 内核 + 独立桌面壳 |
| [界面预览](#界面预览) | 浅色、深色、工作流 |
| [功能一览](#功能一览) | 一页看完 |
| [安装](#安装) | 下载安装包 / 源码构建 |
| [使用](#使用) | 模型、权限、工作区、工作流 |
| [功能详解](#功能详解) | 主题、聊天、工作流、对话流程、文件、终端、托盘、更新 |
| [版本检测](#版本检测) | 启动自动检查，不强制更新 |
| [目录结构](#目录结构) | 代码在哪里 |
| [安全与隐私](#安全与隐私) | 凭据、会话隔离、截图数据 |
| [已知边界](#已知边界) | 说清楚做不到的事 |
| [许可证](#许可证) | 代码 MIT，素材仅个人使用 |

---

## 这是什么

**Holo Claude** 是一个 Windows 桌面客户端。它不实现自己的 agent，而是通过
[`@anthropic-ai/claude-agent-sdk`](https://www.npmjs.com/package/@anthropic-ai/claude-agent-sdk)
调用官方 Claude Code 引擎：

```text
Holo Claude 桌面壳
  └─ Claude Code Agent SDK（官方）
       └─ claude.exe（原生引擎）
            ├─ system prompt preset
            ├─ 工具 / skills / hooks / subagents
            ├─ 权限与上下文压缩
            └─ Workflow / 后台任务事件
```

因此：

- Claude Code 原来的工具链、`CLAUDE.md`、skills、hooks、agents 都照常加载；
- 可以用 `~/.claude/settings.json` 的现有配置，也可以在应用内接入自定义 API；
- 应用使用**独立的 `CLAUDE_CONFIG_DIR`**，不会和外部 Claude Code 插件/CLI 的会话串线；
- 界面、会话、工作区、模型选择都是这个桌面壳自己的。

> **默认不附带任何 API Key。** 首次启动没有模型来源，用户自己选择现有 Claude Code 配置，
> 或添加自定义连接。安装包和仓库里都不包含凭据。

---

## 界面预览

截图全部使用虚构演示数据（`D:/HoloDemo`、`Demo-Model`、`api.example.com`），不含真实路径或 Key。

| 浅色 · 麦秋晨光 | 深色 · 星夜麦田 |
|---|---|
| ![](docs/screenshots/light.jpg) | ![](docs/screenshots/dark.jpg) |

| 空会话 · 黄昏酒馆入口 | 工作流 · 计划优先 |
|---|---|
| ![](docs/screenshots/empty.jpg) | ![](docs/screenshots/workflow.jpg) |

| 模型菜单 · 先选模型再调 Effort | 设置 · 连接、代理、托盘、更新 |
|---|---|
| ![](docs/screenshots/model-menu.jpg) | ![](docs/screenshots/settings.jpg) |

| 内置终端 | 文件预览 |
|---|---|
| ![](docs/screenshots/terminal.jpg) | ![](docs/screenshots/file.jpg) |

---

## 功能一览

| 功能 | 说明 |
|---|---|
| **Claude Code 内核** | 官方 Agent SDK + 原生 `claude` 引擎，保留工具链和上下文能力 |
| **模型优先** | 模型菜单按来源分组；先选模型，再调这一轮模型的 Effort |
| **多来源** | 多个 Base URL / API Key；检测连通性、拉取模型；切换来源自动开新引擎会话 |
| **计划优先的工作流** | TodoWrite 的顶层步骤可折叠，展开看 PowerShell、文件修改、子 agent；无计划时按工具/文件归组 |
| **对话流程轨道** | 聊天右侧的流程轨道，按用户提问定位，当前一轮高亮，点击跳转 |
| **完整工作区** | 文件树、文件编辑/预览、PDF、Markdown、Office、图片、多个 PowerShell 终端、内置浏览器 |
| **公式与幻灯片** | `$...$` / `$$...$$` 用 KaTeX 渲染；PPTX 整页渲染，含 OMML 公式时优先调用本机 PowerPoint 导出 PDF |
| **上下文压缩** | 900k 自动 compact；状态栏可手动「释放上下文」，摘要后继续对话 |
| **Token 统计** | 底边栏累计显示本次会话输入/输出 token，自动用 k/M 缩写 |
| **图片与文件拖入** | 图片自动缩放压缩；任意文件拖入后转成路径引用 |
| **文件树实时刷新** | 监听工作区变化，外部新建/删除/重命名自动更新 |
| **复制** | 整个对话、单条消息、代码块都能一键复制 |
| **系统托盘** | 最小化/关闭可收进托盘，首次询问，之后记住选择 |
| **版本检测** | 启动自动检查 GitHub Release（可在设置关闭），设置里可手动检查；支持应用内下载、取消和安装更新，不强制更新 |
| **赫萝主题** | 浅色/深色/跟随系统；开场动画、麦田、偷看挂件、档案卡、羊皮纸便笺、黄昏酒馆 |

---

## 安装

### 直接使用

下载 [Releases](https://github.com/Violet-Evergarden-14/holo-theme-claude-ui/releases) 里的最新安装包：

```text
Holo-Claude-0.3.20-Setup.exe
```

也提供免安装目录（解压后运行 `Holo Claude.exe`）。目前只构建 **Windows x64**。

### 从源码构建

```bash
git clone https://github.com/Violet-Evergarden-14/holo-theme-claude-ui.git
cd holo-theme-claude-ui
npm install
npm run build
npm run dist          # 生成 NSIS 安装包
```

开发模式：

```bash
npm run dev
```

需要 Node.js 22+；打包需要 Windows 环境（原生 Claude Code 引擎是 win32-x64 包）。

---

## 使用

1. 启动后先选一个工作目录；也可以直接使用默认的主目录。
2. 打开 **设置 → 模型接入**：
   - 「Claude Code 配置」：直接读取 `~/.claude/settings.json` 的 env；
   - 「自定义来源」：填名称、Base URL、API Key → 检测连通性 → 选择默认模型 → 保存。
3. 点标题栏的模型芯片：
   - 按来源分组列出所有模型；
   - 选中模型后，下面的 Effort 滑块作用于这个模型；
   - 同一来源内换模型保留引擎会话；切到另一个来源会提示并开启新的引擎会话。
4. 输入框下方切换权限模式（Manual / Edit automatically / Plan / Auto），或按 `Shift+Tab`。
5. 右侧工作区可以打开文件、终端、浏览器；文件和终端共用标签栏。
6. 工作流面板在右侧「工作流」标签；状态条上的「工作流 x/y」也能直接打开。
7. 输入框上方的状态条有「停止」，生成中可以随时中断。

## 功能详解

### 主题与开场

- 浅色「麦秋晨光」、深色「星夜麦田」、跟随系统；
- 12 秒 canvas 实时开场，任意键/点击跳过，可单独开关音效；
- 侧栏麦田、会话头像、右上角偷看挂件、悬停档案卡、羊皮纸便笺；
- 空会话里的「赫萝的黄昏酒馆」会占满标题栏以下界面，点「离开酒馆」返回。

![开场](docs/screenshots/boot.jpg)

### 聊天

- 流式 Markdown、可折叠思考过程、工具卡片、编辑 diff、命令输出、token 用量；
- 生成中可继续输入，消息作为「插话」在当前小步骤结束后交给模型；
- 打开会话从顶部开始；开始生成后贴底跟随；手动上翻暂停，滑回底部恢复；
- 整个输入卡片除按钮外都可以点击聚焦；
- 图片会等比缩放到模型友好的尺寸后再发送；
- 非图片文件拖入输入框会插入 `[文件] 路径`，由 Claude Code 的文件工具读取。

### 工作流

工作流优先使用模型自己写的 **TodoWrite 计划** 作为顶层：

```text
打开冰箱门        [已完成]  ← 折叠
把大象放进去      [进行中]  ← 展开
  └─ PowerShell ...
  └─ 编辑 ...
  └─ 子 agent ...
关上冰箱门        [等待]
```

- 顶层步骤默认展开当前项、收起已完成项；
- 展开后才是这一层的命令、文件修改、子 agent、Workflow 阶段；
- 面板和子任务各自可折叠，工具栏支持全部展开/收起；
- 模型没有写 TodoWrite 时，会退回到按「运行命令 / 修改文件 / 读取文件」等连续工具归组，并显示提示；
- SDK 的 `task_started / task_progress / task_updated / task_notification` 事件会显示后台任务、进度摘要、最近工具、耗时、用量和错误。

### 对话流程

聊天区右侧中间有一条流程轨道：

- 按用户提问列出整段对话；
- 当前一轮金色高亮；
- 悬停展开卡片，点击平滑跳转；
- 图钉可以固定展开；
- 长对话里快速回到某一次提问。

### 文件与工作区

- 文件树支持展开、右键复制完整路径/相对路径；
- 文本文件可编辑保存，Markdown 渲染/源码切换，图片缩放；
- PDF 用 pdf.js 翻页、缩放、输入页码跳转；
- docx/xlsx/pptx 可在右侧编辑并保存回原文件；
- 文件树监听磁盘变化，外部新建/删除/重命名会自动刷新；
- 多个 PowerShell 持久终端：提示符显示当前路径、Tab 补全、Ctrl+C 复制选区、Ctrl+V 粘贴；
- 内置浏览器使用独立沙箱会话，不共享 Claude 登录态。

### 系统托盘

- 首次最小化或关闭时询问：收进托盘 / 保持任务栏 / 退出；
- 可勾选「记住我的选择」；
- 托盘图标单击/双击恢复窗口，右键可「显示主窗口 / 退出」；
- 设置 → 窗口行为可以随时改回「每次询问」「收进托盘」「任务栏 / 退出」。

### 版本检测

- 启动后在开场动画结束约 4 秒自动检查一次 GitHub Release；
- 发现新版本只弹一个赫萝主题提示框，不强制更新；
- 设置 → 关于与更新里可以手动「检查更新」；
- 网络不可用时自动检查保持静默，手动检查会提示失败原因。

![设置](docs/screenshots/settings.jpg)

---

## 目录结构

```text
electron/
  main.js        窗口、IPC、托盘、更新检查、app:// 协议、会话文件
  agent.js       Claude Agent SDK 封装、流事件、权限、中断、插话
  provider.js    模型连接、连通性检测、模型列表、DPAPI 加密
  settings.js    应用配置、~/.claude 隔离配置与迁移
  preload.cjs    最小化暴露给渲染层的 API
src/
  App.jsx        会话状态、事件归约、模型选择、主题、快捷键
  components/    标题栏、侧栏、聊天、流程轨道、工作流、工作区、弹窗
  lib/           消息/演示数据、工作流模型、图片压缩、工具函数
  theme/         赫萝主题：调色板、开场、偷看挂件、场景、档案卡
  styles/        app.css / workflow.css / horo-theme.css
tavern/          黄昏酒馆独立场景与素材
docs/            README 截图（虚构演示数据）
scripts/         开发联调脚本
build/           图标与打包资源
```

---

## 安全与隐私

- **仓库和安装包不含任何 API Key**；首次启动默认没有模型来源。
- 自定义 Token 用 Electron `safeStorage`（Windows DPAPI）加密写入本地 `config.json`；
  渲染层只拿到 `hasToken` 等摘要，拿不到明文或密文。
- 应用使用**独立的 `CLAUDE_CONFIG_DIR`**，会话文件也在应用自己的 `userData` 下；
  默认不与外部 Claude Code 插件、CLI 或终端会话混用。
- 会话 JSON 只保存聊天内容，不保存 env 或 Token。
- README 截图全部在虚构的 `D:/HoloDemo` 工作区、`Demo-Model`、`api.example.com` 下重新采集；
  不含真实用户名、项目路径、API 地址或 Key。

---

## 已知边界

- 仅提供 Windows x64 构建；其他平台需要对应的 Claude Code 原生引擎并调整 `electron-builder.yml`。
- 第三方网关对 **Effort** 和 **WebSearch** 的支持取决于服务端；代理只能解决 WebFetch 这类本地请求，解决不了网关没有实现的服务端工具。
- 终端是 PowerShell 的持久 stdin/stdout 会话，不是完整 PTY；vim/htop 等全屏交互程序不保证可用。
- Office 编辑不是 Office 全保真：复杂样式可能简化；xlsx 只保存单元格值和基础样式；pptx 只编辑文字。
- PDF 超大文件（>40 MB）不加载；Office 文件超过 30 MB 不预览。
- 内置浏览器是独立沙箱视图，不共享 Claude 的登录态。
- 切换模型来源会保留聊天记录，但开启新的 Claude Code 引擎会话（会话上下文绑定在来源上）。
- 没有写 TodoWrite 计划时，工作流只能按工具/文件做兜底归组，无法凭空推断“开门/放大象/关门”的语义。
- 黄昏酒馆素材来自原主题项目，随 app 本地打包，不联网。

---

## 素材与版权

设计灵感与致谢见文首[作者栏](#设计灵感与致谢)。

「赫萝的黄昏酒馆」页面代码与素材来自 `1015677515/dsh-theme-holo` 及其关联的
[holo-tavern-assets](https://github.com/1015677515/holo-tavern-assets)：
代码为 MIT，角色图片、模型、音频等素材仅限个人非商业使用，版权归原权利方。

Claude Code 引擎与 Agent SDK 归 Anthropic 所有；本项目只做桌面壳和界面整合，不修改引擎。

---

## 许可证

- **代码**：MIT，作者 **Violet-Evergarden-14**。
- **第三方主题/角色素材**：仅限个人非商业使用；MIT 只覆盖相应源码，不覆盖图片、模型、音频。
- 安装包中不包含任何用户凭据。
