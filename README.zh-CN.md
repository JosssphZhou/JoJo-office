<h1 align="center">JoJo-office</h1>
<p align="center">一间能和朋友串门、一起看编程助手工作的 3D 办公室。</p>

<p align="center">
  <a href="https://josssphzhou.github.io/JoJo-office/#zh-team"><img src="docs/media/hero-zh.webp" width="100%" alt="小夏穿着保安制服来找国王。橙色的结账助手发问，绿色的测试助手验证双击付款只会下一单。"></a>
</p>

<p align="center">
  <a href="https://josssphzhou.github.io/JoJo-office/#zh-team"><strong>▶ 双人协作（23 秒，A2A 模拟）</strong></a> &nbsp; / &nbsp;
  <a href="https://josssphzhou.github.io/JoJo-office/#zh">国王篇（52 秒）</a> &nbsp; / &nbsp;
  <a href="https://github.com/JosssphZhou/JoJo-office/releases/download/v0.1.0/JoJo-office-full-zh.mp4">下载完整版（75 秒）</a> &nbsp; / &nbsp;
  <a href="README.md">English</a>
</p>

<h3 align="center">复制这句话，发给你的编程助手</h3>

```text
请从 https://github.com/JosssphZhou/JoJo-office 安装 JoJo-office，并在我当前的 Herdr 会话中打开办公室。
```

<p align="center">
  <sub>需要 Herdr 0.9.0+、Node.js 22.12+、npm 和 Git，支持 macOS、Linux 和 WSL。没有 Herdr 也可以<a href="#先逛一圈">先逛一圈</a>。</sub>
</p>

<p align="center">
  <a href="https://github.com/JosssphZhou/JoJo-office/stargazers"><img src="https://img.shields.io/github/stars/JosssphZhou/JoJo-office" alt="GitHub 星标"></a>
  <a href="https://github.com/JosssphZhou/JoJo-office/releases"><img src="https://img.shields.io/github/v/release/JosssphZhou/JoJo-office" alt="最新版本"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-blue" alt="MIT 许可证"></a>
</p>

## JoJo-office 是什么

