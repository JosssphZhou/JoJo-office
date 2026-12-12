<h1 align="center">JoJo-office</h1>
<p align="center">A 3D office where you and your friends can see your coding agents at work.</p>

<p align="center">
  <a href="https://josssphzhou.github.io/JoJo-office/#en-team"><img src="docs/media/hero.webp" width="100%" alt="Mia visits the King in the office guard’s uniform. The orange checkout agent asks a question and the green QA agent replies."></a>
</p>

<p align="center">
  <a href="https://josssphzhou.github.io/JoJo-office/#en-team"><strong>▶ Teamwork (23s, simulated A2A)</strong></a> &nbsp; / &nbsp;
  <a href="https://josssphzhou.github.io/JoJo-office/#en">Office tour (24s)</a> &nbsp; / &nbsp;
  <a href="README.zh-CN.md">简体中文</a>
</p>

<h3 align="center">Copy this prompt into your coding agent</h3>

```text
Install JoJo-office from https://github.com/JosssphZhou/JoJo-office in my current Herdr session and open my office.
```

<p align="center">
  <sub>Requires Herdr 0.9.0+, Node.js 22.12+, npm and Git on macOS, Linux or WSL. <a href="#take-a-tour">Try it without Herdr</a>.</sub>
</p>

<p align="center">
  <a href="https://github.com/JosssphZhou/JoJo-office/stargazers"><img src="https://img.shields.io/github/stars/JosssphZhou/JoJo-office" alt="GitHub stars"></a>
  <a href="https://github.com/JosssphZhou/JoJo-office/releases"><img src="https://img.shields.io/github/v/release/JosssphZhou/JoJo-office" alt="Latest release"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-blue" alt="MIT license"></a>
</p>

## What is JoJo-office?

JoJo-office turns a running [Herdr](https://herdr.dev) session into a building you can walk through. Each repository gets a floor. Agents working in different Git worktrees of the same repository sit at one table. Close the office and they keep working in their original panes.

**Someone needs an answer?** Press <kbd>N</kbd> to find a raised hand, click the agent and reply right in its terminal.

[![An agent raises a hand, gets an answer in its terminal and resumes work](docs/media/preview.gif)](https://josssphzhou.github.io/JoJo-office/#en)

## Why share an office?

**“What happens if I click Pay twice?”** In the [teamwork demo](https://josssphzhou.github.io/JoJo-office/#en-team), Mia wears the guard’s uniform on a visit to the King’s office. She opens the orange checkout agent’s screen. The King follows her back to her office to watch the green QA agent run the test and send back the result. **Two clicks, one order.**

- **Visit the same floor.** Meet by a desk, wave or use room chat to point out the problem.
- **Choose what to share.** A friend can request read-only access to live agent status and terminal output. You can revoke it from the members panel. To see their work, visit their room and ask them to grant access too.
- **Keep the keyboard local.** Friends can watch a terminal. Only you type into your local pane through this connection.

The recording uses two private rooms and sample agents. A demo script relays the question and answer through room chat. **Cross-office A2A is simulated.** The plugin does not automatically route tasks between offices.

[Set up a private room](docs/visiting.md) / [Download the demo](https://github.com/JosssphZhou/JoJo-office/releases/download/v0.1.0/JoJo-office-team-en.mp4) / [Watch the King visit the palace and dungeon](https://josssphzhou.github.io/JoJo-office/#zh)

## How to use JoJo-office

### Install

In a shell inside the Herdr session you want to see, run these commands and review the installation prompt.

```sh
herdr plugin install JosssphZhou/JoJo-office
herdr plugin action invoke JoJo-office.open
```

Open [your office](http://127.0.0.1:4650/?overview) and pick a repository under **Floors**. Look under **Other** for unnamed agents or panes outside a Git repository.

> **Your keyboard is live.** When the terminal has focus, even <kbd>Esc</kbd> goes to the original pane. Use **✕** to return to the room. Keep the local URL private.

[Settings](docs/install-for-agents.md#settings) / [Missing an agent?](docs/install-for-agents.md#troubleshooting) / [Update or remove](docs/install-for-agents.md#stop-update-or-remove)

### Take a tour

With Git, Node.js and npm you can explore an office full of sample agents. Visitor mode never opens your Herdr panes.

```sh
git clone https://github.com/JosssphZhou/JoJo-office.git
cd JoJo-office
npm ci
npm run visitor
```

Open the [visitor entrance](http://127.0.0.1:4720/), pick a character and take the elevator. Walk with <kbd>W</kbd> <kbd>A</kbd> <kbd>S</kbd> <kbd>D</kbd> and press <kbd>E</kbd> to interact. Stop the tour with <kbd>Ctrl</kbd> + <kbd>C</kbd> in the shell.

### Invite a friend

With a [private room connected](docs/visiting.md), open **Room members**, choose **Friend** and click **Invite**. Share the one-time link privately. When your friend selects **Request viewing**, choose **Allow viewing** beside their name. Check your visible terminal output before you approve.

## Community

[Report a bug](https://github.com/JosssphZhou/JoJo-office/issues) / [Contribute](CONTRIBUTING.md) / [Report a security issue](SECURITY.md) / [Releases](https://github.com/JosssphZhou/JoJo-office/releases)

For development, [link a local checkout](docs/install-for-agents.md#run-from-source) or explore [native mode](docs/native.md). The [office map](docs/office-flow.md) and [code layout](docs/code-layout.md) show where features live.

## Credits

Built on Web Dev Cody’s [agent-office](https://github.com/AgentSystemLabs/agent-office), copyright © 2026 AgentSystemLabs. The code is [MIT licensed](LICENSE). See [third-party notices](THIRD_PARTY_NOTICES.md) for asset licenses, including J-Toastie’s [Cat](https://poly.pizza/m/DJ9rpAhrh3), recolored and animated as Kapi under [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/).

<details>
<summary>The ten projects on the lobby wall</summary>

## Acknowledgements

| Project | Made by | What it gave us | License |
| --- | --- | --- | --- |
| [agent-office](https://github.com/AgentSystemLabs/agent-office) | Web Dev Cody | The office and its maps, the space station among them | MIT |
| [herdr](https://herdr.dev) | herdrdev | The terminal multiplexer the office runs on | Apache-2.0 |
| [lolPing](https://github.com/darrenprx/lolPing) | darrenprx | The ping wheel's code | MIT |
| [Kenney](https://kenney.nl/assets/furniture-kit) | Kenney | Furniture and assets | CC0 1.0 |
| [Lucide](https://lucide.dev) | Lucide Contributors | Interface icons | ISC |
| [Feather](https://feathericons.com) | Cole Bemis | The icons Lucide grew from | MIT |
| [Fredoka](https://github.com/hafontia/Fredoka-One) | Milena Brandão, Ben Nathan | The rounded Latin font | OFL 1.1 |
| [three.js](https://threejs.org) | mrdoob | The 3D engine | MIT |
| [xterm.js](https://xtermjs.org) | xterm.js authors | Terminals in the browser | MIT |
| [Excalidraw](https://excalidraw.com) | Excalidraw | Whiteboard drawing | MIT |

</details>

<details>
<summary>大厅致谢墙上的十个项目</summary>

## 致谢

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
