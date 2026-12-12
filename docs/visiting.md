# Visit a friend’s office

[English demo](https://josssphzhou.github.io/JoJo-office/#en-team) / [朋友互访](#朋友互访) / [Back to JoJo-office](../README.md)

A private room connects a host’s local office to invited members. It needs a room server in addition to the Herdr plugin. To try the building with sample agents, use the [visitor tour](../README.md#take-a-tour) instead.

## Connect the host

1. On a server with a private persistent directory, [build JoJo-office](install-for-agents.md#run-from-source). Set `ROOM_STATE_DIR` to the absolute path of that directory outside the web root. Run the following command from the checkout.

   ```sh
   node bin/agent-office.js room --state "$ROOM_STATE_DIR" --host 127.0.0.1 --port 4720
   ```

2. Serve this room through an HTTPS reverse proxy on the same host. Forward WebSocket upgrades and preserve the public host. Use the room’s own hostname. Keep the local office port private.
3. Visit `https://YOUR_ROOM_HOST/room.html` and redeem the one-time `owner-token` from the state directory. Copy `publisher-token` securely to the computer running Herdr. The file must be owned by the account running JoJo-office, with permissions `0600`. Never put either token in a URL, a chat or an issue.
4. Set these two lines in the [plugin settings file](install-for-agents.md#settings), substituting your hostname and the absolute file path. Restart the office.

   ```ini
   AGENT_OFFICE_FEDERATION_URL=wss://YOUR_ROOM_HOST/room/federation
   AGENT_OFFICE_FEDERATION_TOKEN_FILE=/absolute/private/path/publisher-token
   ```

5. Open **Room members** in your local window. If several windows are open, connect the one you want friends to see. The embedded connection shares your existing character and floor.

## Meet at a desk

1. The host chooses **Friend** and clicks **Invite**. Send the one-time link privately.
2. The friend joins, selects the same floor and uses **Room members → Request viewing**. You can already see each other and chat before sharing work.
3. The host checks what the terminals show and chooses **Allow viewing** next to the friend. This shares live work across the office. It can expose sensitive terminal content. The friend clicks an agent to read its terminal and cannot type into it.
4. Choose **Revoke access** to stop sharing. To swap roles, the friend connects their own room, invites you and grants access there.

**What the video demonstrates.** The King builds the login API in Orbit. Mia builds the sign-in page in Nova. She wears the guard’s uniform for the recording and has ordinary friend permissions. Each office runs separately and grants the other friend read-only access. A demo pane displays the sample page. A script sends a request to a local demo API, updates the page from the response and relays progress through room chat to simulate cross-office A2A.

## 朋友互访

[中文协作篇](https://josssphzhou.github.io/JoJo-office/#zh-team) / [返回中文首页](../README.zh-CN.md)

私人房间需要单独部署房间服务。只想看示例员工，可以直接[体验访客模式](../README.zh-CN.md#先逛一圈)。

1. 在服务器[构建项目](install-for-agents.md#从源码运行)，把 `ROOM_STATE_DIR` 设为网站静态目录之外的私有持久目录绝对路径。在仓库根目录运行[上面的房间命令](#connect-the-host)。通过同机 HTTPS 反向代理对外提供房间，使用独立域名，保留原始 Host，支持 WebSocket 升级。本机办公室端口保持私有。
2. 主人打开房间域名下的 `/room.html`，用状态目录中的 `owner-token` 登录一次。把 `publisher-token` 安全复制到运行 Herdr 的电脑。文件归运行办公室的用户所有，权限设为 `0600`。请勿把这两份凭据贴到网址、聊天或工单里。
3. 在[插件设置文件](install-for-agents.md#插件设置)中填入[上面两项联机配置](#connect-the-host)，将地址和文件路径改成自己的。重启办公室，打开「成员」。如果有多个主人窗口，选要和朋友见面的那个窗口连接。
4. 选「朋友」，点「邀请」，私下分享一次性链接。朋友加入后，先在同一层碰面，打开「成员」点「申请」。
5. 主人先检查各个终端里的内容，再点朋友旁的「授权」。授权范围覆盖办公室里的工作画面，朋友可以点开助手只读查看。结束时点「撤销」。想反过来看对方的工作，就由对方连接自己的房间，邀请你并授权。

演示中，国王负责后端登录接口，小夏负责前端登录页。小夏去 Orbit 查看接口进度，国王到 Nova 看登录页。小夏穿着保安制服，使用普通朋友权限。两间办公室独立运行，双方授权查看工位。示例登录页由演示窗格绘制，脚本向本机示例接口发送请求，根据回复更新页面。跨办公室的 A2A 问答通过房间消息模拟。

[成员权限、语音与恢复](私人办公室.md) / [内嵌联机配置](工作发布连接.md#同一真实办公室联机)
