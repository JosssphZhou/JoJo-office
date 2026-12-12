# herdr 接入约定

这份文件是 agent-office 的 herdr 旁观版里，服务端和前端之间的约定：服务端从 herdr 拿到什么、怎么换成办公室已有的协议消息、额外发哪一条消息、怎么启动。前端只依赖这里写的内容。

老板专用的汇报排序、待决策交回、经理照看事件和首屏楼层见 [老板汇报队列接口](老板汇报队列.md)。开关为 `AGENT_OFFICE_BOSS_MODE=1`，默认关闭。

## 服务端模块

基于 `feat/herdr-source` 的现有实现扩展，保留同一套员工和屏幕协议。

`src/server/herdr.ts` 管理每个服务实例的员工、楼层和屏幕。
`src/server/herdr/` 包含数据校验、启动模式、写入限制、派发记录和登记表读取（`dispatcher.ts`、`dispatches.ts`）、员工命名（`naming.ts`）、员工的 PR（`pr-desk.ts`）、员工卡片的读取与回话（`desk.ts`）、员工卡片上的模型和任务阶段（`session-meta.ts`、`deliverables.ts`）、审查桌上的审查（`meeting-room.ts`、`meeting-folders.ts`、`meeting-files.ts`、`meeting-links.ts`）、会议室里的追问窗格（`grill-room.ts`）和员工卡片发给 herdr 的写命令（`commands.ts`）。
实时终端在 `src/server/live-terminal/` 和 `src/client/features/live-terminal/` 中，通过消息注册表接入。模块通过服务启动、楼层视图和消息分发表接入。

## 员工

服务端每 2 秒运行一次 `herdr agent list`、`herdr workspace list` 和 `herdr tab list`（三条都只读，标签页名用来认出工程经理、主对话和命名无名窗格）。`agent list` 里的每个窗格是一个员工，用办公室原有的 `WorkerInfo` 表示：

| `WorkerInfo` 字段 | 取值 |
|---|---|
| `id` | `h-` 加上 herdr 的 `name`，没有 `name` 时用 `pane_id`。小写，非 `[a-z0-9-]` 的字符换成 `-`，名字部分最长 40 个字符。同名或规范化后重名时，追加由 `pane_id` 生成的摘要，避免覆盖。运行中改名保留原 id |
| `name` | herdr 的 `name`。无名窗格中，只有 `pickMainPane` 认出的那个显示成「主对话」；其他用标签页名，标签页名为空或只有数字时用工作区名 |
| `nameSource` | `name` 的来源：`pane` 为窗格名，`tab` 为标签页名，`workspace` 为工作区回退名，`main` 为识别出的主对话，`fallback` 为「未命名窗格」。名字字符串不变。英文头顶标签不采用工作区回退名，中文显示不变。名字相同但来源变化时也发送更新 |
| `mainPane` | 真实 herdr 员工明确给 `true` 或 `false`，页面据此识别和翻译主对话；访客演示数据沿用原有名字 |
| `topic` | 头顶名字：一行中文，说明他在干什么。见下面「头顶名字」。还没有时不给，前端显示 `name` |
| `kind` | `'agent'` |
| `provider` | herdr 的 `agent`：`claude`、`codex`、`pi`。其他值用 `'custom'` |
| `color` | Claude 用 `#e8875f`，Codex 用 `#3fc28f`，pi 用 `#9b7cff`，其他用 `#adb5bd` |
| `status` | 见下面的状态映射 |
| `acked` | 见下面的状态映射 |
| `title` | `terminal_title_stripped` |
| `task` | 只在 `working` 和 `needs_input` 时给：`{ name: terminal_title_stripped, summary: 工作区名 }`。其他状态不给，免得满屏卡片 |
| `deskId` | 项目楼层的座位在这层的长桌上：`table-1-s-3` 是第 1 张桌子南侧的第 4 格，`table-1-n-0` 是北侧第 1 格，`table-1-head` 是桌子西头的主位。谁坐哪里、什么时候换，见下面「楼层」一节。不使用长桌的建筑地图（城堡）里，员工沿用该地图的前几张桌子，不扩建后排 |
| `createdBy` | `'herdr'`。前端靠它判断「新窗格从电梯走进来」和「提醒条说中文」 |
| `cols` / `rows` | `240` / `48` |
| `viewers` / `viewerIds` | `[]` |

状态映射：

| herdr `agent_status` | `status` | `acked` |
|---|---|---|
| `working` | `working` | `true` |
| `blocked` | `needs_input` | `false`（举手、跳、红灯，顶部出提醒条） |
| `done` | `done` | 从 `working` 刚变成 `done` 时先发 `false`，4 秒后再发 `true`。`false` 时前端会转圈、撒彩带，之后安静下来 |
| `idle` 或其他 | `idle` | `true` |
| 窗格消失 | 发 `worker.remove` | 前端会播放收拾东西走出去的动画。不要发 `offline`，那会在笔记本上显示「按 R 恢复」的提示。楼里换成会留下员工的地图时（太空站、城堡），`worker.remove` 带上这层的 `jail`：太空站上保安把他押到气闸弹进太空，之后一直漂在观景窗外，城堡上关进地牢。规则在 `src/server/herdr/kept.ts`，由 `tests/herdr-airlock.test.ts` 守着 |

员工不放进楼层的 `WorkerManager`。`WorkerManager` 会给没有终端的员工启动终端（`wakeAll`），还会把员工存进 `workers.json`，下次启动时恢复。herdr 员工由 `herdr.ts` 自己维护名单，通过 `ctx.toFloor` 发办公室原有的三种消息：`worker.update`、`worker.remove`、`screen`。

## 楼层

- 一个项目一层楼。每 2 秒读取窗格目录，用 `git rev-parse --path-format=absolute --git-common-dir` 找共享 Git 目录，并解析符号链接。主仓、本机 worktree 和外置盘 worktree 因而归到一起。优先采用 `foreground_cwd`，没有时用 `cwd`。
- 项目中文名来自 `AGENT_OFFICE_PROJECTS_TOML` 指向的项目表，没有设置就不读。`repo` 和 `other_repos` 归为一个项目。不在项目表内时用主仓目录名。身份用共享 Git 目录的摘要，中文目录名、同名仓库均不会产生冲突。
- 第 1 层是「大厅」，沿用 `herdr-all` 地址，不坐员工，也不复制全体员工。没有 agent 名的窗格（主对话和临时聊天窗格）在「其他」（`herdr-other`），和工作目录不在任何仓库里的窗格一起，分楼层的规则在 `src/server/herdr/projects.ts`。主对话认定沿用 `src/server/owl/pick.ts`：唯一处在「主对话」标签页的无名窗格优先，再按派发登记的 `notify_target`，最后是唯一的无名窗格。无法认出时，没有窗格获得主对话身份。信鸮开关只决定它是否在「其他」入座，不改变命名规则；信鸮开着时，主对话不占座，也不会为它单独开出「其他」层。其他无名窗格的名牌仍最多约 6 个汉字，悬停显示全名；不称为「未命名的主对话」。默认进入大厅。
- 有 agent 名但不属于 Git 仓库的窗格也进「其他」。只有存在员工的项目才开楼层，空工作区不占楼层。项目最后一个窗格消失后关掉该层，正在该层的浏览器自动返回大厅。
- 大厅固定在最下方。其余楼层先按人数降序，再按最近观察到的状态、状态序号或终端标题变化时间降序。相同时间用稳定的项目 id 排序。服务首次启动时无历史活动时间，以稳定 id 决定人数相同项目的次序。
- 同一连接自动接收员工迁移和楼层列表变化。窗格换工作区但仍属于同一项目时不搬家。目录变到其他项目时在下次轮询换层。成功的 Git 目录解析缓存 10 秒，非仓库结果缓存 2 秒。新目录立即解析。
- 每个项目楼层只摆一张长桌（`src/shared/long-table.ts`）：员工面对面坐在两侧，每人面前一台电脑，一块地毯，桌上一排吊灯。「其他」层同样用一张长桌。大厅不坐员工，不摆长桌，也不留没人时的一截短桌；它的楼层形状是坐 0 人的长桌（`{ sides: 0, head: false }`），所以原来四组工位和工位下面的四块地毯也不出现。
- 桌子长度跟人数走：人多就加长，人少就缩短，不留空椅子。一张桌子每侧最多 10 个座位，两侧共 20 人，另有一个主位。超过后在旁边并排再放一张，两张之间只留走道，最多三张，共 61 个座位，再多的员工不画出来。楼层的桌子大小（两侧坐多少人，主位用不用）放在 `plan` 消息的 `table` 字段里（`{ sides, head }`），服务端按名单算出，不写入 `floorplan.json`。
- 座位按状态分三段，从桌子中间向两端排：正在干活的坐中间，等你回复的挨着他们，空闲、刚做完和睡着的坐两端。工程经理坐西头的主位：agent 名以 `mgr-` 开头，或 `display_agent`、标签页名里有「工程经理」。标签页名每次轮询用 `herdr tab list` 读一次。一层里有几位工程经理时，只有第一位坐主位，其他的按状态入座。
- 没有状态变化的员工不换座位。有人加入、离开或换了状态时，三段的边界各移动一格，只有走出自己那一段的人换座位，每人换到自己那段里离原座位最近的空位。前端让他们起身，沿桌边的走道走过去再坐下，不瞬移。规则在 `src/server/herdr/seating.ts`，由 `tests/long-desk.test.ts` 和 `tests/long-table.test.ts` 守着。
- 项目楼层里，房间原来的 16 张桌子、四块地毯和挡在桌边的盆栽都收起来（四盏吊灯留着：夜里的光晕在天空模块里只建一次，第一张桌子的中线就放在它们下面），也不出现为后排扩建和多出来的豆袋准备的座位。原生模式（`--source native`）的楼层不变，仍是 16 张桌子，手动扩建仍限制为两排。俯视镜头按已占座位取景。
- 每层楼用 `<数据目录>/herdr/<楼层 id>/` 的空目录，不写入 `floors.json`，不启动 PTY host，不恢复办公室原生员工。
- 读取失败时保留最后一次有效名单并提示失败，恢复后重新同步。没有数据的旧画面不代表仍在线。

## 实时终端与笔记本屏幕

走到员工电脑前按 E，或点击电脑，打开该员工的实时终端。员工卡片只有三样：木牌标题栏（员工名、状态、右上角 ✕），占满卡片的同一个实时终端（`src/client/features/live-terminal/view.ts`，卡片和全屏窗口共用），底部的「打开终端窗口」。卡片是浮在办公室右边的窗口：宽度正好放下窗格的全部列，至少 900 像素，最宽到整个页面；高度是页面的 70%，至少 560 像素；大屏上左边露出压暗的办公室和在你左后方飞的信鸮。窗口的四条边和四个角可以拖动改大小（光标在边框内外各 8 像素内变成调整形状，最小 600×400，最大到整个页面），按住标题栏可以拖动位置，双击标题栏空白处恢复默认大小和位置。调过的大小和位置记在这个浏览器的本地存储里（`agent-office.term-window`，`src/client/features/live-terminal/place.ts`），信鸮的卡片、员工卡片和员工电脑的终端共用这一份：关掉再开、刷新页面、重启桌面应用后都按上次的样子打开；页面变小时按比例缩进页面，页面变回来恢复原样；浏览器不让读写本地存储时按默认打开，不报错。员工电脑的终端窗口也是这个窗口（`src/client/features/live-terminal/frame.ts`），木牌标题栏、内边距和终端边框都一样，只是没有状态牌和「打开终端窗口」，打开就接收键盘。卡片不再显示工作区、标签页、在用模型、任务和最后几行输出，这些在终端里都看得到。终端默认只看，Esc 关卡片；点一下终端才开始接收键盘，终端边框变绿，这时 Esc 发给窗格，用 ⌘Esc 或 ✕ 关卡片。回话就是在终端里直接打字。终端按需加载 xterm.js。

