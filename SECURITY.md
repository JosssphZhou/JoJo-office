# Security

Report a suspected vulnerability through [GitHub’s private vulnerability report form](https://github.com/JosssphZhou/herdr-lobby/security/advisories/new). Include the version, operating system, affected mode, what you observed and minimal steps using sample data. Keep sensitive details out of public issues.

## Choose who can enter

- **Herdr.** The local office can read and type into your existing panes. Keep its loopback address private. Avoid proxying, tunneling or sharing that port. Stop it with `herdr plugin action invoke herdr-lobby.stop` when you finish.
- **Visitor demo.** Use `npm run visitor` for sample employees in a separate process. It does not read your Herdr session. The optional LAN visitor entrance to a live office is a separate feature. Review [visitor permissions](docs/访客模式.md) before enabling it.
- **Native.** This mode can start programs and manage files on the host. Give access only to trusted users and follow the [account and deployment guide](docs/native.md).

## Before sharing a capture

Check the entire frame for file paths, prompts, output, repository names, credentials and invitation links. Use a disposable session for recordings. If a secret is exposed, revoke it at its provider.

See [plugin settings](docs/install-for-agents.md#settings) for external integrations. Model features can send pane text to a provider. Linear credential discovery requires `AGENT_OFFICE_LINEAR=1`.
