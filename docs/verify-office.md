# 验证办公室：npm run verify

[参与开发](../CONTRIBUTING.md)

`npm run verify` 用一条命令证明一处改动在真的办公室里能用：在临时端口起一间用模拟数据的办公室，让国王走到指定位置，按键、点员工、开菜单，截 2 倍像素的图，最后关掉办公室、删掉它的临时目录，只留下截图和清单。交付界面改动时，用它的截图当证据。

脚本在 `scripts/verify-office.mjs`，零件在 `scripts/verify-office/`：

| 文件 | 管什么 |
| --- | --- |
| `instance.ts` | 被起的那间办公室：模拟 herdr 窗格，或访客模式的演示数据 |
| `main-pane.mjs` | 模拟主对话窗格的状态和关掉的模拟窗格，`main-pane`、`close-pane` 命令写，`instance.ts` 每次轮询读 |
| `grill-pane.mjs` | 模拟追问窗格：`grill` 命令开窗格、挪键盘焦点、写 `规格.md`，`instance.ts` 每次轮询读 |
| `counselor.ts` | 验证实例专用的模拟咨询师窗格，在临时目录记录对话，延迟 1.5 秒给固定回复 |
| `terminal.ts` | 验证实例专用的模拟终端输入、按键和回显，操作记录只写临时目录，不调用真实 herdr |
| `demo-screen.ts` | 录屏用的模拟终端画面：一段编造的 Claude Code 对话和一个空输入框，打进去的字出现在输入框里。`startInstance({ look: 'claude', screen: [100, 17] })` 打开，默认的验证画面不变 |
| `owl-terminal.mjs` | 四层呼唤、打开主对话、真实键盘输入，以及天台带着原窗口回大厅的检查 |
| `counselor-dots.mjs` | 咨询师对话的端到端检查：发送、三个点的多帧移动、回复后消失，保存截图和清单 |
| `buli-chat.mjs` | 和不理说话的端到端检查：按 P、三句对话、睡着、Esc 收起，手机竖屏和访客各一种跑法，见[和不理说话](dog-pack.md#和不理说话) |
| `instances.mjs` | 起、自检、停；登记表在系统临时目录的 `verify-office-instances/` |
| `drive.mjs` | 打开浏览器或桌面客户端、进门、坐电梯、走位、开卡片、截图 |
| `places.ts` | `--at` 认的位置，坐标取自 `src/shared` 的布局常量 |

要检查电视共享后的截图像素，运行独立的
[`scripts/verify-tv-share.mjs`](../scripts/verify-tv-share.mjs)。它自动起停自己的办公室，覆盖电视前按 E
共享、动态画面、停止共享和拒绝来源选择。运行方法和无头验证限制见[验证电视共享画面](verify-tv-share.md)。

主对话卡片的游戏外框和技能牌：`npm run verify -- skill-hand --out <新目录>`。验证拖进终端打出、拖到外面和外框上飞回、等待选择时拒绝、原有卡片功能和访客看不到手牌，脚本是 [`scripts/verify-office/skill-hand.mjs`](../scripts/verify-office/skill-hand.mjs)，说明见 [信鸮](信鸮.md#卡片外框和技能牌)。

大厅产品展示墙和各层任务板：`npm run verify -- showcase-wall --out <新目录>`，加 `--before` 只拍大厅北墙同机位的一张。脚本是 [`scripts/verify-office/showcase-wall.mjs`](../scripts/verify-office/showcase-wall.mjs)，说明见 [楼层分区和通道](office-flow.md#大厅北墙产品展示墙)。

后排扩建的真实页面检查：`npm run verify -- expand-ghost-desks --out <新目录>`。验证走近预览、离开隐藏、E 扩建、落地动画、满容量拒绝和收回。数据与操作边界见 [后排扩建](office-expansion.md#验证)。

## 第一次运行之前

1. 构建页面：`npm run build:client`。脚本读 `dist/public`，页面代码改了要重新构建，否则截到的是旧页面。
2. 装 Chromium：`node node_modules/playwright-core/cli.js install chromium`。版本跟着仓库里的 `playwright-core` 走，所以用它自带的命令，不用 `npx playwright`。

## 用法

```
npm run verify -- [run] [全局参数] --at <位置> [这一步的参数] --at <位置> ...
npm run verify -- start [全局参数]        起一间办公室，留着不关
npm run verify -- doctor [--port N]       检查登记的办公室
npm run verify -- stop [--port N | --all] 停掉登记的办公室，删它的临时目录
npm run verify -- places                  列出 --at 认的位置
npm run verify -- main-pane <状态> [--port N]   改模拟主对话窗格的 herdr 状态
npm run verify -- close-pane <窗格名> [--port N]   关掉一个模拟窗格，像在 herdr 里关掉它；窗格名写「主对话」关掉主对话
npm run verify -- merge <编号>[:<分支>] [--port N]   模拟的 gh 报告这个 PR 合并了，2 秒内办公室庆祝
npm run verify -- owl-terminal [全局参数]       检查四层主对话及换层后的连接和输入
npm run verify -- grill open <窗格名> <中文标签> [main|楼层序号] [nofile] [--port N]   开一个追问窗格
npm run verify -- grill focus <窗格名|none> [--port N]   把老板的键盘焦点放进这个追问窗格
npm run verify -- grill spec <窗格名> [--port N]   追问窗格写出 规格.md
```

### 追问窗格

`grill` 只驱动 `start` 起的 herdr 模式办公室。`grill open` 的窗格名里要有 `-grill-`；`main`（默认）把工作目录放在实例自己的主控仓库，坐大厅的会议室，写数字就放在第几个项目楼层的仓库。任务文件夹建在实例临时目录的 `handoffs/` 下，名字是去掉空格的标签，里面写 `任务书.md`；窗格第一次被列出时把它的窗格 id 写进 `窗格ID`，加 `nofile` 就不写，办公室只能按标签找。关掉窗格用 `close-pane <窗格名>`。例子：

```sh
npm run verify -- start --projects 2 --keep
npm run verify -- grill open demo-grill-opus 会议室给追问 1 --port 4770
npm run verify -- grill focus demo-grill-opus --port 4770
npm run verify -- grill spec demo-grill-opus --port 4770
npm run verify -- close-pane demo-grill-opus --port 4770
```

每个 `--at` 开始一步，后面跟着的参数只管这一步。没写 `--at` 时只拍大厅一张。命令最后打印证据目录，失败时退出码是 1。

### 全局参数

写在第一个 `--at` 前面。

| 参数 | 默认 | 作用 |
| --- | --- | --- |
| `--mode herdr\|visitor` | `herdr` | `herdr`：旁观模式，接模拟的 herdr 窗格。`visitor`：访客模式和它的演示数据，进门要填名字 |
| `--workers N` | `6` | herdr 模式的员工人数，另有每层一个工程经理和一个「主对话」窗格 |
| `--projects N` | `1` | herdr 模式的项目楼层数，员工轮流分到各层，楼名是 `demo-project`、`demo-project-2` …… |
| `--features a,b` | `owl` | herdr 模式打开的个人功能：`owl`、`mailbox`、`bossOffice`、`doraemon`、`robot`、`dogPack`、`counselor`、`workBoards`。`workBoards` 在实例临时目录里编几个任务文件夹（`demo-project`、`demo-project-2` 各几张，另有一个没有楼层的「旧项目」）、一份老板问题清单和第一层仓库的部署记录，三块看板按楼层显示它们。国王装扮总是开着，国王就是你。`owl` 和 `counselor` 已实际核对；其余几项传给了页面，服务端那一半有没有接上没有核对 |
| `--client chromium\|desktop` | `chromium` | `chromium`：无头 Chromium，`--force-device-scale-factor=2`。在 Mac 上默认用 Playwright 的 headless shell：它没有应用也没有窗口，因为完整版 Chromium 的无头模式在 macOS 上曾把鼠标指针拽到另一块屏幕。其他系统默认用完整版 Chromium。环境变量 `VERIFY_OFFICE_HEADLESS_SHELL=1` 或 `0` 可以强制选其中一种。WebGL 照样走 Metal，清单的 `webgl` 可以核对。`desktop`：`desktop/` 的开发版客户端，见下面「桌面客户端」 |
| `--size 宽x高` | `1440x900` | 窗口大小（CSS 像素），截图是它的两倍 |
| `--waiting-first jev\|词:把握` | 无 | herdr 模式打开「先回谁」（[先回谁](先回谁.md)）。`词:把握` 不调接口，替模型回答：选名字或任务里带这个词的举手员工，把握按给的数，例如 `登录:0.95`，日志写明是模拟回答。`jev` 调真的接口，密钥由环境变量 `AGENT_OFFICE_PET_JEV_KEY_COMMAND` 里的命令打印，和正式办公室一样。默认的员工里每 5 位有 1 位举手，`--workers 13` 有 3 位 |
| `--titles a,b,c` | 无 | herdr 模式员工窗格的标题，按 `a01`、`a02` 的顺序，也就是员工头顶的任务；没给到的员工用 `任务 a01` 这样的标题 |
| `--merged 文件` | 无 | herdr 模式：模拟的 gh 从一开始就回答这份已合并 PR 列表（JSON 数组，字段同 `gh pr list --json number,title,headRefName,mergedAt,url`，内容是编的）。合并仪式把它当历史，荣誉墙按它统计；分支写成 `feat/a01-xxx` 就记到 a01 名下。之后 `merge` 命令在它上面加一个。见[荣誉墙](荣誉墙.md) |
| `--language zh-CN\|en` | `zh-CN` | 页面语言：浏览器的语言设置，没保存过语言时页面跟着它。只接 `chromium` |
| `--query 参数` | 无 | 打开首页时带上的地址参数，例如 `--query key=value`。只接 `chromium` |
| `--screen 列x行` | `100x30` | herdr 模式每个模拟窗格的列数和行数。窗格里有一段中英文混排和各一行 `W`、`中`，用来看中文是否正好占两格 |
| `--out 目录` | 系统临时目录下的 `verify-office-evidence/<时间>` | 证据目录 |
| `--dispatch-events 文件` | 无 | Herdr 模式只读提供的派发记录副本，为样本中的模拟员工 a01 等在实例临时目录生成登记表和任务文件；可用 `--dispatch-targets` 依次映射真实目标到 a01 等，不改日志行；追加构造行须标明，不改原文件或真实登记表 |
| `--briefings 目录` | 无 | herdr 模式打开投影幕，片源是这个目录（实例里设成 `AGENT_OFFICE_BRIEFING_DIR`，只读） |
| `--pin 文件名` | 无 | 投影幕的置顶片（实例里设成 `AGENT_OFFICE_BRIEFING_PIN`），要和 `--briefings` 一起用 |
| `--port N` | 无 | 驱动 `start` 起的那间，不另起；跑完不关它 |
| `--keep` | 关 | 跑完不关自己起的办公室，用 `stop` 关 |
| `--desktop-anyway` | 关 | 有人正在用电脑也起桌面客户端 |

### 每一步的参数

| 参数 | 作用 |
| --- | --- |
| `--at 位置` | 位置名（见「功能地图」），或坐标 `x,z`、`x,z,y`（米，`y` 为 3 是阁楼） |
| `--floor 楼` | 楼名、楼层号（1 是大厅）。不写时用位置自己的楼层，位置没定楼层就留在当前楼层 |
| `--face 北\|东\|南\|西\|角度` | 改朝向；角度从北顺时针。北是看板那面墙 |
| `--pitch 弧度` | 改镜头俯仰：第一人称时正数往上看（默认 -0.1），第三人称时是镜头从上往下的角度 |
| `--view first\|third` | 第一或第三人称，通过「菜单 → 设置」切换 |
| `--card 名字` | 站到这个员工座位背后，鼠标点他，打开员工卡片 |
| `--menu` | 按 Tab 打开菜单 |
| `--press 键` | 按一个键，可以写多次，按顺序按。键名用 Playwright 的写法：`KeyE`、`Tab`、`Escape`、`Shift+KeyN` |
| `--click x,y` | 在窗口的 CSS 像素坐标点一下 |
| `--wait 秒` | 截图前等多久，默认 1.5 |
| `--every 秒 --for 秒` | 连续截图，当录屏用；只写 `--every` 时拍 5 秒。文件名是实际过去的毫秒数，间隔不严格 |
| `--shot 名字` | 截图文件名，默认 `<步号>-<位置>` |

每一步开始先按 Esc 关掉上一步打开的窗口。

`--floor` 也接受 `天台酒吧`（或 `@roof`）和 `地下城堡`（或 `herdr-castle`）。中英文界面的进门按钮和内置楼层按钮都能识别。城堡没有普通办公室的电梯坐标，离开它时点楼层牌，再点「电梯」和目的楼层；其他楼层仍在电梯口按 E。

### 四层主对话

```sh
npm run verify -- owl-terminal --features owl --out /tmp/owl-terminal-evidence
```

这条命令仅在新起的隔离 herdr 模拟实例运行，不接 `--port`。每层按 Z 呼唤、等信鸮飞到身边后按 E，点终端输入带楼层名的文字和 Enter，确认模拟窗格收到后把回显送回浏览器。最后点天台主对话卡片里的「电梯」，回大厅，检查原窗口保留且没有关闭或重新打开终端，再输入并截图。失败会退出 1 并保存失败画面，清单保存已完成的步骤。

除截图和清单外，它留下 `服务端.log` 和 `终端输入.jsonl`。清单中的 `terminalEvents` 记录实际 WebSocket 输入和帧；输入记录来自模拟接收端。验证办公室的终端输入、跳转和滚动均由模拟实现接收，不调用真实 herdr，不写真实窗格。

## 它怎么动、哪些是真实输入

真实输入：进门后按住 W 走出电梯；坐电梯（站到电梯门口，按 E，点楼层按钮）；切换视角（Tab，设置，选人称）；点员工开卡片；`--menu`、`--press`、`--click`。

调试入口：把国王放到某个位置和摆镜头，用的是页面的 `window.__office.player`，不是走过去。每次用到，日志和清单里都写「定位用了调试入口」。所以位置本身证明不了走路、寻路、碰撞这类改动，那些要另外证明。

数据是模拟的：herdr 模式的窗格、标签页和终端画面都由 `instance.ts` 编出来，不读真实 herdr、任务目录和老板的设置；访客模式用它自带的演示数据。

不读真实密钥：办公室进程的 `HOME` 是它临时目录里的一个空文件夹（`instances.mjs` 的 `instanceEnv`），所以找不到家目录里的 Linear 密钥文件、gh 和 Claude 的登录，在 Mac 上也找不到登录钥匙串。白板因此显示示例卡片，日志写「no Linear key found」。唯一的例外是显式写了 `--waiting-first jev`：打印密钥的那条命令用你自己的 `HOME` 运行，只给「先回谁」用。

## 证据和清理

证据目录里有每一步的截图、失败那一步的 `<步号>-失败.png`，以及 `清单.json`：命令、用的数据、每一步做了什么、截图时提示栏的字、页面错误、清理结果。清单里的 `webgl` 从办公室正在使用的 WebGL 上下文读取 renderer、vendor、版本、实际页面尺寸和像素比，不能只根据启动参数判断是否用了显卡。

`elapsedSeconds` 是本次运行的总秒数，包含起停实例；每一步的同名字段包含换楼层、走位、等画面和截图。每一步的 `captureSeconds` 与 `shots` 一一对应，只统计截图调用到 PNG 写完的秒数，不包含准备场景的时间。原生桌面客户端首次启动也可能需要等待窗口，不能把总耗时当作显卡渲染耗时。

跑完时脚本只停自己登记的那个进程（SIGTERM，5 秒后 SIGKILL），删掉它的临时目录和登记项，再查一次端口。证据目录不在临时目录里，不会被删。日志最后一行写着证据目录在不在。

办公室用 4770 到 4799 之间的空闲端口，不碰 4600、4610、4650。

## 自检

`npm run verify -- doctor` 检查登记表里的一间（`--port` 指定哪一间），全部通过才值得驱动：

- 登记表里有它。
- 实例是我们起的：登记的进程活着，命令行是 `instance.ts` 加它自己的临时目录。
- 端口是我们的：监听这个端口的进程就是登记的进程（Mac 用 `lsof`，Linux 用 `ss`）。
- 首页能打开。
- 页面没有报错：无头 Chromium 进办公室，3 秒内没有页面错误和控制台错误。

`run` 驱动前先跑前四项，不通过就不驱动。

## 例子

关窗格押进地牢：先 `npm run verify -- start`，坐电梯下到地下城堡，再 `npm run verify -- close-pane mgr-1 --port N`。下一次轮询 herdr 不再列出 `mgr-1`，御林铁卫从地牢跑上来，把小议会圆桌边的这位工程经理押下楼梯，关进牢房。只有坐在城堡里的窗格（工程经理）会被当场押走；普通员工在项目楼层，关掉后直接出现在牢房里。关掉的窗格在这间临时办公室里不会再回来。

合并庆祝：先 `npm run verify -- start`，用 `--at 长桌 --floor demo-project --every 0.5 --for 10` 连拍，同时另开一个终端 `npm run verify -- merge 101 --port N`。实例监视的仓库是 `verify/demo-project`，`gh` 换成 `scripts/verify-office/fake-gh.sh`，只回答合并列表，不连 GitHub。分支认不出员工时，锣在仓库所在的项目层响：横幅飞机拖着「已合并 #101 验证用的合并」（英文界面是「Merged #101 …」），全层彩纸雨，员工离座跳舞。

没有主对话：`npm run verify -- close-pane 主对话 --port N` 以后，阁楼栖架空着，站在「信鸮」位置提示栏写「找不到主对话」，按 E 弹出同一句提示。

信鸮送新回复：先 `npm run verify -- start`，再 `npm run verify -- main-pane working --port N`，接着 `main-pane done`，就是主对话做完了一轮，信鸮叼着信飞到国王身边。状态只有 `idle`、`working`、`blocked`、`done`，只改这间临时办公室的模拟窗格。

咨询师：`npm run verify -- --features counselor --at 咨询师 --press KeyE`。也可用 `--features owl,counselor` 同时开启信鸮。Teacher Lu 的开场白逐字显示；在输入框写一句并按 Enter，三个点跳动，约 1.5 秒后回复「我在，慢慢说。」。模拟窗格和会话记录只在验证实例里创建，不读写真实 herdr；正式服务不加载这段固定回复代码。

界面改动，看员工卡片：

```
npm run verify -- --out /tmp/卡片证据 --at 长桌 --card a02 --at 长桌 --card a03
```

动画改动，看电梯门口 4 秒，每 0.25 秒一张：

```
npm run verify -- --at 电梯 --every 0.25 --for 4
```

投影幕，用真实片源目录和置顶片：连拍幕布，按 E 全屏，再按 Esc 退出，最后上阁楼。打开投影幕时，清单里每一步多一个 `projector` 字段，写着片源、`paused`（是否暂停）和播放到第几秒，可以用它证明离开这一层后视频暂停：

```
npm run verify -- --briefings ~/Movies/azir演示 --pin 3D办公室-竖屏-发帖版.mp4 --at 投影幕 --every 3 --for 9 --at 投影幕前 --press KeyE --at 投影幕前 --press Escape --at 阁楼
```

访客视角，大厅和项目楼层：

```
npm run verify -- --mode visitor --at 大厅 --at 长桌 --at 会议室
```

要在同一间办公室里来回试几次，先 `start`，再多次 `run --port`，最后 `stop`：

```
npm run verify -- start --workers 12 --projects 2
npm run verify -- --port 4770 --at 长桌 --floor demo-project-2
npm run verify -- stop --port 4770
```

### 咨询师思考省略号检查

在已安装依赖和 Chromium 的工作树里构建当前页面，再运行检查。证据目录必须不存在，脚本拒绝覆盖旧证据。

```sh
npm run build:client
node --import tsx scripts/verify-office/counselor-dots.mjs --out /tmp/咨询师思考点证据
```

脚本独立启动一次性办公室，复用进门、定位和按键流程。咨询师座位前的位置和镜头使用调试入口，按 E、输入和 Enter 使用真实页面输入。咨询师会话使用 `counselor.ts` 的模拟数据，约 1.5 秒后回复「我在，慢慢说。」，不连接真实 Teacher Lu 窗格。

预期证据按顺序显示：

1. `01-咨询师入口.png`：咨询师座位前的画面。
2. `02-开场白.png`：按 E 后显示 Teacher Lu 的开场白，省略号隐藏。
3. `03-空白输入未发送.png`：空白输入被拒绝，开场白保留，没有发送请求或思考省略号。
4. `04-思考点第一帧.png`、`05-思考点第二帧.png`：发送一句话后显示三个点，回复文字尚未出现。
5. `06-回复完成.png`：完整回复出现，三个点消失。

`清单.json` 记录发送接口状态、截图路径、实际像素比和 WebGL renderer、多帧中每个点的位移与透明度，以及浏览器和实例的清理结果。脚本要求每个点在至少 500 毫秒的采样中上下移动超过 0.5 像素。检查的是当前渲染结果，不仅是样式中声明了动画。动画检查显式使用 `prefers-reduced-motion: no-preference`。

全部断言及清理成功时输出 `PASS`，退出码为 0。失败输出 `FAIL`，退出码为 1，并尽量保存 `失败时画面.png`。若机器太慢，截图期间回复已经出现，检查也会失败；保留证据后在空闲机器上重跑，不把未拍到的等待画面判为通过。每次只清理自己启动的浏览器和实例。

要验证检查器确实能发现静止的点，使用另一个新目录运行：

```sh
node --import tsx scripts/verify-office/counselor-dots.mjs --freeze-dots --out /tmp/咨询师静止点失败证据
```

这条命令只在验证页面注入禁用省略号动画的样式，清单标明此项模拟。预期在「三个点分别发生了可测量的上下移动」处失败，输出 `FAIL`、退出码为 1，并完成清理。这不是生产失败的证据。

2026-10-05 在提交 `cfb8d4b1` 上用 macOS 的 2 倍像素 Chromium 实际运行：成功路径输出 `PASS`，发送接口返回 HTTP 200，13 帧约 573 毫秒中三个点的移动范围分别为 7.95、7.80、5.49 像素，完整回复出现后省略号消失。空白输入没有发送请求。`--freeze-dots` 运行中三个点的移动范围均为 0，在移动断言处按预期输出 `FAIL`。两次运行均无页面错误，浏览器关闭、实例进程退出、端口释放和临时目录删除均已回读确认；实际 renderer 为 Apple M4 Max 的 Metal。截图已逐张检查，这仍不替代 Air 的人工桌面验收。

## 员工卡片的派活判断

专用检查可用未改行内容的真实样本副本，通过 `--dispatch-targets` 把目标映射到模拟员工 a01 到 a05，分别显示普通、改派、拿不准 0.56、拿不准 0.57 和无判断派发；全楼摘要还核对拿不准 0.48 的经理结果。样本里的第 41 行派发关联第 32、39 行判断，第 67 行派发关联第 65 行判断，均按 10 分钟内同一 task_id 的第一条派发关联。不提供目标映射时仍可用 a01 到 a04 的构造副本验证四种场景，构造行需另行标明。映射模式不会追加记录，只需另加一条明确标记的拿不准判断且完全没有后续派发，验证摘要仍等待派发。旧的 a01 到 a04 模式会追加两条构造行验证实时更新，文件必须为可丢弃的副本。

```sh
npm run verify -- dispatch-judgement --dispatch-events /tmp/派发记录副本.jsonl \
  --dispatch-targets native-rebase-codex,proplan-dev-codex,wslbuild-codex,rulesdedup-codex,codex-args-sol \
  --out /tmp/派活判断证据
```

映射模式保存五张卡片、四个判断全文和 ✕ 关窗后的卡片（旧模式另外保存追加后的概率画面）；断言 Esc 和 ✕ 都回到原来的同一张卡片。`服务端派发响应.json` 是真实办公室发给页面的字段；`派活判断验证.json` 列出检查结果和追加构造行的行号。模拟的是员工、终端和派发内容，位置用调试入口设置，按钮点击和按键是实际浏览器输入；不读取真实 herdr，不调用模型。底层截图和清理规则与其他 verify 命令一致。

## 功能地图

`npm run verify -- places` 打印同样的内容。

| 位置 | 怎么到 | 看到什么算对 |
| --- | --- | --- |
| `大厅` | 坐电梯到大厅，站在出电梯往南几步，朝西北 | 左上角楼层牌写「大厅」；北墙四块看板（议题、任务队列、PR、白板）；大厅不坐员工，中间没有长桌 |
| `长桌` | 坐电梯到人最多的楼层，站在长桌东头外三米半，朝西 | 一张长桌，工程经理坐东头主位，配高背转椅和显示器，员工坐满两边，没有空椅子。有人在等回复时头顶亮红灯，顶上有横幅。这个机位在长桌中轴线上，主位的经理被国王（第三人称）或桌上的显示器（第一人称）挡住；要拍主位，换到长桌侧面，6 位员工加 1 位经理时，例如 `--at -3,1.5 --face 315 --view first --pitch -0.2` |
| `阁楼` | 留在当前楼层，站在阁楼西北角，第一人称朝东南 | 老板桌、老板椅、桌上的显示器，东面落地窗，会客区沙发；开了 `owl` 时东窗边有信鸮栖架 |
| `会议室` | 留在当前楼层，站在会议室门里，第一人称朝会议桌 | 玻璃房里一张会议桌五把椅子，南墙的白板写「会议室 空闲」；用 `grill open` 开了追问窗格后写它的标签，窗格坐在桌边 |
| `投影幕` | 留在当前楼层，站在会议室长桌西头外面，第一人称隔着长桌朝东墙 | 幕布上静音循环播放片源，竖屏片居中、两侧深色留边。只在给了 `--briefings` 时有 |
| `投影幕前` | 留在当前楼层，站在长桌东头和幕布之间，第一人称朝幕布 | 提示栏写「投影幕 E 全屏观看，带声音」；`--press KeyE` 全屏播放 |
| `派活机` | 留在当前楼层，站在派活机的位置正前方两米半 | 派活机默认不摆，这里是空地；打开 `DISPATCHER_MACHINE` 后是老虎机的转轮和屏幕，开了 `mailbox` 时左侧有信箱 |
| `信鸮` | 留在当前楼层，站在阁楼东窗边栖架前两米，第一人称 | 栖架上的猫头鹰，提示栏写「信鸮 在栖架 E 终端」；按 E 打开主对话的卡片。栖架空着说明没认出主对话窗格。只在 herdr 模式加 `owl` 时有 |
| `咨询师` | 坐电梯到大厅，站在咨询师座位前，第一人称朝向她 | 开了 `counselor` 时有 Teacher Lu 和「E 聊天」提示；按 E 打开对话框，输入一句后收到验证实例的固定回复 |
| `更衣室` | 坐电梯到大厅，站在西侧更衣室门外一米，第三人称朝西看进门 | 门上「更衣室」木牌，门里的圆地毯、试衣间的红帘子和落地镜。大厅不摆长桌时才有更衣室 |
| `更衣室镜子` | 坐电梯到大厅，站在试衣间里，第一人称对着落地镜 | 镜子里是自己，提示栏写「更衣室 E 换造型」；`--press KeyE` 打开换造型窗口 |
| `扭蛋角` | 坐电梯到大厅，站在西墙扭蛋机东边三米，第三人称朝西 | 扭蛋机、金币罐背靠西墙中间那扇窗并排朝东，扭蛋机在北 |
| `扭蛋机` | 坐电梯到大厅，站在扭蛋机前，第一人称对着它 | 提示栏写「扭蛋机」和抽一次，金币不够时写还差几枚；`--press KeyE` 金币不够时翻盖抖一下。先用 `merge` 合并十次再按 E 就抽一次 |
| `致谢墙` | 坐电梯到大厅，站在东墙致谢墙前，第一人称 | 东墙上一块竖板，列着 agent-office、herdr、three.js 等上游项目；提示栏写「致谢墙 E 查看」 |
| `荣誉墙` | 坐电梯到大厅，站在东墙北段荣誉墙前四米，第一人称朝东 | 标题带写全楼已合并多少个；三块里程碑牌，够数的金框亮着写达成日期，不够的暗着写还差多少；搁板上每周第一名的奖杯，下面铜牌写任务名和个数，本周的奖杯上挂红带子「本周」。服务看板不在大厅 |
| `荣誉墙前` | 坐电梯到大厅，站在荣誉墙的按 E 站位，第一人称朝东 | 提示栏写「荣誉墙 E 本周排行」；`--press KeyE` 打开本周排行、全楼里程碑和往周奖杯的窗口 |
| `铜锣` | 留在当前楼层，北墙电梯右侧铜锣前三米 | 合并铜锣牌子、按 E 敲锣提示，以及敲锣后的庆祝 |
| `电梯` | 留在当前楼层，站在电梯门口外两米半 | 电梯门和楼层牌；提示栏写「电梯 E 选择楼层」 |

## 在 Windows（WSL）上跑

Windows 机器的 WSL（Ubuntu 24.04）能跑 `chromium` 客户端，不能跑桌面客户端。那里没有 `testq`、`buildq`，`npm` 可能不在非交互 shell 的 PATH 里，所以下面都用 `node` 直接跑。使用自己的 Node 运行时前，把它的 `bin` 加进 PATH；本机验证使用 Node 26.10.0。

1. 在同名工作树里接好依赖：`ln -s ~/projects/agent-office/node_modules node_modules`。
2. 构建页面：`node node_modules/vite/bin/vite.js build`，或者在有 `npm` 的 shell 里 `npm run build:client`。
3. 装 Chromium：`node node_modules/playwright-core/cli.js install chromium`。
4. 没有 sudo 时，补 Chromium 缺的系统库和中文字体，全部放在自己的目录里，不改系统：

   ```
   D=~/.local/share/verify-office-libs; mkdir -p $D/debs && cd $D/debs
   apt-get download libnspr4 libnss3 libasound2t64 fonts-noto-cjk
   for f in libnspr4*.deb libnss3*.deb libasound2t64*.deb; do dpkg-deb -x $f $D/root; done
   dpkg-deb -x fonts-noto-cjk_*.deb $D/fonts-root
   mkdir -p ~/.local/share/fonts && ln -sfn $D/fonts-root/usr/share/fonts/opentype/noto ~/.local/share/fonts/noto-cjk && fc-cache -f ~/.local/share/fonts
   ```

   脚本在 Linux 上看到 `~/.local/share/verify-office-libs/root/usr/lib/x86_64-linux-gnu` 就把它加进 Chromium 的 `LD_LIBRARY_PATH`。不装字体时截图里的中文是方块。有 sudo 时改用 `sudo node node_modules/playwright-core/cli.js install-deps chromium` 和 `sudo apt install fonts-noto-cjk`。
5. 运行：`node --import tsx scripts/verify-office.mjs --at 长桌 --card a02`。

Linux 默认使用 SwiftShader 软件渲染，Mac 默认使用 Metal；实际结果以清单里的 `webgl.renderer` 为准。临时办公室保留调用进程的 `LD_LIBRARY_PATH`，以便自己的 Node 运行时能找到 `libatomic` 等库；真实办公室的 `AGENT_OFFICE_*` 设置仍不会传给临时实例。

WSL 可用于入口检查，可读性测量和最终画面验收在 Studio 上重跑，不能把两边的测量结果直接互认。

2026-10-04 在 RTX 5070 Ti Laptop 的 WSL 上，用提交 `7baa8d8` 的页面验证了大厅、长桌、会议室。三个场景均为 `1440×813` CSS 像素、2 倍像素比，与同提交 Studio 的 PNG 尺寸一致；`--size 1440x900` 设置的是浏览器窗口，实际页面高度应从清单读取。软件渲染的三步合计约 52 秒（包含起停实例），不能据此推算其他机器的耗时。

这次未证明 Chromium 使用了 RTX。虽然 `/dev/dxg`、Mesa 的 `d3d12_dri.so` 和 NVIDIA 驱动存在，当前 WSLg 显示服务反复退出：设置 `DISPLAY=:0` 后 WebGL 探测超时。没有 X 显示时，`--use-gl=angle --use-angle=gl` 和 `gles` 回退 SwiftShader，`vulkan` 使用 llvmpipe；设置 `GALLIUM_DRIVER=d3d12`、`EGL_PLATFORM=surfaceless`、`MESA_D3D12_DEFAULT_ADAPTER_NAME=NVIDIA` 后，`gl-egl` 和 `gles-egl` 的 GPU 进程退出，无法创建 WebGL 2 上下文。因此默认参数保持软件渲染，避免把未经验证的硬件参数自动应用到 Linux。未修改系统设置，也未重启 WSLg。

## 桌面客户端

`--client desktop` 起 `desktop/` 的开发版（先在 `desktop/` 里 `npm ci` 装好 Electron），连到这次起的办公室端口。它用自己的数据目录（`--user-data-dir`，跑完删掉）和一个不存在的配置文件，所以不读老板客户端的设置，也不和老板正在开的客户端抢单实例锁。

它的窗口会出现在屏幕上，所以只在 Mac 上、而且这台电脑空闲一分钟以上时才起；有人在用就拒绝，并说明加 `--desktop-anyway` 可以强行跑。截图走客户端自己的页面，和 Chromium 的一样是 2 倍像素。

## 哪些够不到

脚本现在做不到下面这些，要在 Air 上用 Computer Use 或者人来走：

- 真实走路和寻路：位置是调试入口放过去的，证明不了走路、碰撞、楼梯、跳跃、坐下起身的手感。
- 用鼠标移动转镜头：镜头角度由调试入口摆，没有拖动和指针锁定下的鼠标移动。
- 按住和拖动：没有长按（按住 V 说话、按住某键蓄力），没有按住修饰键拖动（框选、拖窗口、拖终端分隔条），没有滚轮。`--press Shift+KeyN` 这种一次按下的组合键可以。
- 桌面客户端的原生部分：系统菜单栏（视图 → 第一视角、俯视办公室、刷新）、全屏、窗口记忆和多显示器、Dock、断线时的等待页、系统通知。客户端页面里面的东西够得到。
- 俯视页 `?overview` 和 2D 页 `/lite`：脚本只开首页的 3D 办公室。
- 楼层菜单（左上角楼层牌点开的列表）：坐电梯用的是电梯里的楼层按钮，楼层菜单要用 `--click` 自己点。
- 运行中改员工状态：模拟窗格的人数和状态起的时候就定了，看不到换座、举手放下、新员工从电梯走进来的过程（`tests/browser/long-desk.mjs` 改名单文件的做法可以）。
- 多人：只有一个页面，看不到别人走动、聊天和语音。
- 声音、麦克风、屏幕共享、剪贴板粘贴图片、拖放文件。
- 真实 herdr 和真实终端输入：打字只到验证实例的模拟接收端，可回显并记录，但不会到任何真实窗格。

## Studio 上重跑可读性

`tests/browser/readability.mjs` 在 macOS 上显式使用 Metal，结果中的 `gpu` 应含 `Apple` 和 `Metal`，`dpr` 应为 2。标准和三个窗口尺寸保持不变，`--floor` 指定要测的楼层或区域。每条结果记录楼层、角色与相机位置，避免用电梯内或错误楼层的图作证。

主干的访客权限也作用于隔离办公室。普通办公室的书架和员工卡片验收需要登录。`fake-herdr-office.ts` 可用 `FAKE_OFFICE_SESSION_FILE` 指定一个私有临时文件，通过真实的一次性 `/api/link` 入口领取测试会话；浏览器验收设置 `REVIEW_SESSION_FILE` 和 `REVIEW_SESSION_PORT`，仅把它用于对应的本机隔离端口。文件含临时凭据，不应放进证据或仓库，关闭实例后删除。启动模拟服务时只保留 PATH、HOME、TMPDIR 和 LANG，避免带入真实 herdr、个人功能和外部服务配置。

访客演示不接收这个测试会话。当前主干未授权访客员工卡片，并过滤访客员工的问题正文；检查器会把卡片记为入口阻塞，横幅验收会保存问题缺失的截图和结果，不能记成通过。需要由负责访客规则的任务解决后再补验。

宠物和场景角色的字号与避让由 `features/ambient-labels` 单独注册，沿用第 6 到 10 条的处理，员工的固定锚点与距离分级仍由 `features/label-layout` 负责。

## 大厅布局与铜锣庆祝

在当前工作树构建页面后，运行 `npm run verify -- lobby-layout --out <新证据目录>`。
脚本只起自己的隔离模拟实例，拍大厅俯视图和北墙铜锣近景，在有员工的项目楼层真实按 E，记录服务端敲锣广播、员工走位、跳舞和回座位的连续截图。
大厅及两个项目楼层分别真实按住 W 穿过原通道位置，检查不掉层、站在地面、没有旧交互或提示。
俯视镜头只在验证页面摆放，并临时隐藏遮挡的上层建筑，不修改生产镜头。起点仍由调试入口定位。
`--baseline` 只拍相同镜头的改前俯视图，应在改前构建上运行；证据目录必须不存在。
清单记录实际 2 倍像素比、WebGL renderer、错误和实例清理。WSL 的软件渲染证据不替代 Studio 的最终画面验收，也不能证明可听见的声音。

## 城堡决定检查

```sh
npm run build:client
npm run verify -- castle-decide --out /tmp/城堡决定证据
npm run verify -- castle-decide --language en --out /tmp/城堡决定英文证据
```

命令只启动自己的 herdr 模拟实例，不接 `--port`。临时任务目录、问题清单和决定记录都创建在实例的临时目录中；临时老板会话通过正常的一次性登录入口领取，清理时删除，不写进证据。模拟工程经理收到终端 Enter 后进入工作状态，用来检查举手回复后离队。

检查覆盖：国王之手标签、按 E 打开员工终端并回复、决定卡片、推荐项顺序、自填纯文本、不填内容确认、记录追加与来源逐字节不变、小人实际移动及队伍前移、✕ 与 Esc 关闭后恢复鼠标视角、匿名旁观卡片只读（真实 WebSocket 读取请求）、伪造旁观决定不改记录，以及独立访客页面没有决定入口。现有访客规则禁止进入地下城堡，因此访客截图证明入口被拒，不能当作访客在城堡内看见队伍的证明。

截图为实际 2 倍像素比，清单记录 WebGL 渲染器和多帧人物位置。WSL 默认 SwiftShader；定位和朝向使用调试入口，按 E、点选项、输入和关闭都是真实页面输入，不能证明真实走路或 Studio 的显示效果。失败截图和清单保留，重跑必须换新证据目录。