终端的样子和按键照老板在 Ghostty 里看 herdr 的效果做（`~/.config/ghostty/config`）：

第一次实际拖动窗口就进入手动尺寸状态，先保持字号再绘制新尺寸。位置只在松手时保存。进入手动状态、松手和双击标题栏恢复默认时，窗口会主动通知终端重新计算显示，即使窗口尺寸没有变化，也不会留下之前缩小的字号。

- 外观：orca-tango-dark 配色（`theme.ts`），字体和 Ghostty 一样先用 SF Mono、中文用 Sarasa Term SC。格子按 Ghostty 的算法排（宽度取整到设备像素，高度加 10%，见 `fit.ts`），方块光标闪烁。中文按字体原本的大小画，不放大：Ghostty 把一个中文字从两格的左边开始画，第二格末尾留一点空，xterm 也是这样画，所以两边的中文一样大、字距一样（2026-10-04 对着 Ghostty 1.3 量过）。没装 SF Mono 的电脑拉丁字母也用 Sarasa，一个中文正好两格宽。Sarasa 本机装了就用本机的，没装用办公室带的子集（`src/client/public/fonts/`，拉丁、符号和 GB2312 一级汉字，SIL OFL 1.1），子集里没有的字落到苹方。用 xterm 的 WebGL 渲染器画，框线、方块和阴影字符由 xterm 自己画满格子，和 Ghostty 一样连成一片；WebGL 不可用时退回网页渲染器。
- 大小：终端按窗格真实的列数和行数排，办公室从不改 herdr 窗格的大小。信鸮的卡片、员工卡片和员工电脑的终端窗口用同一个字号 24（`src/client/features/live-terminal/theme.ts` 的 `FONT_SIZE`，就是老板在 Studio 上和 Ghostty 并排看过、认可的信鸮卡片字号），不随窗口放大。没调过大小时窗口按窗格的列数加宽，所以页面放得下时列不会被截断、字号也不缩小；页面比窗格还窄时才按宽度缩小（最小 12）。调过大小以后字号固定，窗口比窗格窄时，放不下的列在窗口里横向滚动（触控板左右滑），打开时停在每行开头。行放不下时停在窗格底部，往上滚先看完屏幕上方，再进入历史。⌘=、⌘- 从当前字号一格一格调，⌘0 回到 24，窗口大小不跟着变。老板电脑的 herdr 窗口另算：字号取整个 herdr 放得下的最大值，最大 32，最小 8（见 [老板电脑里的 herdr](老板电脑herdr.md)）。
- 画面：herdr 每个中间状态都发一帧，Claude Code 重画状态行时的过渡画面单独画出来会像整屏一跳，所以帧停下 34 毫秒再画，持续来帧时至少每 100 毫秒画一次（`view.ts`）。
- 按键：所有按键都发给窗格，包括 Esc、Tab、Shift+Tab、Ctrl 组合、Option 作为 Alt、方向键、功能键、Home、End、PageUp、PageDown（`keys.ts`）。还照 Ghostty 在 macOS 上的默认绑定：⌥←、⌥→ 按词移动，⌘←、⌘→、⌘⌫ 按行，⌘C 复制选中的文字，⌘V 粘贴，⌘A 全选，⌘=、⌘-、⌘0 调字号。herdr 自己的快捷键（切标签页、切工作区）只在 herdr 界面里有用，不在这里。
- 关闭：⌘Esc、右上角 ✕，或点窗口外面，保留打开前的视角并恢复办公室控制。员工终端窗口、员工卡片（信鸮打开的主对话卡片也是）和老板电脑的 herdr 窗口，标题栏 ✕ 左边都有一个写着「⌘ Esc 关闭」的标签（`src/client/features/live-terminal/hint.ts`），访客的演示窗口写「Esc 关闭」。Mac 在按住 ⌘ 时不发送 Esc 的松开事件，所以第一人称用 ⌘Esc 关窗后，松开 ⌘ 就重新抓住鼠标回到鼠标视角，不用再点一下（`src/client/player/pointer.ts`）。Mac 桌面应用的窗口收不到 ⌘Esc 的 Esc（系统只交出 ⌘ 的按下和松开），所以桌面应用在窗口获得焦点时把 ⌘Esc 注册为系统快捷键，按下时交给页面当作 ⌘Esc 处理，窗口失去焦点就注销（`desktop/cmd-escape.mjs`）。这是唯一一个 Esc 不关闭的窗口：正在打字的终端（带 `data-keeps-esc`）把 Esc 留给窗格（`ui/dom.ts`）。卡片里没点进终端时，Esc 仍关闭卡片。
- 鼠标：拖动选择文字、⌘C 复制，和 Ghostty 一样。滚轮交给 herdr（见下面的 `live.scroll`）。点击和拖动不转发给窗格里的程序：本机的 herdr 0.9.1 的控制流还不认 `terminal.mouse`（0.9.3 的文档里有）。

- `herdr terminal session observe <pane_id>` 返回逐行 JSON。`terminal.frame` 带 base64 编码的 ANSI、`width`、`height`、`full` 和 `seq`。初始帧恢复当前画面，后续帧更新颜色、光标和内容。`terminal.closed` 表示观察已结束。
- 观察流不申请 `--takeover`，不调整原窗格尺寸。服务端以窗格终端的真实尺寸观察（`--cols`、`--rows`）：不带尺寸时 herdr 只给左上角 120×40 的裁剪，高窗格底部的输入框会被裁掉。真实尺寸从窗格的终端设备上读（`herdr pane process-info` 拿到 shell 的进程号，`ps` 拿到它的 tty，`stty size` 只读不改，见 `size.ts`），因为 `pane layout` 的矩形里含 herdr 的滚动条那一列（分屏时还有边框）。读不到时退回布局矩形。打开着的终端每 2 秒复查一次尺寸，窗格在 Ghostty 里被拉大或分屏后重新按新尺寸观察。
- 滚轮：网页不自己留滚动历史，滚轮按行发 `live.scroll {workerId, lines}`（向上为负）。服务端用 `herdr terminal session control <pane_id> --cols --rows` 开一个控制流，发 `{"type":"terminal.scroll","direction":"up","lines":n}`。herdr 像处理 Ghostty 的滚轮一样分派：程序开了鼠标上报（Claude Code）就发滚轮事件给程序，在 shell 里就滚动 herdr 自己的历史。控制流在用着时会把窗格的终端固定在它的尺寸上，所以只按真实尺寸开，读不到真实尺寸就不开；最后一次滚动 4 秒后释放。
- 滚动位置是 herdr 窗格的，和 Ghostty 里看到的同一个：在办公室往上滚，Ghostty 里也往上滚，和两个 herdr 客户端看同一个窗格一样。服务端每次滚动后用 `herdr pane get` 读 `scroll.offset_from_bottom`，用 `live.scrolled {workerId, away}` 告诉网页；不在底部时右下角出现「回到最新」（`live.scroll {workerId, bottom: true}`，正好往下滚 `away` 行）。在底部时跟随新输出，往上翻着时新输出不拉回。打字前先回到底部，和在 herdr 里打字一样。关闭终端时，如果办公室把窗格滚上去了，滚回打开前的位置，Ghostty 不会停在上面。
- 写入 xterm 的数据里去掉鼠标上报的开启序列（DECSET 9、1000 到 1006、1015、1016），xterm 不会自己回鼠标上报。
- 图片：在终端窗口里粘贴截图（Cmd+V）或拖入图片文件，网页把图片按 512 KB 一段用 `live.image {workerId, seq, last, mime, data}` 发给服务端（最大 8 MB，PNG、JPEG、GIF、WebP）。服务端检查文件头，存成 `<数据目录>/herdr/pasted-images/` 下的临时文件（目录 0700，文件 0600，超过 24 小时或超过 100 个就删），再用 `pane send-text` 把转义后的路径夹在括号粘贴标记 `ESC[200~` 和 `ESC[201~` 之间发给窗格。Claude Code 和 Codex 收到后变成 `[Image #n]` 附件，效果和在 herdr 里直接粘贴相同；不加粘贴标记，路径只是普通文字。权限同 `live.input`：只给当前打开终端的那位员工。结果用 `live.imaged {workerId, ok, reason}` 回复。
- `live.open {workerId}` 打开终端。`live.frame` 回传 `{workerId, data, cols, rows, full}`。`live.input {workerId, data}` 发送文字（xterm 打出的字和中文输入），`live.input {workerId, keys}` 按 herdr 的键名发送按键（`shift+enter`、`alt+b`、`ctrl+c`、`f5`、`pageup`），`live.close` 撤销输入权限。
- 文字用 `pane send-text <pane_id> <文字>` 发送；按键用 `pane send-keys <pane_id> <键名...>`，由 herdr 按窗格程序要求的键盘模式编码（Claude Code 和 Codex 开了 kitty 键盘协议，Shift+Enter 变成 `CSI 13;2u`），和 Ghostty 经过 herdr 的效果一样。herdr 0.9 的 `send-keys` 不认 Home、End、PageUp、PageDown、Insert、Delete，这几个键按 xterm 序列用 `send-text` 发送（`ESC[H`、`ESC[5~`，带修饰键时 `ESC[1;2F` 这种写法）。粘贴的文字夹在括号粘贴标记 `ESC[200~` 和 `ESC[201~` 之间发送，和 Ghostty 粘贴进 herdr 一样。键名逐个检查，不认识的整条拒绝，不发送前半段。输入失败或断开后停用键盘，关闭窗口后重新打开可重连。
- `live.watch {workerIds}` 只订阅缩略屏，不授予输入权限。网页每 500 毫秒选择视野内、距镜头 24 米以内最近的 8 台电脑。隐藏网页暂停缩略屏订阅。
- 服务端为每个被订阅窗格共享一个观察进程，每个实例最多同时观察 32 个窗格。画面写入 headless xterm，变化时每 200 毫秒通过现有 `screen` 消息更新缩略屏。笔记本沿用按距离降低纹理刷新频率的绘制器。
- 无实时订阅的电脑保留旧的低频快照：忙碌时每 2 秒、空闲时每 12 秒通过 `pane read` 获取。实时订阅存在时不再用旧快照覆盖它。
- 关窗、切楼层、断开网页或停止办公室会释放相应订阅。没有订阅者时关闭观察进程，原 Herdr 窗格继续运行。流失败后最多每 5 秒重试缩略屏，终端输入需要重新打开窗口。

## 派活判断

派活机保持关闭。员工卡片在终端上方补回「派发时指定」行：有判断时显示选择、把握、第二选择；实际派发组合与建议不同时显示「建议 X，经理改为 Y」；判断交回经理或把握低于记录的线时显示「拿不准 0.57，经理定了 Y」。本次实际派发来自日志，不能据此推断当前会话的型号。

点「派活判断」打开这次判断的选项说明、概率和把握，下面是全楼最近 10 条派活判断摘要。窗口右上角 ✕ 和 Esc 都只关闭判断窗口，原卡片和实时终端保留。没有关联的有效判断时只显示原来的派发型号与推理强度，不出现把握或判断按钮。

沿用 `AGENT_OFFICE_DISPATCH_EVENTS`（兼容旧名 `AGENT_OFFICE_JEV_EVENTS`）、`AGENT_OFFICE_DISPATCH_BOOK` 和 `AGENT_OFFICE_TASK_ROOTS`。只读本机记录，不发模型请求，不需要密钥。只接 `type=decision` 且 `point=dispatch` 的判断；普通判断先按派发行的 `caused_by` 对判断 `id`，没有这种对应时按同一 `run_id`。拿不准且有 `task_id` 的判断，关联其后 10 分钟内同一 `task_id` 的第一条派发（按时间戳，包含第 10 分钟）；不要求 `run_id` 或 `caused_by` 相同。多条拿不准判断对应同一次派发时，各自摘要都补实际结果，员工卡片显示最近那条。没有后续派发、超过 10 分钟、不同任务或无有效时间戳时，不填写经理结果；不按员工名或任务标题关联。其他判断用途和无效概率不显示。

