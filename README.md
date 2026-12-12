<p align="center">
  <strong>JoJo-office</strong> &nbsp;&nbsp; A 3D office for <a href="https://herdr.dev">Herdr</a>
  &nbsp;&nbsp;&nbsp; <a href="README.zh-CN.md">简体中文</a>
</p>

[![JoJo-office with ten coding agents at a long table, one hand raised. Play the 24-second demo.](docs/media/cover.jpg)](https://josssphzhou.github.io/JoJo-office/)

<p align="center">
  <a href="https://josssphzhou.github.io/JoJo-office/"><strong>▶ Watch the demo</strong></a>
  &nbsp;&nbsp;&nbsp;&nbsp; <a href="#install">Install</a>
  &nbsp;&nbsp;&nbsp;&nbsp; <a href="#take-a-tour">Try with sample agents</a>
  &nbsp;&nbsp;&nbsp;&nbsp; <a href="docs/install-for-agents.md">Setup guide</a>
</p>

**Which agent is waiting for you?** Look for the red hand. Click the desk, read the last few lines and answer in the same terminal where the agent is working.

JoJo-office turns the agents already running in your Herdr session into a walkable office. Each repository gets a floor. Its Git worktrees share the table. Closing the office leaves your agents running.

## Install

Use **Node.js 22.12+**, npm, Git and [Herdr 0.9.0+](https://herdr.dev) on macOS, Linux or WSL. Run these commands inside the Herdr session you want to see.

```sh
herdr plugin install JosssphZhou/JoJo-office
herdr plugin action invoke JoJo-office.open
```

Herdr builds the plugin and opens [your office](http://127.0.0.1:4650/?overview). Choose **Floors** at the top left, then your project. The ground floor is a shared lounge. Unnamed agents and agents outside Git repositories sit on **Other**.

> **Your keyboard is live.** Text and keys, including Esc, go to the original pane when the terminal has focus. Click **✕** to return to the room. Keep the local office URL private.

[Change the port](docs/install-for-agents.md#settings) &nbsp; / &nbsp; [Find a missing agent](docs/install-for-agents.md#troubleshooting) &nbsp; / &nbsp; [Update or remove](docs/install-for-agents.md#stop-update-or-remove)

## A hand goes up

[![Opening the Images agent’s terminal, answering its question and watching it resume work](docs/media/preview.gif)](https://josssphzhou.github.io/JoJo-office/)

The recording uses a staged project and sample terminal responses. [English MP4](docs/media/demo.mp4) &nbsp; / &nbsp; [中文 MP4](docs/media/demo-zh.mp4)

| In the office | How to get there |
| --- | --- |
| Find the next person waiting | Press <kbd>N</kbd> when a hand goes up. |
| Read a terminal | Click an agent. Check the pane name before typing. |
| Walk over to a board | Move with <kbd>W</kbd> <kbd>A</kbd> <kbd>S</kbd> <kbd>D</kbd> and press <kbd>E</kbd> to interact. |
| See the whole table | Drag to orbit and scroll to zoom in third person. |
| Celebrate a merge | Watch a repository with [the GitHub CLI integration](docs/install-for-agents.md#settings) or walk up to the gong. |

## Take a tour

You can explore with sample employees using just Git, Node.js and npm. Visitor mode has no access to your Herdr panes.

```sh
git clone https://github.com/JosssphZhou/JoJo-office.git
cd JoJo-office
npm ci
npm run visitor
```

Open [the visitor entrance](http://127.0.0.1:4720/), choose a character and ride the elevator. Press <kbd>Ctrl</kbd> + <kbd>C</kbd> in the shell to stop the tour.

## Make it yours

- **Already cloned it?** Run `npm start -- --port 4650` inside Herdr or [link the checkout as a plugin](docs/install-for-agents.md#run-from-source).
- **Connect your work.** [Plugin settings](docs/install-for-agents.md#settings) cover custom floor names, GitHub merge alerts and optional model calls. Set `AGENT_OFFICE_LINEAR=1` to enable Linear credential lookup.
- **Launch agents from the office.** [Native mode](docs/native.md) manages its own projects, agents and accounts.
- **Build a feature.** Start with [contributing](CONTRIBUTING.md), [the code layout](docs/code-layout.md) and [the office map](docs/office-flow.md).

## Credits

Built on Web Dev Cody’s [agent-office](https://github.com/AgentSystemLabs/agent-office), copyright © 2026 AgentSystemLabs. The code is [MIT licensed](LICENSE). Models, fonts, icons and recordings have [their own credits and terms](THIRD_PARTY_NOTICES.md), including J-Toastie’s [Cat](https://poly.pizza/m/DJ9rpAhrh3), recolored and animated as Kapi under [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/).

[Report a bug](https://github.com/JosssphZhou/JoJo-office/issues) &nbsp; / &nbsp; [Security](SECURITY.md) &nbsp; / &nbsp; [Releases](https://github.com/JosssphZhou/JoJo-office/releases)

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
