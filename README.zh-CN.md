<p align="center">
  <strong>JoJo-office</strong> &nbsp;&nbsp; <a href="https://herdr.dev">Herdr</a> 的 3D 办公室
  &nbsp;&nbsp;&nbsp; <a href="README.md">English</a>
</p>

[![国王戴着金冠、手持权杖，坐在地下宫殿的王座上。播放 52 秒中文演示。](docs/media/cover-zh.jpg)](https://josssphzhou.github.io/JoJo-office/#zh)

<p align="center">
  <a href="https://josssphzhou.github.io/JoJo-office/#zh"><strong>▶ 看中文演示《国王篇》</strong></a>
  &nbsp;&nbsp;&nbsp;&nbsp; <a href="#安装">安装</a>
  &nbsp;&nbsp;&nbsp;&nbsp; <a href="#先逛一圈">体验示例办公室</a>
  &nbsp;&nbsp;&nbsp;&nbsp; <a href="docs/install-for-agents.md#中文安装指南">配置指南</a>
</p>

**谁在等你回复？** 看看谁举起了红色的小手。点开工位，读完最近几行输出，直接在助手正在使用的终端里回答。

JoJo-office 把 Herdr 会话中正在工作的编程助手放进一间可以走动的办公室。每个仓库占一层，同一个仓库的不同 Git 工作树坐在一起。关掉办公室，助手还会在原来的窗格里继续工作。

## 安装

在 macOS、Linux 或 WSL 中准备好 **Node.js 22.12 及以上版本**、npm、Git 和 [Herdr 0.9.0 及以上版本](https://herdr.dev)。进入正在跑助手的 Herdr 会话，执行下面两条命令。

```sh
herdr plugin install JosssphZhou/JoJo-office
herdr plugin action invoke JoJo-office.open
```

Herdr 构建插件后会打开[你的办公室](http://127.0.0.1:4650/?overview)。点左上角的「楼层」，选择项目。一楼是公共休息区。未命名的助手和工作目录不在 Git 仓库里的助手坐在「其他」层。

> **在终端里输入的内容会直接发到原窗格。** 终端获得焦点时，Esc 也会发过去。点右上角的 **✕** 返回办公室。请勿公开本机办公室的地址。

[更改端口](docs/install-for-agents.md#插件设置) &nbsp; / &nbsp; [找不到员工](docs/install-for-agents.md#常见问题) &nbsp; / &nbsp; [更新或移除](docs/install-for-agents.md#停止更新和移除)

## 有人举手了

[![点开图片优化助手的工位，回答问题，助手继续工作](docs/media/preview.gif)](https://josssphzhou.github.io/JoJo-office/#zh)

演示录自隔离的办公室，项目和终端回复为示例。[中文 MP4](docs/media/demo-zh.mp4) &nbsp; / &nbsp; [English MP4](docs/media/demo.mp4)

| 想做什么 | 操作 |
| --- | --- |
| 找到等你回复的助手 | 有人举手时按 <kbd>N</kbd> |
| 查看终端 | 点击助手，输入前确认窗格名 |
| 走到看板前 | 用 <kbd>W</kbd> <kbd>A</kbd> <kbd>S</kbd> <kbd>D</kbd> 移动，按 <kbd>E</kbd> 互动 |
| 看整张长桌 | 在第三人称视角拖动鼠标转向，用滚轮缩放 |
| 庆祝合并 | [设置 GitHub 仓库](docs/install-for-agents.md#插件设置)接收合并消息，或走到铜锣旁敲锣 |

## 先逛一圈

只装了 Git、Node.js 和 npm 也可以体验。访客演示使用示例员工，无法读取你的 Herdr 窗格。

```sh
git clone https://github.com/JosssphZhou/JoJo-office.git
cd JoJo-office
npm ci
npm run visitor
```

打开[访客入口](http://127.0.0.1:4720/)，选个角色，坐电梯上楼。在启动服务的终端按 <kbd>Ctrl</kbd> + <kbd>C</kbd> 结束演示。

## 接入自己的项目

- **已有源码**的用户可在 Herdr 会话中运行 `npm start -- --port 4650`，也可以[把本地仓库链接成插件](docs/install-for-agents.md#从源码运行)。
- **楼层名称、GitHub 合并提醒和模型调用**见[插件设置](docs/install-for-agents.md#插件设置)。设置 `AGENT_OFFICE_LINEAR=1` 后，办公室才会查找 Linear 凭据。
- **想从办公室启动助手**，请看[原生模式](docs/native.md)的项目、助手和账号管理说明。
- **参与开发**可以从[贡献指南](CONTRIBUTING.md)、[代码布局](docs/code-layout.md)和[办公室地图](docs/office-flow.md)开始。

## 致谢

JoJo-office 基于 Web Dev Cody 的 [agent-office](https://github.com/AgentSystemLabs/agent-office) 开发，原项目版权归 AgentSystemLabs 所有。代码采用 [MIT 许可证](LICENSE)。模型、字体、图标和录音的来源与许可见[第三方清单](THIRD_PARTY_NOTICES.md)。办公室里的卡皮改编自 J-Toastie 的 [Cat](https://poly.pizza/m/DJ9rpAhrh3)，重新着色并制作了动作，遵循 [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/)。

[反馈问题](https://github.com/JosssphZhou/JoJo-office/issues) &nbsp; / &nbsp; [安全报告](SECURITY.md) &nbsp; / &nbsp; [下载版本](https://github.com/JosssphZhou/JoJo-office/releases)