卡片按登记的当前窗格与会话取派发记录；每次轮询发现记录变化就更新。最多读取日志末尾 4 MiB，截断、缺失或损坏的判断回退为型号。摘要取可读取范围内最新 10 条判断，包含尚未派发的拿不准判断；不会把技能或收尾判断混进来。传给页面的字段只包含题目、选项说明、概率、把握与实际组合，不带状态预览、错误、费用或凭据。

代码在 `src/server/dispatch-judgement/`、`src/shared/dispatch-judgement.ts` 和 `src/client/features/dispatch-judgement/`。客户端通过员工卡片扩展注册表安装，不改派活机或终端输入规则。验证可用 `npm run verify -- --dispatch-events <样本副本.jsonl> --at 长桌 --card a01`；可用 `--dispatch-targets 原目标1,原目标2,...` 将原记录目标依次映射到模拟员工 a01 等，日志行保持原样；不提供时，派发行需以模拟员工 a01 等为目标，实例只在自己的临时目录生成登记表和任务文件，不改提供的记录。构造行应逐条说明，不应当作线上判断证据。

## 派活机：`task.dispatch`、`task.stage`、`dispatcher.state`

派活机由 `src/shared/dispatcher-machine.ts` 的 `DISPATCHER_MACHINE` 关闭：长桌北边它的位置 `(-3.9, -9.3)` 每层都是空地，没有转轮、最近任务、小票、金币、大奖或投信口。下面记录的是派活机打开时的旧功能。

派活机是一台立式机柜改成的老虎机，代码在 `src/client/features/slot/`，机柜的模型在其中的 `world.ts`。每次有任务派给执行者，它转一轮，三个转轮依次停在模型、项目和任务的中文名上。最后一个转轮停下时，出币口吐出一张小票，飞到接活员工的桌上，在笔记本右边放 30 秒；员工不在你所在的楼层时，小票飞走淡出。任务交回时它吐一小堆金币，合并时中大奖。金币和小票只在办公室地图出现。

屏幕的样子：

- 画面只画在机器自己的屏幕上，机器上方不悬挂别的屏幕或标签，名字只写在机器顶上的「派活机」招牌上。
- 配色是游戏界面的奶油底和深可可描边（`--game-cream`、`--game-paper`、`--game-cocoa`），颜色在 `slot/look.ts`。
- 一次派活只写一遍：转动和停下时写在转轮上，转完后进入下方「最近三次派活」的列表。列表每行左边是任务名，右边是员工名。
- 转轮上的项目名和任务名按词换行，最多两行，放不下用省略号，「积压」这类词和「#158」这类编号不拆开。
- 模型转轮写短模型名（「GPT-6 Astra」「Opus 5.5」）。消息里的 `model` 只是工具名（`codex`、`claude`）时，页面改用接活员工卡片上的在用模型；也没有就写「未上报」。
- 空闲时三个转轮显示信、信鸮、小票三张图。开着投信口时，提示写「投一封信，交给信鸮」；没开时写「等待派发」，没有数据来源时写「未连接」。
- 任务交回时，转轮下方出现「已交回：任务名」，几秒后消失。合并时整块屏幕闪金色，写「大奖」。

机器左侧装着投信口的信箱，见本文最后的「投信口」一节。对着信箱按 E 是写信，机器本身没有按 E 的用处。

数据来自两个来源，都由环境变量打开，没设置就不读：

| 来源 | 环境变量 | 什么时候转 |
|---|---|---|
| 派发记录（azir 派发流水线的事件文件） | `AGENT_OFFICE_DISPATCH_EVENTS`（旧名 `AGENT_OFFICE_JEV_EVENTS` 仍可用） | 文件末尾每新增一行 `type == "dispatch"` |
| 登记表（herdr-dispatch-watch 写的 JSON，员工卡片读的是同一份） | `AGENT_OFFICE_DISPATCH_BOOK` | 办公室启动之后，表里每出现一个新任务 |

办公室启动时两个来源里已有的内容是历史，不转。同一个任务两个来源都有时只转一次：有 `run_id` 的按 `run_id` 对，没有的按 `target`（登记表里是 `name`）对，10 分钟内算同一个。两个来源都没设置，或设置了文件不存在，派活机显示「未连接」，不转。

### 派发记录

服务端每 2 秒按字节偏移读取日志文件的新增内容。每轮最多读 64 KB，后续继续读取。仅处理以换行结束的 `type == "dispatch"` 记录。第一次跳过已有内容，不回放旧派发。支持半行、中文字符分段、文件替换和截短。每轮最多发 3 条，其余记录留到后续轮询发送。

| 字段 | 来源 |
|---|---|
| `target` | 那一行的 `target`，执行者在 herdr 里的名字 |
| `model` | `actual.model`，没有时用 `model` |
| `task` | `task` |
| `ts` | `ts`（数字直接用，字符串用 `Date.parse` 解析），都没有时用当前时间 |
| `executor` | `actual.executor`，没有时用 `executor` |
| `runId` | `run_id` |
| `project` | `target` 对得上某个员工的名字时，用那个员工所在楼层的项目名 |

### 登记表

登记表里每一项是一次登记，用 `name` 加 `registered_at` 认同一次登记。新登记出现后，服务端等那个窗格报出在用模型（读会话日志，和员工卡片的「在用模型」同一个来源）再转，最多等 20 秒，等不到就用 `agent`（`claude`、`codex-cli`）当模型名转。

| 字段 | 来源 |
|---|---|
| `target` | 登记的 `name` |
| `model` | 窗格的在用模型，没有时用 `agent` |
| `task` | 任务书所在的文件夹名（要在 `AGENT_OFFICE_TASK_ROOTS` 里），不在时用登记的 `label`，再没有用 `name` |
| `project` | 窗格所在楼层的项目名；窗格在大厅或「其他」楼层，或已经关了，用 `cwd` 的文件夹名 |
| `executor`、`runId` | 登记的 `agent`、`run_id` |

阶段和员工卡片的定义相同：任务文件夹里 `交回.md` 的第一行是 `状态：已交回`，阶段是 `returned`；是 `状态：已合并`，阶段是 `merged`。任务阶段每轮重读，登记对应的窗格关了也读。

### 消息

```ts
{ t: 'task.dispatch', target: string, model: string, task: string, ts: number, executor?: string, project?: string, runId?: string, key?: string }
{ t: 'task.stage', key: string, target: string, task: string, stage: 'returned' | 'merged' }
{ t: 'dispatcher.state', connected: boolean }
```

- `task.dispatch`：转一轮。三个转轮停在 `model`、`project`、`task` 上，停下时吐小票，小票飞到 `target` 这位员工的桌上。
- `task.stage`：登记的任务从别的阶段变成 `returned`，吐金币；变成 `merged`，中大奖。办公室启动时已经是这两个阶段的任务不发。
- `dispatcher.state`：每轮轮询广播一次，页面晚开也能收到。收到之前、或者 `connected` 是 `false`，派活机显示「未连接」。
- 合并烟花（`merge.celebrate`，GitHub 上合并了拉取请求）也让派活机中大奖。8 秒内已经中过一次就不再重复，所以登记任务和 GitHub 同时报合并只响一次。

新员工走进来靠 herdr 里出现新窗格触发，不靠这些消息，所以两件事不需要对齐时间。

## 白板：Linear 看板

herdr 楼层上的白板（`features/whiteboard` 里挂在北墙最西边的那块白板）板面画成 Linear 看板，按 E 或点击在新标签打开 Linear 网页。大厅北墙挂产品展示墙，没有这块白板；大厅的那块看板（老板今天的三件事）挂在阁楼老板办公室东墙、访客椅上方的白板上，每一层的阁楼都是同一块（`features/linear/today.ts`）。这块白板只在读得到 Linear、而且有条目时挂出来，没有 Linear 密钥时不挂示例卡片。Linear 网页禁止被嵌入，所以不用 iframe。非 herdr 楼层的白板仍是手绘白板。herdr 楼层上要手绘，用顶部菜单或命令面板里的「Whiteboard」。

数据流：服务端 `src/server/linear/` 每 90 秒用 Linear GraphQL API 只读一遍（不创建、不修改任何条目），页面每 30 秒向 `GET /linear/board?floor=<楼层 id>` 取一次。路径不放在 `/api/` 下，因为旁观模式拒绝 `/api/` 下除 `whoami`、`health` 之外的请求。

| 楼层 | 白板内容 | 点击打开 |
|---|---|---|
| 大厅 `herdr-all`（画在阁楼的白板上） | 带「今天」标签的条目（待办和进行中全部显示，完成列只显示当天关掉的） | 名为「今天」的 Linear 自定义视图，没有时打开团队的进行中页面 |
| 有对应项目的楼层 | 该项目的条目，完成列显示最近 7 天关掉的 | 项目页面 |
| 其他楼层 | 三列为空，板头写「这一层还没有对应的 Linear 项目」 | Linear 首页 |

列的规则：待办含 triage、backlog、unstarted，按优先级再按创建时间；进行中是 started，最近改动的在前；完成是 completed，最近关掉的在前；canceled 不显示。每列最多 5 张，多出的写「还有 N 张」。

楼层和项目的对应写在 `config/linear-boards.json`：每条规则给 Linear 项目名，以及 herdr 工作区的仓库名（`repos`）和工作区名里的字（`labels`），从上往下第一条命中的生效。数据目录（`<AGENT_OFFICE_HOME>/.agent-office/`）里放同名文件会整份替换它。旧工作区地址仍可按工作区仓库名匹配。项目楼层优先按楼层显示名匹配配置里的 `labels`。

只有设了 `AGENT_OFFICE_LINEAR=1` 后才读取 Linear 凭据。API 密钥按顺序找：环境变量 `LINEAR_API_KEY`，文件 `~/.config/agent-office/linear-api-key`（权限必须是 600），macOS 钥匙串里的 `linear-api-key`（环境变量 `AGENT_OFFICE_LINEAR_KEYCHAIN` 可改名字）。日志里只显示末 4 位。找不到密钥时白板显示示例卡片，板头写「示例数据」。读取失败时保留上一次的内容，板头写「显示 N 分钟前的内容」。

## 看板机器人

设了 `AGENT_OFFICE_TASK_ROOTS` 时，这三块看板改为待决策、进行中、已上线，按 E 不再打开清单，见 [三块看板](三块看板.md)；下面说的是没设时的样子。

北墙的 PR 看板、议题看板和任务队列看板，在旁观模式和访客模式下只读展示这一层项目的真实工作。走到看板前按 E 或点击，打开一个列表窗口，右上角 ✕ 或 Esc 关闭。原生办公室里按 E 照旧打开办公室自己的看板窗口。

上游在每块看板旁摆一个「问我」台子（`station-issues`、`station-pulls`、`station-queue`），由一个员工接收请求。本办公室默认不摆：开关是 `src/shared/board-kiosks.ts` 的 `BOARD_KIOSKS`，默认 `false`，办公室、城堡和太空站三种地图都不摆，空出的位置是通道。改成 `true` 后台子、头顶气泡和提示回到上游的样子，清单又从台子打开，看板在旁观模式下不再接 E。

数据从 `GET /boardbots?floor=<楼层 id>&kind=pulls|issues|queue` 取。路径不放在 `/api/` 下，原因同白板。窗口打开后每 15 秒问一次，服务端对每个数据源缓存 5 分钟，所以多开几个窗口不多读一次。

