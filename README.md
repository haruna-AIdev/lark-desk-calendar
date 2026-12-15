<div align="center">

# Lark Desk Calendar

**把飞书日历直接钉在 Windows 壁纸上，抬头就能看见，单击拖拽就能记改日程**

免费开源 · 不占任务栏 · 回到桌面依然留着 · 原地单击新建 / 拖拽改期调时长 · 可选说话快录与 8 秒撤回 · 约 3.70 MB

[![Latest Release](https://img.shields.io/github/v/release/haruna-AIdev/lark-desk-calendar?label=Latest%20Release&color=3370FF)](https://github.com/haruna-AIdev/lark-desk-calendar/releases/latest)
[![Platform: Windows 11 / 10](https://img.shields.io/badge/Platform-Windows%2011%20%2F%2010-0078D4.svg)](#)
[![Built with Tauri v2](https://img.shields.io/badge/Built%20with-Tauri%20v2-24C8DB.svg)](#)
[![License: MIT](https://img.shields.io/badge/License-MIT-3370FF.svg)](./LICENSE)
[![lark-cli](https://img.shields.io/badge/lark--cli-1.0.100-646A73.svg)](#)

<p align="center">
  <a href="https://github.com/haruna-AIdev/lark-desk-calendar/releases/latest/download/lark-desk-calendar.exe">
    <img src="https://img.shields.io/badge/Download_Latest-Windows_.exe-3370FF?style=for-the-badge" alt="Download Latest Windows .exe" />
  </a>
  <br />
  <a href="https://github.com/haruna-AIdev/lark-desk-calendar/releases/latest/download/lark-desk-calendar.exe"><b>点击直接下载最新版 lark-desk-calendar.exe（Windows 单文件，约 3.70 MB）</b></a>
  <br />
  <sub>
    <a href="https://github.com/haruna-AIdev/lark-desk-calendar/releases/latest">查看最新版更新说明</a>
    &nbsp;·&nbsp;
    <a href="#install">2 分钟安装指引</a>
    &nbsp;·&nbsp;
    普通用户直接点上方下载 <code>.exe</code>，不用点页面上方绿色 <code>Code</code> 按钮
  </sub>
</p>

*Lightweight open-source Windows desktop calendar tool for Feishu / Lark. Pin your schedule right onto the Windows wallpaper (taskbar-free, Win+D persistent, 4x2 frosted cards, direct `feishu://` client launch), click/drag directly on the calendar grid to create or reschedule personal events with 8-second Undo, and optionally batch-add events with natural language.*

<p align="center">
  <img src="./docs/screenshots/hero-desk.jpg" alt="底层 Windows 桌面与上方悬浮毛玻璃周视图、4x2 紧凑卡片双层展示" width="100%" />
  <br />
  <sub><b>亮点一：解决「看到难」</b> — 直接贴在 Windows 桌面层之上，不占任务栏，支持完整周视图与 4×2 磨砂卡片一键切换</sub>
</p>

<p align="center">
  <img src="./docs/screenshots/hero-quickadd.jpg" alt="桌面层、悬浮日历层与悬浮快录输入框、8 秒撤回条三层展示" width="100%" />
  <br />
  <sub><b>亮点二：解决「创建难」</b> — 可选开启自然语言快录，配语音输入法说一句直接写入，8 秒内一键撤回</sub>
</p>

</div>

---

## 这是什么？解决什么麻烦？

很多人想在电脑上把日程管起来，最后却总是坚持不下来，其实就卡在两件事上：

1. **看到难**：日程藏在聊天软件里，工作一忙根本想不起来切过去看；换传统桌面日历，又像多开了一个厚重软件占满任务栏，按一下回到桌面就消失了。
2. **创建难**：临时想到一个安排，要切软件、点日历、选日期、挑时间、写标题，步骤一多就懒得记了。

**Lark Desk Calendar** 就是为了把这两件事顺手接起来而做的轻量桌面工具（目前支持飞书与 Lark，直接连你电脑上已登录的官方工具，数据只留自己电脑）：

| 你平时遇到的麻烦 | 用了它之后是什么体验 |
| --- | --- |
| 总是忘了今天还有什么会 | 打开后直接贴在 Windows 壁纸上，不占下面任务栏，按 `Win + D` 回桌面也稳稳留着；抬头就能看见，需要点它时单击右下角托盘图标就能呼出 |
| 怕整张日历占地方，又烦天天滚轮 | 周视图一屏看全早 8 点到半夜 12 点，不用反复滚轮找晚上的会；嫌占地方，点一下就能缩成桌面角落的毛玻璃小卡片，有视频会时到点直接点「入会」 |
| 窗口缩窄时文字挤成一团 | 四条边随便拉大小，拖住左上角或右下角蓝标还能像缩图片一样等比例高清缩小；哪怕缩到很窄，顶栏按钮和日期也会自动避让不重叠 |
| 临时加个日程或微调时间太麻烦 | **像原生飞书桌面端一样直接操作**：单击空白时间格原地弹出新建浮卡，**单击日期表头或全天栏直接添加全天日程**（支持主题、时间/全天、飞书视频会议开关、描述与日历切换），空白处按住拖选可直接画出自定义时长；**按住日程块拖动即可改期或跨天移动，拉动日程上下边缘可按 15 分钟调整时长**，写完或改完 8 秒内均可一键撤回 |
| 懒得填表单，想随口批量记日程 | 平时就是一个干净纯日历，界面没有任何多余 AI 按钮。如果你习惯说话记日程，在设置里填上自己常用的大模型（支持 DeepSeek、OpenAI 或电脑本地 Ollama），按 `Ctrl + K` 配语音输入法**一次连着说 1 条或多条安排**（单次最多 10 条，多行输入框自动增高），几秒钟就批量写进个人日历；写偏了底部支持「全部撤回」或「单条挑着撤回」，不会发通知打扰别人 |
| 要拉参会人、订会议室或改复杂会议 | 单击新建浮卡点「更多选项」（或右上角展开键）会带着已填标题和时间直达本机飞书；双击任意日程或空白时间格，也会直接拉起本机飞书客户端对应页面，不用绕浏览器重登 |

---

## 实机界面一览

![周视图与毛玻璃贴桌面效果](./docs/screenshots/demo-week.png)

| 月视图与多日历分组（支持 12 个月快选） | 毛玻璃 `4×2` 桌面卡片态（到点直接点入会） |
| :---: | :---: |
| ![月视图](./docs/screenshots/demo-month.png) | ![毛玻璃卡片态](./docs/screenshots/demo-card.png) |

**可选快录效果（默认关闭，开启后说一句写进日历，8 秒内可一键撤回）：**

![自然语言快录与一键撤回](./docs/screenshots/demo-quickadd.png)

---

<a id="install"></a>

## 怎么安装？（不会写代码也能 2 分钟用上）

### 方法一：最省事，直接丢给你的 AI 助手帮你装（推荐）

如果你电脑上装了 **Cursor、Claude Code、Antigravity、Windsurf、OpenClaw** 等任意 AI 助手，直接把本页面网址发给它，再复制下面这段话，它会自动帮你检查环境并跑起来：

```text
请帮我在 Windows 本地配置并运行 lark-desk-calendar：
1. 检查本机是否已安装 Node.js (20.19+ 的 20.x 或 22.12+)、@larksuite/cli (lark-cli)；如果我只想直接运行 Release 单文件，就不用装 Rust 和 VS C++；如果要从源码编译再检查 Rust 与 Visual Studio C++ 生成工具。
2. 如果还没装或没登录 lark-cli，引导我依次运行 `npm install -g @larksuite/cli`、`lark-cli config init` 和 `lark-cli auth login` 完成飞书授权。
3. 运行 `lark-cli calendar calendars list --as user --format json` 验证返回 ok: true。
4. 如需本地编译，在项目目录运行 `npm install` 和 `npx tauri build --no-bundle`，把生成的 exe 路径和 SHA-256 告诉我。
注意：不要私自添加 Windows 开机自启项或系统计划任务。
```

### 方法二：自己下载单文件直接运行（普通用户，无需装 Rust 或编程软件）

只需要本机装好飞书官方命令行工具 `lark-cli`（需要先有 Node.js，已实测 `@larksuite/cli 1.0.100`，系统环境：Windows 11）：

1. 打开终端依次执行三行命令，完成飞书官方工具登录（参考 [lark-cli 官方安装指南](https://github.com/larksuite/cli/blob/main/README.md)）：
   ```bash
   npm install -g @larksuite/cli
   lark-cli config init
   lark-cli auth login
   ```
2. **[点击直接下载最新版 `lark-desk-calendar.exe`](https://github.com/haruna-AIdev/lark-desk-calendar/releases/latest/download/lark-desk-calendar.exe)**（约 3.70 MB，链接永远自动指向当前最新版，下载后双击直接运行；想看更新内容可点 [最新版 Release 说明](https://github.com/haruna-AIdev/lark-desk-calendar/releases/latest)。注意不要点页面上方的绿色 `Code` 按钮下载源码包）。
3. **关于首次双击的系统提醒**：个人开源项目未购买商业代码签名证书（Windows 签名状态为 `NotSigned`），首次打开可能弹出“Windows 已保护你的电脑”，点「更多信息」→「仍要运行」即可。如果公司电脑限制运行未签名软件，请使用下方方法三自行本地编译。
4. 可选校验下载文件完整性（PowerShell）：
   ```powershell
   Get-FileHash .\lark-desk-calendar.exe -Algorithm SHA256
   ```
   `v1.1.1` 构建校验值：`312A1C7F3A052469705F8D08EB84104EEC776273C9149E3CD03B7DB58DBE4737`

### 方法三：开发者从源码本地编译

前置环境：**Node.js `20.19+`（20.x）或 `22.12+`**（受锁定的 Vite 8.4 要求）、Rust 工具链、Visual Studio C++ 生成工具（MSVC + Windows SDK）、已登录的 `lark-cli`。

```bash
git clone https://github.com/haruna-AIdev/lark-desk-calendar.git
cd lark-desk-calendar
npm install

# 开发模式启动
npm run tauri:dev

# 编译独立免安装单文件（产物在 src-tauri/target/release/lark-desk-calendar.exe）
npx tauri build --no-bundle
```

---

## 常用操作速查

| 操作 | 效果 |
| --- | --- |
| 默认启动 | 贴桌面置底，不进任务栏与 `Alt + Tab`；按 `Win + D` 稳稳留在壁纸上；单击右下角托盘图标随时呼出 |
| 拔副屏后找不到窗口 | 右键系统托盘图标 →「重置窗口位置到主屏居中」 |
| 年月快选 | 点击顶栏或左侧栏日期标题，展开 `1月~12月` 宫格与年份切换，选中月份立即跳转同步 |
| 原地新建、全天日程与拖选建日程 | 周/日/月视图**单击空白格**原地弹出飞书风格新建浮卡，**周/日视图单击当天表头（或全天栏）直接弹出全天日程新建浮卡并在全天栏显示蓝色预览条**（支持多天跨度、保存后 8 秒内可撤回）；周/日视图空白处**按住上下拖选**可按 15 分钟画出自定义时段松手新建；需加参会人或订会议室时点「更多选项」带内容直达本机飞书 |
| 拖拽改期与拉边缘调时长 | 周/日视图中，**按住个人日程块拖动**可改时间或跨天改期，**拖住卡片上下边缘**可按 15 分钟调整时长，松手立即同步飞书且 8 秒内可一键恢复原时间（拖拽中按 `Esc` 取消）；重复日程、跨天日程、他人组织的会议与只读日历自动保护防误改 |
| 单击 / 双击直达飞书 | 单击日程弹出详情浮卡（含视频会议时可直接点蓝色「加入视频会议」）；双击日程拉起本机飞书编辑页；**双击空白时间格**自动带入该半小时时段直达本机飞书完整「新建日程」页 |
| 卡片态切换 | 点击顶栏「卡片态」或右键托盘切换为 `4×2` 横条 / `4×4` 方块贴片（始终独立追踪今天与明天，不受完整日历翻月影响） |
| 自由拉伸与等比缩放 | 拖四边自由改宽高；拖左上角或右下角蓝标锁定宽高比并同步高清缩放内容（`60% ~ 115%`）；也支持 `Ctrl + 滚轮` / `Ctrl + +/-` |
| 快捷键 | `T` 回到今天 · `Ctrl + R` 立即同步 · `Ctrl + 0` 重置 80% 比例 · `Ctrl + K` 呼出快录（开启后） |

---

## 权限、隐私与技术透明说明（供开发者与安全审核核查）

### 1. 标准桌面模式（无 AI 外发）vs 可选自然语言快录

| 使用模式 | 需要的飞书权限 | 网络与数据去向 | 适用人群 |
| --- | --- | --- | --- |
| **标准桌面模式（默认，未开 AI 快录）** | 日常看日历仅需 `lark-cli` 读取权限；当你主动使用原地新建、拖拽改期或撤回时，会调用用户态日程创建/更新/删除权限（`calendar:calendar.event:create` / `update` / `delete`） | 仅由本机 `lark-cli` 直连飞书官方接口；离线缓存按主日历账号 ID 隔离存放在本机，**不连接任何第三方服务器或 AI 模型** | **所有用户（含公司禁止向外部 AI 模型发数据的用户）**，保持快录关闭即可零 AI 外发 |
| **可选自然语言快录（默认关闭）** | 同上（写入个人主日历及 8 秒内撤回） | 仅把你本次输入的一句话、当前时间、时区与一张**不含任何真实会议的空白 14 天日期星期对照表**，经由 HTTPS 发往你自己配置的 OpenAI 兼容接口，或直连本机 Ollama（`http://localhost:11434/v1`） | 习惯口述快速批量记日程，且符合个人或公司合规要求的用户 |

### 2. 安全护栏、数据清理与实测口径

- **API Key 加密隔离存储**：快录 API Key 按目标域名独立加密保存在 **Windows 凭据管理器**（`LarkDeskCalendar/ai_key/<host:port>`），不以明文存入 `localStorage`。切换模型厂商或修改网址时自动清空并隔离旧 Key，防止把 A 厂 Key 误发给 B 厂；远程接口强制 HTTPS，仅本机回环地址允许 HTTP。
- **防误改、防重复与撤回保护**：原地新建、拖拽改期与快录均固定 `need_notification: false`（不发通知打扰他人）；拖拽改期仅允许操作本人可写日历下的单日非重复个人日程，避免误改周期会或他人组织的会议，且修改后 8 秒内可一键恢复原时间；新建支持 `--idempotency-key` 防重，撤回删除接口仅允许删除本次运行由本工具刚新建的日程 ID；时间解析严格校验 ASCII ISO-8601 与合法公历日期，异常直接拒绝写入。
- **清除缓存与撤销授权**：
  - 换账号或用完公共电脑，可在右上角 `···` →「清除本机日程缓存」一键清空本地数据；检测到登录失效或切换飞书账号时也会自动清屏。
  - 若不再使用，可在快录设置中清空对应域名 Key，或在终端运行 `lark-cli auth logout` 撤销本机登录态。
- **不侵入系统**：默认不写开机自启注册表，不建系统计划任务，不采集遥测；找不到本地 CLI 时直接返回提示，不回退 `cmd /C`；WebView 已配置受限 CSP 策略。
- **体积与内存实测**：独立单文件 `.exe` 约 **3.70 MB**，Rust 宿主进程私有内存约 10~40 MB；界面复用 Windows 系统自带 WebView2 渲染，任务管理器算上关联的 WebView2 渲染与 GPU 子进程，总私有内存约 150~230 MB。
- **已验证范围**：当前 v1.1.1 已在 **Windows 11 + `@larksuite/cli 1.0.100`** 完成实机运行、Rust 14/14 单元测试与发布构建校验；Windows 10 及多企业租户环境尚未做真机全矩阵测试，遇到兼容问题欢迎提 Issue。

---

## 免责声明

本项目为独立开源工具，并非飞书（Feishu / Lark）或字节跳动官方产品，与官方无任何隶属或合作关系。

## License

[MIT](./LICENSE)