JoJo-office 把你在 [Herdr](https://herdr.dev) 里运行的编程助手放进一栋可以自由走动的办公楼。每个仓库占一层，同一仓库不同 Git 工作树里的助手围坐在一张长桌旁。关掉办公室，助手仍在原来的窗格里工作。

**谁在等你回复？** 按 <kbd>N</kbd> 找到举手的助手，点开工位，就能在原来的终端里回答它。

[![国王点开举手的助手，确认更新素材，助手继续工作](docs/media/desk-zh.webp)](https://josssphzhou.github.io/JoJo-office/#zh)

## 为什么和朋友一起办公

**「双击付款，会下几单？」** 在[双人协作篇](https://josssphzhou.github.io/JoJo-office/#zh-team)里，小夏穿着保安制服来串门，点开国王的电脑。橙色的结账助手请她帮忙测试。国王跟着小夏回到她的办公室，看绿色的测试助手传回答案。**点了两次，只下一单。**

- **在同一层碰面。** 走到出问题的工位，挥手叫朋友过来，在房间里聊几句。
- **决定谁能看。** 朋友申请、你授权，就能只读查看助手的工作状态和终端输出。随时可以撤销。想看朋友的助手，就去对方的房间，请对方授权。
- **各自操作自己的电脑。** 朋友可以看屏幕，不能通过这条连接向你的终端输入命令。

演示使用两间独立的私人办公室和示例助手。**跨办公室的 A2A 通信由脚本模拟**，问题和答复通过房间聊天传递。当前插件没有自动跨办公室派发任务的功能。

[搭建私人房间](docs/visiting.md#朋友互访) / [下载协作篇](https://github.com/JosssphZhou/JoJo-office/releases/download/v0.1.0/JoJo-office-team-zh.mp4)

在[国王篇](https://josssphzhou.github.io/JoJo-office/#zh)里，你还会见到代表主控的雪鸮。回复完举手的助手，敲锣庆祝合并，去地下宫殿和地牢巡视一圈，最后接杯咖啡，到阳台看日落。

## 怎么用

### 安装

在运行助手的 Herdr 会话里打开一个终端，执行以下命令，按提示确认安装。

```sh
herdr plugin install JosssphZhou/JoJo-office
herdr plugin action invoke JoJo-office.open
```

打开[你的办公室](http://127.0.0.1:4650/?overview)，点左上角的「楼层」选择项目。未命名的助手和工作目录不在 Git 仓库里的助手坐在「其他」层。

> **终端里的输入会直接发到原窗格。** 终端获得焦点时，<kbd>Esc</kbd> 也会发过去。点右上角的 **✕** 回到办公室。请勿公开本机办公室的地址。

[插件设置](docs/install-for-agents.md#插件设置) / [找不到助手](docs/install-for-agents.md#常见问题) / [更新或移除](docs/install-for-agents.md#停止更新和移除)

### 先逛一圈

只需 Git、Node.js 和 npm，就可以体验示例办公室。访客模式使用虚构员工，无法读取你的 Herdr 窗格。

```sh
git clone https://github.com/JosssphZhou/JoJo-office.git
cd JoJo-office
npm ci
npm run visitor
```

打开[访客入口](http://127.0.0.1:4720/)，选个角色，坐电梯上楼。用 <kbd>W</kbd> <kbd>A</kbd> <kbd>S</kbd> <kbd>D</kbd> 走动，按 <kbd>E</kbd> 互动。在启动服务的终端按 <kbd>Ctrl</kbd> + <kbd>C</kbd> 结束体验。

### 邀请朋友

[连好私人房间](docs/visiting.md#朋友互访)后，打开「成员」，选「朋友」，点「邀请」，私下把一次性链接发给朋友。对方点「申请」后，先检查终端有没有不想分享的内容，再点名字旁的「授权」。

## 社区

[反馈问题](https://github.com/JosssphZhou/JoJo-office/issues) / [参与开发](CONTRIBUTING.md) / [报告安全问题](SECURITY.md) / [下载版本](https://github.com/JosssphZhou/JoJo-office/releases)

开发者可以[链接本地源码](docs/install-for-agents.md#从源码运行)，也可以试试[原生模式](docs/native.md)。新增功能前可先读[办公室地图](docs/office-flow.md)和[代码布局](docs/code-layout.md)。

## 致谢

JoJo-office 基于 Web Dev Cody 的 [agent-office](https://github.com/AgentSystemLabs/agent-office) 开发，原项目版权归 AgentSystemLabs 所有。代码采用 [MIT 许可证](LICENSE)。模型、字体、图标和录音的来源与许可见[第三方清单](THIRD_PARTY_NOTICES.md)。卡皮改编自 J-Toastie 的 [Cat](https://poly.pizza/m/DJ9rpAhrh3)，重新着色并制作了动作，遵循 [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/)。

<details>
<summary>大厅致谢墙上的十个项目</summary>

| 项目 | 作者 | 给了我们什么 | 许可证 |
| --- | --- | --- | --- |
| [agent-office](https://github.com/AgentSystemLabs/agent-office) | Web Dev Cody | 办公室本体和太空站等地图 | MIT |
| [herdr](https://herdr.dev) | herdrdev | 办公室接的终端多路复用器 | Apache-2.0 |
| [lolPing](https://github.com/darrenprx/lolPing) | darrenprx | 信号轮盘的代码 | MIT |
| [Kenney](https://kenney.nl/assets/furniture-kit) | Kenney | 家具和素材 | CC0 1.0 |
| [Lucide](https://lucide.dev) | Lucide Contributors | 界面图标 | ISC |
| [Feather](https://feathericons.com) | Cole Bemis | Lucide 图标的前身 | MIT |
| [Fredoka](https://github.com/hafontia/Fredoka-One) | Milena Brandão、Ben Nathan | 英文圆体字体 | OFL 1.1 |
| [three.js](https://threejs.org) | mrdoob | 三维引擎 | MIT |
| [xterm.js](https://xtermjs.org) | xterm.js authors | 网页终端 | MIT |
| [Excalidraw](https://excalidraw.com) | Excalidraw | 白板绘图 | MIT |

</details>