| 看板 | 显示什么 | 数据来源 | 点一条 |
|---|---|---|---|
| PR | 项目仓库里开着的 PR：标题、作者、分支、更新时间、检查是否通过、是否草稿 | `gh api repos/<仓库>/pulls`，每个 PR 再读最后一次提交的 `check-runs` 和 `status`。最多 30 条 | 在系统浏览器里打开 GitHub 页面 |
| 议题 | 有 Linear 密钥，并且这层楼有 Linear 项目（先看白板规则 `config/linear-boards.json`，没有配就读项目表 `AGENT_OFFICE_PROJECTS_TOML` 里这个项目的 `linear_project` 行）：该项目进行中的条目，和带「今天」标签的待办条目，带「今天」的排前面。其他情况：仓库里开着的 GitHub issue，不含 PR，最多 50 条 | Linear GraphQL（只用 query），或 `gh api repos/<仓库>/issues` | 打开 Linear 或 GitHub 页面 |
| 任务队列 | 这一层员工登记过的任务：任务名、执行员工、阶段（进行中、阻塞、已交回、已合并）、开始时间。进行中的排前面 | 和员工卡片的任务阶段同源（`AGENT_OFFICE_DISPATCH_BOOK`、`AGENT_OFFICE_TASK_ROOTS`，开始时间是登记表里的 `registered_at`） | 打开那位员工的员工卡片 |

仓库按顺序找：项目表（`AGENT_OFFICE_PROJECTS_TOML`）里这个项目的 `github` 行，其次是项目共享 Git 目录里 `origin` 的地址（只认 github.com）。大厅和「其他」没有项目，PR 和议题清单显示「未连接」。

没有配置的数据源显示「未连接」并写明原因，不当作错误：没有仓库、`gh` 没装、`gh` 没登录、没设置登记表和任务根目录。`gh` 或 Linear 暂时读不到时，窗口保留上一次的列表，并写「下面是 N 分钟前的列表」。被限流后 5 分钟内不再问，其他失败 1 分钟内不再问，所以限流时不会刷屏。读不到又没有旧列表时写「暂时读不到列表」。

墙上的 PR 看板和议题看板在 herdr 楼层读同一个接口（`src/client/features/boards/herdr-feed.ts`，每 60 秒问一次），显示本层项目的真实 PR 和议题。读不到时看板上写一句跟随界面语言的短提示（未连接的原因，或「暂时读不到列表」），不显示服务端的英文报错。

实现在 `src/server/boardbots/`（缓存、GitHub、Linear）和 `src/client/features/boardbots/`（窗口、气泡、提示）；看板按 E 打开清单在 `src/client/features/boards/index.ts`。清单只发 GET 请求：`gh api` 不带 `--method`，Linear 只发 query。

## 书架：`/api/docs`

每层楼南墙的书架在旁观模式下也能用。按 E 打开，列出这一层项目主仓库里的 Markdown 文件，打开一篇按 GitHub 的样式显示。

楼层自己的目录是空的占位目录，所以书架读的是项目的主仓库：项目共享 Git 目录（`git rev-parse --git-common-dir`）所在的目录。窗格在 worktree 里工作时，书架读的仍是主仓库。大厅和「其他」楼层没有项目目录，窗口写「这层楼没有项目目录，没有文档可读」。共享 Git 目录不叫 `.git`（裸仓库、子模块）的项目同样没有书架。

旁观模式只放行三条 GET：`/api/docs`（文件列表）、`/api/docs/file?path=`（一篇文档）、`/api/docs/picture?path=`（文档里引用的图片）。`/api/` 下其他请求照旧拒绝。三条请求只能读到主仓库目录里的文件：

- 文档只认 `.md` 和 `.markdown`，图片只认常见图片扩展名，`.env`、密钥和源码都读不到。
- `..`、绝对路径和指向目录外的符号链接一律拒绝。符号链接指向目录内的非文档文件（例如 `notes.md` 指向 `.env`）也拒绝，因为实际读到的文件也必须是 `.md` 或图片。
- 书架读文件时不对照文件列表，所以被 `.gitignore` 忽略的 `.md` 文件，只要在主仓库目录里就读得到。

实现在 `src/server/herdr/bookshelf.ts`（楼层对应的目录）、`src/server/herdr/policy.ts`（放行的三条路径）和 `src/server/docs.ts`（列表和读取）。

## 服务看板：`/api/services`

