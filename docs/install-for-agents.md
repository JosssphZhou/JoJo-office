# Install JoJo-office

[中文安装指南](#中文安装指南) | [Plugin settings](#settings) | [Troubleshooting](#troubleshooting)

JoJo-office shows the coding agents already running in your [Herdr](https://herdr.dev) session. It reads their terminal output. **Anything you type into an employee’s terminal goes to the original pane.** The office listens on `127.0.0.1` and needs no local password. Keep this address private. For a tour with sample data, use [visitor mode](#try-the-demo) instead.

## Install the plugin

Use macOS or Linux. On Windows, run Herdr, Git, Node.js and npm together inside WSL. Use **Node.js 22.12 or newer** and **Herdr 0.9.0 or newer** with plugin support. In a shell pane in the Herdr session you want to see, check the tools and server.

```sh
node --version
npm --version
git --version
herdr --version
herdr status
```

If you installed an earlier version under another ID, run `herdr plugin list` to find it. Stop the old office and back up its settings before installing JoJo-office. Use `herdr plugin config-dir JoJo-office` to find the new settings directory.

Install from GitHub. Herdr shows a trust prompt and runs `npm ci`, which builds the office.

```sh
herdr plugin install JosssphZhou/JoJo-office
herdr plugin action invoke JoJo-office.open
```

To skip the trust prompt in an unattended installation, append `--yes` to the install command. To pin a version, append `--ref` followed by a tag or commit.

A new tab runs the server. Your browser opens [the overview](http://127.0.0.1:4650/?overview). If the command returns a log ID, the action may still be running. Look for `succeeded` and the office URL in the log.

```sh
herdr plugin log list --plugin JoJo-office --limit 1
curl -fsS http://127.0.0.1:4650/api/health
```

A healthy office responds with `{"ok":true}`. If you changed the port, use the one in the log.

## Find your first agent

1. Run `herdr agent list` in the same session. If the list is empty, start a coding agent in another Herdr pane.
2. Open **Floors** at the top left. The lobby has no desks for agents. Choose your repository’s floor. Its Git worktrees share that floor. Unnamed agents and agents outside Git repositories are on **Other**.
3. Click an employee. Compare the name and a recent line of output with the pane you expected. Click inside the terminal to type when you want to send input.
4. Click **✕** to return to the office. While the terminal has focus, Esc goes to the pane.

## Run from source

Clone this repository for local development. You can also use an existing checkout.

```sh
git clone https://github.com/JosssphZhou/JoJo-office.git
cd JoJo-office
npm ci
```

Choose **one** way to start it.

- **Run directly** from a shell inside Herdr with `npm start -- --port 4650`. Open [the overview](http://127.0.0.1:4650/?overview) yourself. Stop the process with Ctrl+C. This mode reads your shell environment, bypassing the plugin settings file.
- **Link your checkout** to use Herdr’s plugin actions. If you installed the GitHub copy, [stop and uninstall it](#stop-update-or-remove) first.

```sh
herdr plugin link "$PWD"
herdr plugin action invoke JoJo-office.open
```

After editing the source, run `npm run build` and restart JoJo-office.

### Try the demo

From the built checkout, run `npm run visitor` and open [the demo office](http://127.0.0.1:4720/). Pick a name and character. This mode uses sample employees, starts no agents and reads no Herdr panes. Press Ctrl+C to stop it.

## Settings

No extra configuration is required. To change the plugin settings, print the configuration directory with `herdr plugin config-dir JoJo-office`. Create or edit the file named `env` in that directory. Use one `KEY=VALUE` per line. To use another port and open the browser yourself, add these two lines.

```dotenv
PORT=4651
AGENT_OFFICE_NO_BROWSER=1
```

Stop and reopen JoJo-office, then visit [the new address](http://127.0.0.1:4651/?overview). Keep private configuration outside your checkout.

| Optional setting | What it changes |
| --- | --- |
| `AGENT_OFFICE_HOME` | Sets the office data directory. Defaults to a folder under the plugin’s state directory. |
| `AGENT_OFFICE_PROJECTS_TOML` | Sets the path to a [project table](herdr-接入约定.md#楼层) for custom floor names and repository mappings. |
| `AGENT_OFFICE_MERGE_REPOS` | Watches a comma-separated list of `owner/repo` names for newly merged pull requests. Requires a signed-in GitHub CLI. |
| `AGENT_OFFICE_LINEAR=1` | Enables Linear. Only then does JoJo-office look for `LINEAR_API_KEY`, a private `~/.config/agent-office/linear-api-key` file (mode `600`), or a macOS Keychain entry. Map projects in [the board configuration](../config/linear-boards.json). |
| `AGENT_OFFICE_OWL=1` | Shows the main conversation as a [snowy owl](信鸮.md) when JoJo-office can identify it. |
| `AGENT_OFFICE_DORAEMON=1` | Enables the optional Courier character. |
| `AGENT_OFFICE_HAIKU=on` | Allows Claude CLI requests for dog replies and task labels. Setting `AGENT_OFFICE_NAMER=on` as well enables employee naming in the plugin. It sends pane context, including the working directory, title and recent output, to the model. Both options default to off in the plugin. |

See [Herdr integration](herdr-接入约定.md) for task folders, project boards and other optional connections.

## Stop, update or remove

Stop the office first. Wait for the stop action to succeed before updating or removing it.

```sh
herdr plugin action invoke JoJo-office.stop
herdr plugin log list --plugin JoJo-office --limit 1
```

| Installation | Update | Remove |
| --- | --- | --- |
| GitHub | `herdr plugin update JoJo-office` | `herdr plugin uninstall JoJo-office` |
| Linked checkout | Pull your changes and run `npm ci` | `herdr plugin unlink JoJo-office` |

After an update, invoke `JoJo-office.open` again. Removing the plugin leaves your existing agent panes running. Unlinking also keeps your checkout.

## Troubleshooting

| Symptom | What to check |
| --- | --- |
| The browser did not open | Read the latest action log. Open the URL in `stdout` manually, especially under WSL. |
| The office did not answer within 30 seconds | Read the **JoJo-office** tab. If another app uses the port, change `PORT` in [Settings](#settings) and reopen. |
| The tab says the office is not built | Find `plugin_root` with `herdr plugin list --json`. In that folder run `npm ci` with development dependencies. If npm disables lifecycle scripts, also run `npm run build`. |
| You see an empty lobby | [Choose a project floor or Other](#find-your-first-agent). Check `herdr agent list` in the session where you opened JoJo-office. |
| Herdr cannot find Node.js or npm | Make both available on the Herdr server’s PATH. A version manager loaded only in an interactive shell may not be visible to the server. |

---

## 中文安装指南

如果旧版的插件 ID 不同，先用 `herdr plugin list` 找到旧版，关闭旧办公室并备份设置。安装后运行 `herdr plugin config-dir JoJo-office` 查看新设置目录。

JoJo-office 把当前 [Herdr](https://herdr.dev) 会话里的编程助手显示为办公室员工。它会读取终端输出。**在员工终端里输入的内容会直接发到原窗格。** 本机办公室监听 `127.0.0.1`，无需登录。请勿对外转发这个地址。想先逛一圈，可以使用[示例办公室](#示例办公室)。

### 安装插件

支持 macOS 和 Linux。Windows 用户请在同一个 WSL 环境里运行 Herdr、Git、Node.js 和 npm。需要 Node.js 22.12 或更高版本，以及支持插件的 Herdr 0.9.0 或更高版本。在要查看的 Herdr 会话里打开一个命令行窗格，检查工具和服务状态。

```sh
node --version
npm --version
git --version
herdr --version
herdr status
```

从 GitHub 安装插件。确认信任提示后，Herdr 会运行 `npm ci` 安装依赖并构建办公室。

```sh
herdr plugin install JosssphZhou/JoJo-office
herdr plugin action invoke JoJo-office.open
```

无人值守安装时，可以在安装命令末尾加 `--yes` 跳过信任提示。要安装指定版本，在命令末尾加 `--ref` 和对应的标签或提交号。

服务会在新标签页里启动，浏览器自动打开[俯视画面](http://127.0.0.1:4650/?overview)。如果命令返回日志编号，打开操作可能还在运行。等待日志显示 `succeeded`，再核对访问地址。

```sh
herdr plugin log list --plugin JoJo-office --limit 1
curl -fsS http://127.0.0.1:4650/api/health
```

正常响应是 `{"ok":true}`。改过端口时，请使用日志里的端口。

### 找到第一位员工

1. 在同一会话里运行 `herdr agent list`。列表为空时，先在另一个 Herdr 窗格启动编程助手。
2. 点击左上角的「楼层」。大厅没有员工工位。选择项目所在楼层，同一 Git 仓库的不同工作树共用一层。没有名字或不在 Git 仓库里的助手在「其他」层。
3. 点击员工，核对名字和最近一行输出，确认对应的是你要操作的窗格。点进终端就可以输入。
4. 点击右上角的 ✕ 返回办公室。终端获得焦点后，Esc 会发到窗格。

### 从源码运行

已有源码时，进入仓库目录执行 `npm ci` 即可。首次下载执行下列命令。

```sh
git clone https://github.com/JosssphZhou/JoJo-office.git
cd JoJo-office
npm ci
```

以下两种启动方式任选一种。

- **直接运行**。在 Herdr 窗格里执行 `npm start -- --port 4650`，手动打开[俯视画面](http://127.0.0.1:4650/?overview)。按 Ctrl+C 停止。此方式直接读取当前环境变量，跳过插件配置文件。
- **链接本地源码**。如果已安装 GitHub 版本，请先[停止并卸载](#停止更新和移除)，再执行下列命令。

```sh
herdr plugin link "$PWD"
herdr plugin action invoke JoJo-office.open
```

修改源码后执行 `npm run build`，然后重启 JoJo-office。

### 示例办公室

在构建好的仓库目录运行 `npm run visitor`，打开[示例办公室](http://127.0.0.1:4720/)，选择名字和角色。示例模式使用虚拟员工，不启动助手，也不读取 Herdr 窗格。按 Ctrl+C 停止。

### 插件设置

默认无需配置。运行 `herdr plugin config-dir JoJo-office` 查看配置目录，在该目录新建或编辑 `env` 文件。每行写一个 `KEY=VALUE`。例如，更换端口并手动打开浏览器时，写入以下两行。

```dotenv
PORT=4651
AGENT_OFFICE_NO_BROWSER=1
```

停止并重新打开 JoJo-office，然后访问[新地址](http://127.0.0.1:4651/?overview)。个人配置请保存在仓库之外。

| 可选设置 | 用途 |
| --- | --- |
| `AGENT_OFFICE_HOME` | 指定办公室数据目录。默认存放在插件状态目录内。 |
| `AGENT_OFFICE_PROJECTS_TOML` | 指定[项目表](herdr-接入约定.md#楼层)，设置楼层名称和仓库对应关系。 |
| `AGENT_OFFICE_MERGE_REPOS` | 关注新合并的拉取请求。用英文逗号分隔多个 `owner/repo`，需要先登录 GitHub CLI。 |
| `AGENT_OFFICE_LINEAR=1` | 开启 Linear。只有开启后才会依次查找 `LINEAR_API_KEY`、权限为 `600` 的 `~/.config/agent-office/linear-api-key` 和 macOS 钥匙串。项目对应关系见[看板配置](../config/linear-boards.json)。 |
| `AGENT_OFFICE_OWL=1` | 识别到主对话时，用[信鸮](信鸮.md)代表它。 |
| `AGENT_OFFICE_DORAEMON=1` | 开启快递员。 |
| `AGENT_OFFICE_HAIKU=on` | 允许调用 Claude CLI 生成宠物回复和任务标签。再设 `AGENT_OFFICE_NAMER=on` 可用模型给员工起名，会把工作目录、窗格标题和最近输出等内容发给模型。插件默认关闭这两项。 |

任务目录、项目看板等设置见 [Herdr 接入说明](herdr-接入约定.md)。

### 停止、更新和移除

先停止办公室。等日志显示停止成功后，再更新或移除插件。

```sh
herdr plugin action invoke JoJo-office.stop
herdr plugin log list --plugin JoJo-office --limit 1
```

| 安装方式 | 更新 | 移除 |
| --- | --- | --- |
| GitHub | `herdr plugin update JoJo-office` | `herdr plugin uninstall JoJo-office` |
| 本地源码 | 拉取新版本并运行 `npm ci` | `herdr plugin unlink JoJo-office` |

更新后重新执行打开命令。移除插件会保留原有的助手窗格，解除链接也会保留本地源码。

### 常见问题

| 现象 | 处理方法 |
| --- | --- |
| 浏览器没有打开 | 读取最近一条操作日志，手动打开 `stdout` 里的地址。WSL 用户也可使用此方式。 |
| 等待 30 秒后仍未启动 | 查看 JoJo-office 标签页。如果端口已占用，在[插件设置](#插件设置)里更改 `PORT`，再重新打开。 |
| 标签页提示尚未构建 | 用 `herdr plugin list --json` 找到 `plugin_root`，进入该目录并运行 `npm ci`，确保安装开发依赖。如果 npm 禁用了安装脚本，再运行 `npm run build`。 |
| 大厅没有员工 | [切换到项目楼层或「其他」](#找到第一位员工)，并在打开 JoJo-office 的会话里核对 `herdr agent list`。 |
| Herdr 找不到 Node.js 或 npm | 确认 Herdr 服务启动时的 PATH 包含这两个程序。仅在交互式命令行加载的版本管理器可能对服务不可见。 |