东墙的服务看板和 ☰ 菜单的「服务」窗口在旁观模式下列出这一层楼的项目目录里正在运行的网页服务（`npm run dev`、`python -m http.server` 这类）。每行写页面标题（取得到才写）、程序名、所在的 worktree 目录名和端口，点一行在新标签页打开 `http://<监听地址>:<端口>`，监听 `::1` 的服务（Vite 默认这样）打开 `http://[::1]:<端口>`。大厅不摆服务看板（见 [大厅不摆的三样](office-flow.md#大厅不摆的三样)），「服务」窗口照旧能开。

herdr 窗格不是办公室启动的进程，`herdr agent list` 和 `herdr pane get` 也不给进程号，所以服务按目录归到楼层：

1. 服务端每 5 秒（有浏览器连着时）用 `lsof` 列出本机当前用户在监听 TCP 端口的进程和它们的工作目录。`GET /api/services` 在上次扫描超过 3 秒时才重扫一次。
2. 每个工作目录用 `git rev-parse --git-common-dir` 取共享 Git 目录，再按项目表（`other_repos`）折成楼层。主仓库和任何位置的 worktree 共享同一个 Git 目录，所以都归到同一层。结果按目录缓存 30 秒。
3. 不在任何楼层项目目录里的进程、办公室自己的端口、`claude`、`codex`、`pi`、`agent-browser`、`ssh` 的端口和测试浏览器都不列。一个进程在 49152 以上还有别的端口时，只列常规端口，因为那是它的内部端口。
4. 端口要回应 HTTP 才列出（探测请求只发 `GET /`）。大厅和「其他」楼层没有项目目录，永远是空的。

命令只取程序名，解释器（`node`、`bun`、`python` 等）取它运行的脚本名，`python -m` 取模块名，其余参数一律不要，因为参数里常带密钥：`node vite.js --token=abc` 显示 `vite.js`。实现在 `commandName()`，WebSocket 推送、楼层首屏和 `/api/services` 的回答都用它。

旁观模式新放行一条 GET：`/api/services`。`/api/` 下其他请求、POST、带外站 `Origin` 或别的 `Host` 的请求照旧拒绝。办公室不转发、不终止、不启动任何服务：`lookup()` 永远为空，所以服务隧道（`x-agent-office-service` 头、按端口命名的 Host）在旁观模式下什么也转发不出去。页面用的是服务端推送的 `services` 消息，不轮询这条 GET；它给 `agent-office tunnel` 和自动化检查用。

已知限制：

- 只列回应 HTTP 的端口。启动不到 3 秒的服务要等下一次探测才出现。
- 归属只看进程的工作目录。在项目外的目录里用绝对路径启动项目的服务，会列不出来。
- 同一台机器上别人的员工起的服务，只要工作目录在这个项目里，就会列在这一层。

实现在 `src/server/herdr/services.ts`、`src/server/herdr/policy.ts`（放行）、`src/client/ui/services-local.ts`（窗口）。

## 合并与测试：`merge.celebrate`、`tests.state`

服务端 `src/server/herdr/ceremony.ts` 发两条消息，前端 `features/fireworks/` 接收。

```ts
{ t: 'merge.celebrate', repo: string, number: number, title: string, branch: string, url: string, workerId?: string, mergedAt: number }
{ t: 'tests.state', workerId: string, state: 'failed' | 'passed', summary: string }
```

合并来自 `gh pr list -R <仓库> --state merged --limit 10`，每 60 秒问一次。要查的仓库是 `AGENT_OFFICE_MERGE_REPOS`（逗号分隔的 `owner/name`）加上 `AGENT_OFFICE_PROJECTS_TOML` 指向的项目表里每个 `github = "…"`。两个都没设置就不查，也不播放合并庆祝。启动后每个仓库第一次的结果只记下来，不回放；之后出现的新合并才广播给所有浏览器。`gh` 失败时什么也不发，也不当成「没有合并」。

`workerId` 是分支对应的员工，找不到或有两个同样合适的就不给，这时只飘横幅。匹配看三样东西：分支名写全了出现在员工窗格的目录里或员工名里（`feat/herdr-server` 对应目录 `…/feat-herdr-server`），分支里的三位以上数字和员工名里的数字相同（`fix/1249-…` 对应 `s1249-dev-codex`），或者分支里至少两个词和员工名、目录里的词相同。规则在 `src/server/herdr/mergematch.ts`。

测试结果从员工窗格最近的输出里认：每次读完窗格，找最后一行测试汇总（node:test、vitest、jest、cargo test、pytest、go test 的汇总格式，只认行首）。变化时马上发；红的状态每 10 秒再发一次，让之后才打开的页面也能看到。出现下一次通过的汇总，发 `passed`。没有汇总的输出不改变状态。规则在 `src/server/herdr/testresult.ts`。

| 环境变量 | 作用 | 默认值 |
|---|---|---|
| `AGENT_OFFICE_MERGE_REPOS` | 逗号分隔的仓库，和项目表里的合起来查 | 空，不查 |
| `AGENT_OFFICE_PROJECTS_TOML` | 项目表路径 | 空，不读 |
| `AGENT_OFFICE_GH` | `gh` 命令的路径 | `gh` |
| `AGENT_OFFICE_MERGE_POLL_MS` | 问 GitHub 的间隔（毫秒） | `60000` |

服务从 launchd 启动时，PATH 里要有 `gh` 所在的目录。`gh` 要用已登录的账号，能读上面这些仓库。

## 作为 herdr 插件运行

仓库根目录的 `herdr-plugin.toml` 让它能用 `herdr plugin install` 安装。给 agent 看的安装步骤在 [install-for-agents.md](install-for-agents.md)。

- 插件窗格 `office` 在 herdr 的一个新标签页里前台运行服务，关掉窗格就关掉办公室。启动脚本是 `scripts/herdr-plugin.mjs`，它读 `herdr plugin config-dir JoJo-office` 目录下的 `env` 文件（`KEY=VALUE` 每行一条），默认端口 4650，数据放在插件的状态目录。
- 服务用 herdr 注入的 `HERDR_BIN_PATH` 运行 herdr 命令（`src/server/herdr/bin.ts`），不要求 `herdr` 在 PATH 里。herdr 注入的 `HERDR_SOCKET_PATH` 由子进程继承，不用另外设置。
- 插件模式下起名默认关闭（`AGENT_OFFICE_NAMER=off`），因为起名会把窗格标题和最后 40 行输出发给 Anthropic 的 API。要开，在 `env` 文件里写 `AGENT_OFFICE_NAMER=on`。打开后模型起中文名，英文页面也会显示这些中文名字。
- 个人化的功能默认关闭，要用就设环境变量：`AGENT_OFFICE_PROJECTS_TOML`（楼层的项目中文名）、`AGENT_OFFICE_DISPATCH_EVENTS`（派活机的派发记录，旧名 `AGENT_OFFICE_JEV_EVENTS` 仍可用）、`AGENT_OFFICE_MERGE_REPOS` 或 `AGENT_OFFICE_PROJECTS_TOML`（合并庆祝）、`AGENT_OFFICE_PET_JEV`（宠物情绪，见 [Pet moods](pet-moods.md)）、`AGENT_OFFICE_WAITING_FIRST=1`（几位员工同时举手时问模型先回谁，见 [先回谁](先回谁.md)）、`AGENT_OFFICE_ROOM_HOST`（机房）、`AGENT_OFFICE_BRIEFING_DIR`（投影仪视频目录）、`AGENT_OFFICE_BOSS_OFFICE=1`（小丑牌房间）、`AGENT_OFFICE_OWL=1`（主对话画成阁楼里的信鸮，见 [信鸮.md](信鸮.md)）、`AGENT_OFFICE_KING=<资料名>`（这个人穿国王装扮，见 [国王装扮.md](国王装扮.md)）、`AGENT_OFFICE_DORAEMON=1`（快递员和他的工具包，今日回放的视频目录用 `AGENT_OFFICE_TIMELAPSE_DIR` 换）、`AGENT_OFFICE_DISPATCH_BOOK`（派活机的登记表，也是员工卡片的任务阶段来源）和 `AGENT_OFFICE_TASK_ROOTS`（员工卡片的任务阶段和任务文件，见「员工卡片上的模型和任务阶段」，任务队列机器人也读它们；加上 `AGENT_OFFICE_DISPATCH_INBOX`，审查桌显示审查，见「审查桌」；追问窗格的「已定稿」也读它，见「会议室」）。PR 和议题机器人不需要设置：仓库从项目的 `origin` 地址读，要显式指定就在项目表里写 `github` 行；议题机器人的 Linear 项目要在白板规则里配，或在项目表里写 `linear_project` 行。机房、投影仪、小丑牌房间和快递员没有设置时，办公室里没有它们的模型，对应的接口也不注册。审查桌没有设置时，屏幕写「未连接任务目录」，两个审查接口不注册。服务把开关写进它发出的页面，页面据此搭建办公室（`src/shared/features.ts`）。没有 Linear 密钥时，白板不显示示例卡片。界面语言没有存档时跟随浏览器：语言以 `zh` 开头用中文，其他用英文。

## 启动

安装依赖并构建后，在仓库目录执行：

```sh
npm start -- --port 4650
```

访问 `http://127.0.0.1:4650/`。首次选择角色后进入办公室，无需密码。
俯视模式访问 `http://127.0.0.1:4650/?overview`。

- 用环境变量 `AGENT_OFFICE_HERDR=1` 启动也有效。本机旁观模式跳过密码登录；回环连接、准确 Host、同源且不带转发请求头的主监听请求按老板身份处理，能进阁楼、看终端和授权局域网访客。`GET /api/term/*` 交给路由判断，HTTP 上传仍拒绝。局域网专用监听和演示实例始终算访客；模组应直接打开 `/?overview`，无需再填密码表单。原生模式保留登录后回到原地址的逻辑。
- CLI 默认 `--source herdr`。保留 `AGENT_OFFICE_HERDR=1` 兼容入口。
- 默认数据目录为 `~/.local/state/agent-office-herdr`。用 `--home <目录>` 或 `AGENT_OFFICE_HOME` 更改。
- 只绑定 `127.0.0.1`，拒绝其他 Host、跨站请求和 WebSocket Origin。旁观模式不支持远程访问。
- HTTP 写请求、上传、GitHub 操作、hooks、员工启动、任务队列、旧的 `term.input` 和调整终端大小仍由服务端拒绝。员工卡片通过 `desk.card`、`desk.jump`、`desk.reply` 工作。实时终端使用上述 `live.*` 消息，按当前楼层和打开状态校验输入权限。
- 使用 `--source native` 恢复上游启动 agent 的模式。原生模式的登录仍支持 `--password`、交互终端的一次性登录链接；开发脚本密码为 `dev`。
- 未获取的花费、GitHub 记录没有填充模拟数据，员工不带 `usage`。既有协议保留空列表和空统计结构，前端俯视模式负责隐藏这些面板。
- 首次启动将节日主题设为 `off`，保留员工原有颜色。
- Ctrl+C 关闭服务。旁观模式不启动、不关闭、不改名 herdr 中的任务、窗格和标签页。

## 头顶名字

头顶名字是 `WorkerInfo.topic`，由 `src/server/herdr/naming.ts` 产生，不改 herdr 的窗格名和标签页名。

1. `agent list` 里有 `display_agent`（派任务的工具写的中文显示名）就直接用，不调用模型。`handoff-` 加长哈希、纯哈希这类自动分配的名字不算显示名，仍会尝试中文起名；临时窗格即使没有标题，也会用工作区和最近输出尝试起名。
2. 没有时，让 `claude -p --model claude-haiku-4-5-20251001` 按窗格标题、agent 名、工作区、目录和最后 40 行输出起一个 2 到 18 字的中文主题。规则沿用 herdr Smart Rename 插件的 `naming-prompt.md`：名词短语、描述任务对象、证据模糊就弃权。
3. 起名结果存在 `<数据目录>/herdr/names.json`，键是员工的会话 id（没有时用 agent 名），重启后不重起。
4. 同一员工只有在窗格标题变了、并且距离上次起名至少 10 分钟时才重起。模型弃权就保留旧名。起名失败 2 分钟后才重试。同时最多 2 个起名请求。
5. 起名前，如果窗格标题已经是中文，先用标题的前 18 个字顶上。标题不是中文时，只要它不是「Claude Code」「读取并执行任务书」这类没有信息的标题，也直接用它（`titleStandIn`）。临时窗格没有可用主题时显示工作区名，工作区名也为空时显示「临时窗格」，不会退回长哈希。

名牌、员工卡片标题和头顶任务卡标题用的是同一个名字（前端 `shared/worker-title.ts` 的 `titleOf`），名牌只是截短。任务卡的状态徽章只写文字，不带 emoji；标题一行，放不下时先缩小字号，再用省略号；副标题是工作区名，和标题相同时不显示。任务卡不再写执行载体和模型，这两项只在员工卡片里。

`cli.ts` 启动 herdr 办公室时打开起名，环境变量 `AGENT_OFFICE_NAMER=off` 关闭；另外只有 `AGENT_OFFICE_HAIKU=on` 时才真正调用模型，否则不起新名字，头顶沿用派活名、已存的名字或窗格标题；作为插件运行时默认就是关闭。程序里直接调用 `startHerdr` 时，只有传入 `namer` 才起名，测试因此不会调用模型。起名会把窗格标题和最后 40 行输出发给 Anthropic 的 API。

## 员工卡片

单击任何员工（俯视模式也一样）打开员工卡片。卡片是前端 `features/staffcard/`，三条消息在 `src/shared/protocol/herdr.ts`，处理在 `src/server/ws/handlers/herdr.ts`。

| 客户端消息 | 服务端做什么 | 回给浏览器 |
|---|---|---|
| `desk.card` `{ workerId }` | `herdr pane read <pane> --source recent --lines 60`，去掉空行，留最后 14 行 | `desk.card`：工作区和标签页每次读取卡片时更新。`origName`（英文原名）、`workspace`、`tab`、`lines` |
| `desk.jump` `{ workerId }` | `herdr agent focus <pane_id>`，herdr 把那个窗格所在的工作区、标签页和窗格都切到前台 | `desk.result` `{ what: 'jump', ok }` |
| `desk.reply` `{ workerId, text }` | 见下面「写入的边界」 | `desk.said`（广播）、`desk.result` `{ what: 'reply', ok }` |

`herdr pane focus` 只在相邻窗格之间切，所以跳转用 `herdr agent focus`。它接受 `agent list` 里的 `pane_id`，办公室里的每个员工都来自 `agent list`，所以总能用。

## 员工卡片上的模型和任务阶段

`herdr agent list` 不报告模型和推理档，只给会话 id（Claude、Codex）或会话文件路径（pi）。每次轮询，服务端把下面四处的内容合成 `WorkerInfo.staff`（类型 `StaffDetails`，在 `src/shared/protocol/herdr.ts`）。读不到的字段不出现，卡片显示「未上报」，不从 agent 种类或窗格标题猜。

| 字段 | 来源 | 说明 |
|---|---|---|
| `actualModel`、`actualEffort` | 会话日志（`herdr/session-meta.ts`） | 在用的模型和推理档。Claude 读 `~/.claude/projects/*/<会话 id>.jsonl` 里最后一条 assistant 消息的 `message.model` 和 `effort`。Codex 读 `~/.codex/sessions/**/rollout-*-<会话 id>.jsonl` 里最后一条 `turn_context`。pi 读会话文件里最后的 `model_change` 和 `thinking_level_change`。只读日志末尾，同一会话 10 秒内不重读 |
| `requestedModel`、`requestedEffort`、`executor` | 派发记录（`AGENT_OFFICE_DISPATCH_EVENTS`，默认空，不读） | 派发任务时指定的，不等于现在实际在用的。登记里有 `run_id` 就按它找，没有就取 `target` 等于登记名的最新一条 `dispatch` |
| `stage`、`task` | 登记表（`AGENT_OFFICE_DISPATCH_BOOK`，默认空，不读）和任务根目录（`AGENT_OFFICE_TASK_ROOTS`，默认空，不显示任务） | 登记表是一个 JSON 对象，每项有 `pane_id`、`session_id`、`taskfile`、`name`（herdr-dispatch-watch 写的就是这种）。按 `pane_id` 和 `session_id` 对上员工，新会话开在同一个窗格里不继承旧任务。任务书必须在某个任务根目录下，形如 `<根>/…/<任务文件夹>/<文件>`，否则不显示任务 |

会话日志是通用的，默认读，不需要设置变量。派发记录、登记表和任务根目录只属于用调度器的人，默认都关：没设置时卡片只有在用模型，任务一行显示「未上报」。`AGENT_OFFICE_TASK_ROOTS` 用冒号分隔多个根目录，例如 `~/.claude/state/handoffs:~/.claude/state/工程经理`（写成绝对路径）。

`stage` 取任务文件夹里 `交回.md` 第一行的「状态：」：`已交回` 是 `returned`，`已合并` 是 `merged`，`阻塞` 是 `blocked`。没有 `交回.md`，或者状态是别的，是 `working`。窗格 `done` 不代表任务交回，所以不用 `agent_status` 判断阶段。

处于 `returned`、`merged`、`blocked` 的员工，名牌右边多一个小标记，远处也看得见。卡片上的「任务书」「交回文件」两个按钮打开只读窗口，读取走 `GET /staff/doc?w=<员工 id>&t=<token>&k=task|handoff`。这条路由不在 `/api/` 下，旁观模式放行，登录模式要登录。页面只能指定员工、`task.token` 和两个文件名，不能传路径。服务端只打开登记表指定的文件：目录和文件不能是符号链接，大小最多 256 KB。

| 回复 | 含义 |
|---|---|
| 200 `{ text, truncated? }` | 文件内容 |
| 404 `{ error: 'missing' }` | 文件或任务文件夹不在了（交回文件还没写，或任务改名） |
| 403 `{ error: 'unavailable' }` | 不是普通文件、是符号链接，或读取失败 |
| 409 `{ error: 'stale' }` | `token` 对不上：员工换了任务或会话，要重新打开卡片 |

## 员工的 PR

员工开了 PR 以后，他头顶的任务卡和员工卡片上显示「PR #12 开着」这样的标签。服务端把 PR 填进 `WorkerInfo.pr`（`number`、`url`，加上 `state` 和 `checks`），由 `src/server/herdr/pr-desk.ts` 算出，每次轮询刷新。

对应关系只看分支名：窗格所在文件夹当前的分支，等于某个 PR 的头分支，这个 PR 就是他的。分支从窗格文件夹的 git 目录读 `HEAD`（worktree 的 `.git` 文件会指向它），不启动进程；`main`、`master`、`develop`、`trunk` 和游离的 `HEAD` 不对应任何 PR。同一个 worktree 里的几个员工显示同一个 PR。对不上的员工没有 `pr` 字段，界面什么都不显示，也不报错。

| `state` | 来源 | 保留多久 |
|---|---|---|
| `open`、`draft` | PR 机器人读到的开着的 PR 列表（`boardbots/`，每 5 分钟读一次，`draft` 来自 GitHub 的草稿标记） | 在列表里就显示 |
| `merged` | 合并庆祝每分钟读的已合并列表（`herdr/ceremony.ts`，每个仓库最近 10 条） | 合并后 30 分钟（`RETAIN_MS`） |
| `closed` | 之前在开着的列表里，现在不在，而且合并列表在那之后读过也没有它 | 判定为关闭后 30 分钟 |

`checks` 是 PR 最后一次提交的检查结果：`pass`、`fail`、`pending`、`none`，只对 `open` 和 `draft` 有意义。

一个 PR 从开着的列表里消失后，在合并列表再读一次之前仍显示开着，因为两个列表读取的时间不同，合并不能被误当成关闭。合并庆祝没有监视的仓库（没有写进 `AGENT_OFFICE_MERGE_REPOS` 或项目表的 `github` 行）读不到合并列表，这样消失的 PR 显示 30 分钟开着之后不再显示，不会显示成已合并或已关闭。

这一步不另外问 GitHub，只读上面两个已有的列表，也不调用任何写 GitHub 的接口。楼层里只要有员工站在非 `main` 的分支上，服务端就会通过 PR 机器人读一次这个楼层的开着的 PR 列表（之后 5 分钟内走缓存），不必有人走到机器人前。合并列表用 `gh pr list`，它走 GraphQL；GraphQL 额度用完时读不到，已合并就显示不出来。

头顶：员工在忙时，任务卡顶上状态标签的右边多一个 PR 标签；不忙时，标签换成 PR 标签。颜色：开着绿，草稿灰，已合并紫，已关闭红，开着但检查未通过也是红。员工卡片的标题栏有同样的标签，点一下用系统浏览器打开 `https://github.com/<仓库>/pull/<编号>`（地址由仓库和编号拼出，页面只放行这种地址）。

## 会议室

herdr 里没有人召集会议。每层楼（大厅也算）阁楼下的会议室是追问窗格的：主对话为了把一个问题问透而开的窗格，开着的时候坐在它项目那层的会议桌旁，关掉就离开。审查窗格不进会议室，坐在项目楼层北边信息区的审查桌（见下面「审查桌」）。上游的召集会议在旁观模式下仍然被拒绝（见「旁观模式放行哪些消息」），原生模式（`--source native`）不变。

### 追问窗格

herdr agent 名里有 `-grill-` 的窗格是追问窗格，主对话按 `<英文名>-grill-opus` 起名。规则在 `src/shared/grill-room.ts`，服务端在 `src/server/herdr/grill-room.ts`，页面在 `src/client/features/meeting/grill.ts`。

| 什么 | 怎么定 |
|---|---|
| 在哪层 | 和其他窗格一样，按工作目录（`foreground_cwd`，没有时 `cwd`）所在的 git 仓库分到项目楼层。工作目录在主控仓库（默认 `~/projects/main-agent`，用 `AGENT_OFFICE_GRILL_LOBBY_REPO` 换）或不在任何仓库里的，坐大厅的会议室。主控仓库不因追问窗格多出一层楼 |
| 坐哪把椅子 | 一出现就坐下，从电梯走进会议室。第一个坐北侧西边（`meeting-2`），同一层的第二个坐南侧东边（`meeting-5`），在桌子另一侧；再多的坐主位和剩下的椅子。坐下后不换椅子，关掉窗格就离开。追问窗格不坐长桌，大厅也不因它摆出长桌 |
| 白板写什么 | 窗格的中文标签（herdr 的 `display_agent`），没有标签时用头顶的名字。旁边写「追问中」或「已定稿」，下面写「老板在场」和开了多久。门边的牌写同样的状态。没有追问窗格时写「会议室」「空闲」 |
| 头顶 | 标签太长放不下时，只放标签里的中文，还放不下就再去掉末尾的「追问」（`kar-plain 本地化追问` 头顶是「本地化追问」）。不用标签页的名字，所以不会写成「主对话」 |
| 老板在场 | herdr 的键盘焦点在这个窗格里（`agent list` 的 `focused`）时，老板坐到它对面的椅子（`meeting-2` 对面是 `meeting-3`，`meeting-5` 对面是 `meeting-4`），用老板在办公室里的造型，开了国王装扮就戴王冠。焦点离开、或者规格写出来，老板就起身 |
| 已定稿 | 窗格的任务文件夹里出现普通文件 `规格.md`，白板一直写「已定稿」，直到窗格关掉 |

追问窗格是交互窗格，不在登记表里。它的任务文件夹在任务根目录（`AGENT_OFFICE_TASK_ROOTS`）的第一层里找：先找 `窗格ID` 文件写着这个窗格 id（例如 `w3:p6`）的文件夹，再找名字和标签相同的文件夹（不计空格和大小写，末尾的「追问」可有可无，`kar-plain 本地化追问` 对得上 `kar-plain本地化`）。别的窗格 id 写在 `窗格ID` 里的文件夹不按名字认。找到的文件夹改名或删掉后，下一次轮询重新找。没找到时每 30 秒再找一次，每个根目录最多看 600 个文件夹。没有设置任务根目录时，追问窗格照样入座，只是不会显示「已定稿」。

`GET /meetings/grills?v=<版本>` 返回整栋楼的追问窗格（类型 `GrillState`）：`{ v, grills: [{ workerId, floor, topic, chair?, done, boss, since }] }`，版本没变时返回 `{ "same": true }`。只读，不在 `/api/` 下，旁观模式放行，登录模式要登录，一直注册。页面每 3 秒问一次。在会议桌、白板或门牌前按 E 打开老板在场的那个追问窗格的终端，没有就打开第一个。

## 审查桌

审查回合在项目楼层的审查桌上显示：一个任务进入审查后，它的审查窗格离开长桌，坐到北墙任务队列板和 PR 板之间空当前的审查桌，桌上的屏幕显示第几轮、现在的状态、最新结论和挡路问题。开发和退修窗格留在自己的座位。桌子和屏幕都比看板的下沿低，屏幕在两块板之间的空墙前，不挡任何看板。大厅没有审查，不摆审查桌，那块地方照样空着。布局在 `src/shared/review-desk.ts`。

没有设置任务目录时，屏幕只写「审查桌」「未连接任务目录」。

### 数据

三样东西都由环境变量指定，默认全空。`AGENT_OFFICE_TASK_ROOTS` 有值，并且 `AGENT_OFFICE_DISPATCH_BOOK`、`AGENT_OFFICE_DISPATCH_INBOX` 至少设了一个，审查桌才打开。

| 环境变量 | 内容 | 用来做什么 |
|---|---|---|
| `AGENT_OFFICE_TASK_ROOTS` | 任务根目录，冒号分隔 | 审查的轮次、结论和挡路问题，全部来自这些目录里的文件 |
| `AGENT_OFFICE_DISPATCH_BOOK` | 登记表，一个 JSON 对象，每项有 `pane_id`、`session_id`、`taskfile`、`name`、`notify_target` | 认出正在进行的窗格被派的是哪份任务书 |
| `AGENT_OFFICE_DISPATCH_INBOX` | 完工通知记录，每行一个 JSON 对象，有 `pane_id`、`name`、`taskfile`、`notify_target` | 认出已经完工、窗格还开着的那些。只读文件末尾 1 MB，每个窗格取最后一条 |
| `AGENT_OFFICE_MEETING_AS_OF` | 一个时刻，例如 `2026-10-01T22:50:00+08:00`。可选 | 回放：只看这个时刻之前写下的文件，把一场已经结束的审查重新摆出来（录视频、排查）。屏幕和窗口会写明「回放」和时间。窗格的状态仍是现在的 |

登记表在窗格完工时删掉登记，而开发窗格总是在审查派出之前完工。所以只设登记表时，轮次和结论照常显示，但已完工的窗格认不出来，入座的人会缺。登记表里同一个窗格换了会话，就不再算那个任务的人；完工通知记录按窗格 id 和 agent 名一起对。

### 一场审查

任务目录里以「审查任务书」「审查报告」「审查结论」开头的 Markdown 文件构成审查。文件名去掉这个开头和「第 N 轮」，剩下的是子项名；同一个目录里子项名相同的文件是同一场。「退修任务书」「退修说明」开头的文件是这一轮的退修。没写轮次的算第 1 轮。规则在 `src/server/herdr/meeting-files.ts`。

| 字段 | 来源 |
|---|---|
| 标题 | 最新一份审查任务书的第一行标题，去掉「审查任务书（第 N 轮）：」和末尾写轮次、提交范围、分支的括号。取不到时用子项名（纯数字写成 `#数字`），再取不到用任务目录名 |
| 结论 | 审查报告开头 8 KB 的前十个非空行：先找写着「结论」或「总状态」的行，再看第一行是不是只有结论，最后找冒号后面紧跟结论的行。「不通过」「未通过」「FAIL」「有挡路」是不通过，「阻塞」「BLOCKED」是阻塞，「通过」「PASS」是通过，一行里取最先出现的。认不出时不给结论 |
| 挡路问题 | 结论不是通过时，取标题含「阻塞问题」「挡路」「阻止交付」的一节下的编号条目或编号小标题；没有这样的一节时取「Spec」一节下的编号条目。每条取第一句，最多 64 个字，最多 3 条，另给总数 |
| 状态 | 最新一轮没有报告：审查窗格在是「审查中」，不在是「等审查」。有报告：通过是「通过」；不通过或阻塞并且有这一轮的退修文件是「退修中」，没有就是「不通过」或「阻塞」；认不出结论是「已出报告」 |
| 参会的人 | 还开着的窗格里：任务书是这场审查的审查任务书的是审查，是它的退修文件的是退修；任务书被审查任务书正文点名、或者子项名相同、或者和前面的人在同一个 herdr 工作区同一个任务目录的是开发；派出他们的窗格（`notify_target`）是主持 |
| 楼层 | 参会窗格最多的那一层。没有人时，`<根目录>/<项目名>/任务/…` 归到同名的楼层，其余不归任何楼层，只出现在整栋楼的列表里 |

列出的审查：能在席的，最新报告在 24 小时内的，以及更早但还有参会窗格开着的（最多 30 场）。扫描范围是任务根目录往下三层里 48 小时内有变动的目录，加上开着的窗格所在的任务目录。目录和文件是符号链接的不读。

| 多久看一次 | 看什么 |
|---|---|
| 每次 herdr 轮询（2 秒） | 重算参会的人、状态和座位，不读磁盘 |
| 每 5 秒 | 有审查的目录和开着的窗格所在的目录：目录有变动（新增或删除文件）就重新列一遍 |
| 每 30 秒 | 走一遍任务根目录，找出新变动的目录 |
| 每 60 秒 | 有审查的目录即使没有变动也重新列一遍。所以原地改写的报告最多晚 60 秒显示，新写出的报告最多晚 5 秒 |

读盘都是异步的，机器很忙时审查桌晚一点更新，不会卡住办公室。

### 谁坐到审查桌

每层楼的审查桌同一时间只坐一场。能在席的条件是至少一个参会窗格在这层楼，并且满足下面一条：

- 审查中，或者退修中并且有开发或退修窗格开着；同时这场审查没有停摆（有参会窗格正在工作或举手，或者 24 小时内有新的任务书或报告）。
- 最新报告出来不到 15 分钟。

同时有几场时，审查中和退修中的排在刚出结论的前面，各自按最近变动排。已经在席的一场只要还满足条件就不换。

座位由服务端给：审查桌有两把椅子（`review-1`、`review-2`），只有审查入座，最新一轮的审查先坐。开发、退修和派出他们的窗格列在参会的人里，但不离开自己的座位。只有在这层楼的人入座。

页面按座位把审查员从长桌走到审查桌（`src/client/features/meeting/room-seats.ts`），电脑留在长桌。散会或不再参会时走回长桌。你刚进这层楼的 2.5 秒内直接放到椅子上，不演走路。窗格关闭时先回到长桌，再按原来的方式离开。`WorkerInfo.deskId` 不变，仍是他自己的座位。

### 接口

两个接口都是只读的 GET，不在 `/api/` 下，旁观模式放行，登录模式要登录。审查桌没打开时不注册，返回 404。

`GET /meetings/room?v=<版本>` 返回整栋楼的审查状态（类型 `RoomState`，在 `src/shared/meeting-room.ts`）。页面每 3 秒问一次，带上手里的版本；没有变化时只返回 `{ "same": true }`。

```ts
{ on: true, v: string, now: number, replay: boolean,
  tables: { [楼层 id]: 会议 id },
  meetings: [{ id, title, task, floor?, phase, round, rounds: [{ n, briefAt?, reportAt?, verdict?, issues, issueCount, rework }],
               seats: [{ role, workerId, floor, name, status, round?, chair? }],
               files: [{ token, kind, name, round? }], at, live }] }
```

`GET /meetings/doc?t=<令牌>` 返回一个文件的文字。令牌是 `files` 里给的，页面不能传路径。服务端只打开当前列出的审查名下的文件：审查任务书、审查报告、退修文件、被点名或参会开发拿到的任务书、任务目录的 `任务书.md` 和 `交回.md`。目录不能是符号链接，文件必须是普通文件，最多 256 KB。

| 回复 | 含义 |
|---|---|
| 200 `{ text, name, truncated? }` | 文件内容 |
| 404 `{ error: 'missing' }` | 文件或任务目录不在了 |
| 403 `{ error: 'unavailable' }` | 不是普通文件、是符号链接，或读取失败 |
| 409 `{ error: 'stale' }` | 令牌不在当前列表里 |

### 页面

- 审查桌的屏幕：`src/client/features/meeting/room-board.ts`，桌子在 `src/client/world/office/review-desk.ts`。
- 审查窗口：在审查桌前按 E，或点屏幕右上角的审查桌卡片。左边是列表（在席、同时进行、最近 24 小时、更早），右边是选中的一场：轮次和每轮的挡路问题、参会的人、文件。点人打开员工卡片，「终端」打开实时终端，点文件打开只读窗口。别的楼层的人只列出，不能点。
- 审查桌卡片：屏幕右上角，写着状态、标题、第几轮、已经多久，在大厅替整栋楼说话。没有审查可列时不出现。

审查桌和会议室都不向 herdr 发任何命令，也不新增客户端消息。回话仍然只能从员工卡片发，追问窗格的终端从会议室按 E 打开。

### 检查

`tests/browser/meeting-room.mjs` 用无头浏览器从页面走一遍：进有审查在席的楼层，确认审查员坐在审查桌的椅子上；走到桌边按 E 打开窗口；打开一个文件、一张员工卡片、整栋楼的列表；用不存在的令牌和路径请求文件，确认被拒绝；点「终端」打开一个参会者的终端，再按 Esc 关掉；再从俯视模式的卡片打开窗口；最后确认页面没有向窗格发过任何输入。它只读，可以对着接了真实 herdr 的本机办公室运行：会向窗格写入的消息（回话、跳到窗格、终端输入、贴图）在页面里就被拦下，不会发到办公室，拦下了什么会写在输出的 `held` 里。没有审查在席时，用 `AGENT_OFFICE_MEETING_AS_OF` 回放一场：

```sh
node tests/browser/meeting-room.mjs http://127.0.0.1:4650 /tmp/meeting-room-evidence
```

## 写入的边界

办公室通过员工卡片、实时终端、投信口和咨询师操作 herdr。员工卡片、投信口和咨询师的命令在 `src/server/herdr/commands.ts`，实时终端输入转换在 `src/server/live-terminal/input.ts`，测试检查实际发出的命令：

1. 切窗格焦点：`herdr agent focus <pane_id>`。
2. 举手员工的就地回话：`herdr pane send-text <pane_id> <文字>`，再 `herdr pane send-keys <pane_id> Enter`。
3. 已打开实时终端的文字和特殊键，通过同一个窗格的 Herdr 输入接口串行发送。
4. 投信口的信：用和第 2 种相同的两条命令，把 `来自办公室：` 加信的内容写进主对话窗格并按回车。只写进服务端认出的主对话，窗格不由页面指定，认不出就不写。默认关闭，规则见本文最后的「投信口」一节。
5. 咨询师的对话：`herdr agent prompt <pane_id> <文字>`，文字停在输入框里时再 `herdr pane send-keys <pane_id> Enter`，最多补两次。只写进 `AGENT_OFFICE_COUNSELOR_AGENT` 指定的那个窗格，窗格由服务端按 agent 名找，页面不能指定；她卡在问题上时不发。默认关闭，见 [咨询师](咨询师.md)。

回话的规则：

- 只对状态是 `needs_input` 的员工发送，并且员工必须在你当前所在的楼层。其他情况服务端拒绝，不发任何命令。
- 文字压成一行，去掉控制字符，最长 500 个字符，空文字不发。
- 回车后 900 毫秒读 `herdr agent get`：状态或 `state_change_seq` 变了就算收到。没变、并且窗格最后 8 行里还能看到刚输入的文字（说明停在输入框里），再按一次回车，最多补两次。窗格里已经看不到那句话时不补，避免给已经处理了输入的菜单多按一次回车。
- 确认收到后，员工立刻放下手（状态改成 `working`），之后 8 秒内不管 herdr 还报 `blocked` 都显示 `working`，8 秒后 herdr 仍然报 `blocked` 就是他又问了新问题。
- 不管是否确认收到，服务端向所有浏览器广播 `desk.said`，头顶冒出那句话 6 秒。

实时终端只允许向当前楼层、当前已打开且收到画面的员工窗格输入。窗格 id 由服务端解析，客户端不能直接指定 Herdr 窗格。关窗、切楼层和断开连接立即撤销权限。最多排队 64 KiB 输入，失败不重放，避免重复执行。其他管理操作仍拒绝：不启动员工，不关闭、不改名窗格和标签页，不修改窗格尺寸。

### 旁观模式放行哪些消息

`src/shared/observer.ts` 把每一种客户端消息分进三张表之一，`herdr/policy.ts` 的服务端和 `net.ts` 的页面都读它。新增一种消息而不分类，`npm run typecheck` 会失败。

| 表 | 内容 | 处理 |
| --- | --- | --- |
| 放行 | 只改办公室本身、不碰窗格和外部服务的消息：走动、坐下、表情、聊天、语音信令、飞镖和斧头、敲锣、按喇叭、猫狗和篮球、汽车、点唱机、大厅迎宾台的服务铃和签到簿（留言由服务端清洗后存在办公室自己的文件里），白板、挂画、桌牌，天空、节日主题和地图。员工卡片的三条消息（`desk.card`、`desk.jump`、`desk.reply`）也在这里，它们各自检查员工在你所在的楼层。实时终端的消息（`live.open`、`live.close`、`live.scroll`、`live.image`、`live.watch`、`live.input`）也在这里，`live.input`、`live.scroll` 和 `live.image` 只对这个连接当前打开终端的那一位员工有效 | 照常执行 |
| 拒绝 | 启动、恢复、删除、重建员工，给员工发提示或旧的 `term.input` 终端输入，任务队列，召集、停止和清空会议（`meeting.start`、`meeting.stop`、`meeting.clear`），GitHub 合并、评论、关闭和标签，提交和丢弃更改，克隆或删除楼层，调整后排办公室，账号、登录、通知、升级和提示词设置 | 不执行，回一条提示 |
| 静默拒绝 | 页面自己发的请求：终端改尺寸和「正在输入」，刷新 GitHub、仓库列表、账号、升级和用量，监视更改 | 不执行，不提示 |

同一个连接 10 秒内只收到一次提示。页面在旁观楼层里不发出被拒绝的消息，入口也不显示：议题、PR、任务队列的菜单项和 3D 看板，召集会议的菜单项，后排扩建，邀请、账号、登录、升级，设置里的团队通知、工作目录和整个「成员」页，电梯里的「添加项目」。提示文案在两份字典里：`The office is view-only here: …`。

## 搜索：`/api/search`

按 `/` 或 ☰ 菜单里的「搜索」，同时搜聊天和本层每个员工终端里的文字。旁观模式放行这一条 `GET /api/search`（`herdr/policy.ts` 的 `OBSERVER_API_GETS`，精确匹配路径）。其他 `/api/` 请求、任何 POST 和跨站请求照旧返回 403。

服务端对请求里 `floor` 指定的楼层，读这一层每个员工窗格的最近 500 行：`herdr pane read <窗格> --source recent --lines 500`，只读。窗格 id 由服务端从员工表里取，请求不能指定窗格；楼层不存在或没有传时不读任何窗格。逻辑在 `src/server/herdr/search.ts`，`herdr.ts` 只多一个 `search(floor, needle)`。

- 返回的结构和原版一样：`chat` 是聊天命中，`terminals` 是终端命中（`workerId`、命中的那一行、它在读到的行里的位置 `row` 和总行数 `rows`），`more` 表示还有更多。每个窗格最多 25 行，相同的行只出现一次，新的在前。
- 同一个窗格 4 秒内不重复读，输入时每敲一个字不会对全部窗格各读一次。同时最多 6 个 `herdr` 进程。
- 命中行里像密钥的值先打码（`herdr/secrets.ts`）：`sk-`、`ghp_`、`github_pat_`、`xox`、`AKIA`、JWT、`Bearer`、`API_KEY=`、`token:`、`password:` 这类，私钥整块，URL 里的密码。打码在比对之前做，所以搜密钥的一段字符找不到任何行，不能靠一个字一个字试出密钥。聊天命中同样处理。
- 点一条终端命中打开那个员工的实时终端，并定位到那一行。每条终端命中带 `above`：herdr 在这个窗格屏幕上方保留的历史行数（`herdr pane get` 的 `scroll.max_offset_from_bottom`）。页面按 `features/live-terminal/find.ts` 的 `scrollPlan` 决定：这一行离底部不超过屏幕行数就不滚；否则在 `above` 够用时，先发 `live.scroll` 的 `bottom`，再发若干条往上的 `live.scroll`，滚动走实时终端的控制流，和 Ghostty 里滚 herdr 窗格是同一个滚动；`above` 不够时不滚。滚完等 herdr 的画面跟上（最多 2 秒），在屏幕上按这一行自己的文字找，找到就点亮 8 秒，用滚轮滚动会取消点亮。命中行被打码时，按它没被打码的最长一段去找。找不到时提示「这一行已滚出终端历史范围」，终端照常打开。关闭终端时窗格滚回打开前的位置（实时终端自己的规则）。

已知限制：Claude Code 和 Codex 自己管理滚动，herdr 对它们的窗格报告的历史是 0 行（`above` 为 0）。`herdr pane read` 仍能读出它们更早的对话行，所以这类行能搜到，但点开后只在这一行还在屏幕上时才能定位。这类窗格不往上滚，因为 herdr 会把滚轮交给程序，滚动的是程序自己的画面，位置不可控。有历史的窗格（普通 shell、pi）能定位到历史里的任何一行。

## 等你计数

屏幕左上角（浮在楼层名下面）显示「N 人等你」，N 是当前楼层状态为 `needs_input` 的员工数，没有人举手时隐藏。点它按等待时间从长到短轮流打开举手员工的卡片。镜头不会自己移动。计数下面一行小字写等得最久的那位在问什么和等了多久。

## 先回谁：`waiting.first`

开了 `AGENT_OFFICE_WAITING_FIRST=1` 时，一层两位以上员工举手，服务端问一次决策模型先回谁。把握达到 0.7，给这一层发 `{ t: 'waiting.first', floorId, workerId }`，那位员工头顶挂「先回我」，N 和顶部横幅先到他；把握不够或举手的人变了，发 `workerId: null`。进楼层时 `FloorView.waitingFirst` 带上当前的人选。发给模型的只有头顶名字、任务名、开发或审查和等了几分钟，局域网访客收不到这条消息，进到正式办公室的访客只收到员工 id。详见 [先回谁](先回谁.md)。

## 在问什么和等了多久

员工状态变成 `needs_input` 的那次轮询，服务端把当时的时间写进他的 `waitingSince`；状态是 `done` 时也一样，回到别的状态时清掉。同一次等待里每次轮询不改它。服务端重启后，已经在等的员工从重启那一刻重新计时。

员工在等你时，服务端用只读命令 `herdr pane read <窗格> --source recent --lines 40` 读窗格最后几行（`herdr/asking.ts`），取出他在问的那一句，写进 `activity`，种类写进 `asking`。状态不变时，同一个 `state_change_seq` 下取不到就每 4 秒再读一次，直到取到；他回答后两个字段一起清掉。认得三种：

| `asking` | 窗格里的样子 | `activity` 写什么 |
| --- | --- | --- |
| `permission` | Claude 的「Do you want to proceed?」、Codex 的「Would you like to run the following command?」，后面跟编号选项 | 工具和命令，例如 `Bash: npm test`；编辑文件时写「make this edit to herdr.ts」 |
| `choice` | 一句问题加两个以上编号选项 | 那句问题 |
| `question` | 最后 12 行里以问号结尾的最后一行 | 这一行的最后一句 |

取不到问题（状态栏、空输入框、问号在很远的上方）就不写 `activity`，横幅只写名字和时长，不报错。

写进 `activity` 之前，路径只留最后一段，链接只留域名，`key=`、`token=`、`Bearer …` 和 24 个字符以上夹着数字的长串换成 `…`，整句最多 100 个字符。横幅里再按 90 个字符截断，权限请求前面加「请求权限：」。横幅和等你计数每分钟重新算一次时长，员工卡片的状态标签只写状态，不带时长；标题用头顶名字（`topic`，没有时用 herdr 名字），第一分钟写「刚刚」。

## 前端的地址参数

| 参数 | 作用 |
|---|---|
| `?overview` | 俯视旁观模式：固定相机，藏掉 GitHub 看板和多余的界面，按键都不响应，帧率上限 30，失焦时 8；员工名牌只显示短名，靠近画面边缘的向内收，横屏和竖屏都留 8 像素边距，互相重叠的让开或隐藏；鼠标指到员工或打开员工卡片时才展开任务卡，等你回复的员工始终保留红色图钉 |
| `floor=<楼层 id>` | 进指定楼层，默认大厅 `herdr-all` |
| `zoom=<员工名字>` | 相机对准这个人的工位特写 |
| `fps=`、`blurfps=` | 改帧率上限，分别最高 30 和 10 |

## 宠物

每层楼有一只狗「不理」（长毛红白柯基）和一只猫「卡皮」（银色虎斑猫）。它们的一天由服务端安排，每一段路线发一条消息（`dog`、`cat`），各浏览器按同一条路线推算位置。

- 旁观楼层里没有员工自己的桌面，宠物把 herdr 员工当作桌边的人：猫睡在长桌上、工作中的员工的键盘旁，狗睡在忙碌员工的桌下。宠物找路时按这层长桌现在的长度绕开桌子和椅子。
- 旁观楼层的宠物只在俯视相机拍得到的范围里活动（`src/shared/pets.ts` 的 `OVERVIEW_AREA`）。猫只选这个范围内的桌子和西墙窗台，狗只在这个范围的过道里休息和溜达，也不跟着浏览器里的人走（旁观的人站在电梯里，不在画面里）。
- 俯视模式下宠物放大显示（狗 1.6 倍，猫 1.4 倍），名牌和气泡与员工头上的标签一样大。

## 换地图

设置里的「地图」可以把整栋楼换成城堡或太空站，默认是办公室。旁观楼层换了地图以后：

- 员工按顺序坐到这张地图的座位上（太空站是四条长椅），一共 20 个座位，同一层超过 20 个窗格时，多出的人不显示。
- 地图自带的看板显示这一层的议题、任务队列、PR 和服务，按 E 打开清单。看板下不摆控制台和讲台（见上面「看板机器人」一节的开关）。
- 办公室自己的东西不显示：长桌、阁楼老板室、会议室、派活机、机房、投影幕、书架、白板、家具素材，以及狗、猫、快递员和信鸮。
- 审查窗口在太空站的简报桌（城堡的议事桌）按 E 打开，员工不走过去入座。
- 地图上招新人的角色（太空站的大副、城堡的国王之手）在旁观楼层不招人，提示改成新窗格会自己入座。

浏览器检查在 `tests/browser/space-station.mjs`：测试办公室连一个独立的 herdr 会话，切到太空站，关掉其中一个窗格看弹射，再切回办公室。

## 兼容边界

这版后端遵循前端约定：空闲员工保持 `idle`，消失的窗格发送 `worker.remove`，安静员工屏幕每 12 秒读取一次。只有 `working → done` 触发 4 秒庆祝。任务书最初提到的 10 分钟 `offline`、`working → idle` 庆祝、所有屏幕 2 到 5 秒刷新，与前端约定不同，本版按后到的约定执行。

普通模式的 herdr 空工位只显示空位和「员工由 herdr 管理」，不显示 E、P、B 等招聘提示，按键或点击也不会打开招聘界面；有员工的工位仍可查看终端。其他部分上游操作按钮仍可见，但服务端拒绝执行。已包含前端分支的中文俯视相机、派活机和隐藏面板；普通模式的部分菜单和设置仍为英文。


## 投信口

投信口装在派活机上，派活机默认不摆，所以默认没有投信口：`DISPATCHER_MACHINE` 为 `false` 时，即使设置了下面两个环境变量，也不注册接口、不显示信箱。

同时设置 `AGENT_OFFICE_OWL=1` 和 `AGENT_OFFICE_MAILBOX=1`，本机办公室才会注册 `POST /office/mailbox`。公开默认值关闭，访客服务不注册这条路由。请求 JSON 为 `{ "text": "一句话", "floor": "楼层 id，可省略" }`；需要本服务的 `Origin`、准确的本机 Host，有 `Sec-Fetch-Site` 时必须是 `same-origin`。

服务端每次投信都重新读取 herdr 的窗格与标签页，用信鸮的 `pickMainPane` 识别主对话。认不出或无法读取时返回 409，不写入任何窗格。客户端提供的窗格 id 无效。信件清除控制字符、换行并压成一行，最多 2000 个 Unicode 字符，请求体最多 9024 字节；超限返回 413。多封信依次发送，避免文字与回车交错。

窗格收到 `来自办公室：` 加信件和回车。读取到状态变化才回答 `{ "ok": true }`；尚未变化或读不到状态，回答 `{ "ok": true, "unconfirmed": true }`，此时信已发送，不应自动重投。读取不到状态时不补按回车，文字仍停留且状态未变时最多补两次。写入或回车失败返回 502，可能已经写入部分内容，需要查看主对话后再决定是否重投。

投信成功后广播 `mailbox.posted`，信鸮的 `collect` 差事排在已有差事后面，飞行时长 12000 毫秒。未知楼层按空字符串处理，不改变收件窗格。


## 外出状态

`AGENT_OFFICE_KING` 是老板在办公室里的名字，与国王装扮共用。`AGENT_OFFICE_PRESENCE_FILE` 是状态文件的完整路径。两个变量都有值才启用外出状态。公开默认值和插件默认值都关闭，访客服务不加载相关模块。修改环境变量后重启服务生效。

服务只接受真实登录会话中名字匹配的老板动作。Herdr 的本机免登录观察会话不算登录，即使昵称相同也不能更改状态。启用外出时，本机开放既有 `/api/login`、`/api/link` 和 `/api/logout` 登录接口；已有单次登录链接可以换取会话。账号名由服务端读取，共享密码会话使用个人昵称。会话过期或撤销后，后续动作不再生效。

状态文件的内容就是 `AwayStatus`，时间单位都是毫秒，例如：

```json
{"state":"out","since":1800000000000,"until":1800003600000,"source":"office"}
```

| 字段 | 内容 |
|---|---|
| `state` | `here` 在电脑前、`smoke` 抽烟、`out` 出门、`ride` 骑车、`idle` 空闲检测判定离开 |
| `since` | 进入当前状态的时间 |
| `until` | 预计回来时间；`here` 和 `idle` 为 `null` |
| `source` | `office` 表示办公室动作，`idle` 表示系统空闲检测 |

阳台的 `{ "t": "act", "smoke": true }` 记录抽烟 10 分钟。`away.out` 的 `pick` 为 `hour`、`halfday`、`ride` 时，分别记录出门 1 小时、出门 4 小时、骑车 3 小时。`away.ride` 也记录骑车 3 小时。`away.back` 记录回来。重复当前状态不刷新时间，也不重复广播。

服务先写临时文件，再原子替换状态文件。重启读回原状态，预计时间到期不自动判定回来。文件无法读取或格式损坏时保留原文件，记录日志并停止加载外出功能。运行中的写入失败保留上一状态，不广播成功消息。

启用后每 10 秒读取一次 `ioreg -c IOHIDSystem` 的 `HIDIdleTime`，把纳秒换算为毫秒。离开后观察到空闲超过 2 分钟，再观察到小于 5 秒，就记录回来。在 `here` 状态下空闲超过 15 分钟，记录 `idle`，`since` 是最后一次碰键盘鼠标的时间（判定时刻减去空闲时长，不早于上一次回来），所以回来时说的离开分钟数包含这 15 分钟。读取失败只记录一行日志，下轮重试。关闭功能时不运行检测，服务停止时停止定时器。

自动验收开始前写入「自动验收标记」，默认在 `AGENT_OFFICE_PRESENCE_FILE` 同目录的 `自动验收中`，可用 `AGENT_OFFICE_AUTOMATION_MARK` 覆盖路径。内容为 `{ "pane": "验收窗格名", "started_at": 1791000000000 }`，started_at 是毫秒时间戳。文件可解析、窗格名非空、开始时间不在未来且距当前不超过两小时，标记才有效。有效期间，离开或空闲状态不会因系统鼠标键盘输入自动变成 `here`；仍保留已观察到空闲的记录，删标记后下一轮输入可立即记录回来。标记不存在、损坏或过期时按原规则判定，损坏或过期记录一行日志，同一问题不重复刷日志。办公室里的回来按键、抽烟、出门、骑车和在场时的 15 分钟空闲判定照常工作。

验收工具在运行期间写入标记，退出时清理。临时实例必须为在场状态和自动验收标记都指定独立路径。

`GET /away` 返回当前状态，只回答本机请求：连接来自 `127.0.0.1`，Host 是 `127.0.0.1:<端口>` 或 `localhost:<端口>`，没有 `X-Forwarded-For` 或 `Forwarded` 头，Origin 只能是本服务自己。Herdr 观察模式和 `--source native` 都适用。功能关闭时不注册这条路由，回答 404。状态变化向所有浏览器广播 `{ "t": "away", "name": "老板名字", "status": { "state", "since", "until" } }`，进楼和换楼层的信息带同样的 `away: { name, status }`。本机入口的登录和未登录连接收到这三个状态字段。局域网访客入口的欢迎消息、楼层快照和状态推送都只发送 `{ name, status: { state, since } }`，省略 `until`，也不带 `source`、账户信息或状态文件路径；同事列表的悬停文字只显示动作。访客能看四种外出动作和回来，个人功能仍保持关闭，不能进入阁楼或记录老板的外出。关闭时没有该字段。

大门和自行车的成功提示等新的服务端状态确认后才显示，只确认刚请求的同一种动作，一次确认只提示一次。未登录的同名页面请求被拒绝时保持安静，避免把未记录的动作说成成功；欢迎消息和换楼层快照不会触发成功提示。

在场状态变化不再给主对话窗格发字，在场文件和浏览器广播照常。主控要知道老板离开或回来，读在场文件。

## 英文环境与禁用安装脚本

直接运行前执行 `npm ci && npm run build`；即使 npm 配置了 `ignore-scripts=true`，显式构建也会生成页面和服务端。herdr 启动横幅按系统语言选择中文或英文，优先读取 `LC_ALL`、`LC_MESSAGES`、`LANG`，未设置时使用系统默认语言。页面标题和梯子楼层牌按楼层 id 翻译大厅和其他层，用户的项目名字保持原样。访客演示的看板等收到楼层信息后才请求。
