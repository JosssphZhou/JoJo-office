# Run JoJo-office in native mode

Native mode lets the office launch agents, manage projects and invite teammates. It runs without Herdr. To see agents already running in Herdr, use the [Herdr setup guide](install-for-agents.md).

## Run locally

Install Git, Node.js 22.12.0 or newer and an [agent CLI](agents.md) you use, such as Claude Code or Codex. Sign in to that CLI on the machine that will run the office. For GitHub projects and boards, install the GitHub CLI and run `gh auth login`.

```bash
git clone https://github.com/JosssphZhou/JoJo-office.git
cd JoJo-office
npm ci
node bin/agent-office.js --source native
```

`npm ci` builds the office. If npm skips install scripts, run `npm run build` before starting it.

At the first prompt, choose a workspace folder and a repository, or press Enter to leave a step for later. The office opens at [localhost:4600](http://localhost:4600) with a one-time sign-in link. Choose a project in the elevator, then walk to an empty desk and press **E** to hire a worker.

To open an existing checkout, pass its path as the first floor. The office stores its state under that project's `.agent-office/`. With no project path, it uses `~/agent-office/.agent-office/`.

```bash
node bin/agent-office.js --source native ~/code/my-project --agent codex --port 4700
```

Keep `--source native` on every launch. To repeat setup, stop the office with **Ctrl+C** and run `node bin/agent-office.js setup`. For an update, stop the office, run `git pull --ff-only` and `npm ci`, then start it with the same options. See [configuration](configuration.md) and [features](features.md).

## Choose a server

Only invite people you trust with the host. Workers share an operating system user and can access files and credentials on the machine. Use a dedicated host and limited credentials.

Run **one** of the following deployment commands from your checkout. The scripts need `ssh` and `curl` and can create billable resources. They start the office in native mode, bind it to loopback and open an SSH tunnel. **Save the password shown on first access.**

The examples skip copying your local GitHub token. By default the scripts can copy `gh auth token` and use an exported `CLAUDE_CODE_OAUTH_TOKEN`. Unset the latter before deploying if you want to sign in on the server instead. Run `gh auth login` on the host for private projects and boards, and use `/login` in the first Claude Code terminal.

## Deploy to AWS (EC2)

Sign in to the AWS CLI with `aws configure` or `aws sso login`. The [EC2 script](aws.md) provisions an Ubuntu VM and allows SSH from your IP. Add `--tailscale` for access through your tailnet.

```bash
deploy/aws.sh up --no-github-token
```

## Deploy to Azure

Run `az login`. The [Azure script](azure.md) creates a resource group and an Ubuntu VM. On Azure and AWS, `--project owner/repo` selects an initial project.

```bash
deploy/azure.sh up --no-github-token
```

## Deploy to Railway

Run `railway login` with Railway CLI 5 or newer. The [Railway script](railway.md) builds this checkout, mounts a persistent volume at `/data` and routes SSH through a TCP proxy.

```bash
deploy/railway.sh up --no-github-token
```

## Deploy to Fly.io

Run `fly auth login`. The [Fly.io script](fly.md) builds this checkout on a Fly Machine with a persistent volume and a dedicated IPv4 address for SSH.

```bash
deploy/fly.sh up --no-github-token
```

## Deploy to Dokploy

Set `DOKPLOY_API_KEY` for your [Dokploy server](dokploy.md). Replace the example URL and allow the office's SSH port, 2222 by default.

```bash
deploy/dokploy.sh up --url https://dokploy.example.com --no-github-token
```

## Deploy to Coolify

Enable API access on your [Coolify server](coolify.md). Set `COOLIFY_API_TOKEN` or enter it when prompted. Coolify builds the current commit from a public Git branch. Replace the URL and allow SSH on port 2222.

```bash
deploy/coolify.sh up --url https://coolify.example.com --no-github-token
```

## Deploy to any Ubuntu or Debian server

On the server, run the [provisioning script](../deploy/provision.sh) from a checkout as root or a user with sudo. It installs the office in `/opt/agent-office` as a systemd service. Follow the printed SSH instructions and open the one-time password link. See [self-hosting](self-hosting.md) for HTTPS, Tailscale and manual setup.

```bash
bash deploy/provision.sh
```

## Update a server

With a provider script, replace `aws` with your provider. `open` reopens the tunnel. Closing the tunnel leaves the server running.

```bash
deploy/aws.sh status
deploy/aws.sh open
```

Back up your data first. Update your local checkout with `git pull --ff-only`, then run `deploy/aws.sh update` or the equivalent for your provider. AWS and Azure update the installed Git branch and restart systemd. Containers rebuild from your checkout or pushed commit and keep `/data`. For a standalone installation, rerun `bash deploy/provision.sh` with your original options. The provider's `destroy` command can delete the office and its stored data.

## Add users

1. **Grant access to the server.** For SSH, open **☰ → Invite teammates** and enter a GitHub username. Share the printed tunnel command privately. On AWS or Azure, also allow the teammate's IP. For HTTPS or Tailscale, give them access to the address instead.
2. **Create personal accounts.** In **☰ → Accounts**, make your own admin account first. Invite each teammate as a member or admin. A link works once and expires after seven days. Each person chooses a password and connects their own Claude and GitHub accounts under **Your sign-ins**.
3. **Disable the shared password.** Anyone who knows it can enter as an admin. Sign in as your personal admin and turn off the shared password in **Accounts**.

For example, to grant SSH access to `octocat` on EC2, replace the sample IP with theirs.

```bash
deploy/aws.sh invite octocat
deploy/aws.sh allow 203.0.113.7
```

To manage accounts from the checkout on the office machine, run the relevant command below. Use `--dir <path>` for a custom office home or the project where you started the office.

```bash
node bin/agent-office.js accounts
node bin/agent-office.js accounts invite ada --admin
node bin/agent-office.js accounts invite sam
```

After Ada accepts the invite and signs in as an admin, `node bin/agent-office.js accounts password off` disables the shared password. Use `node bin/agent-office.js accounts role sam member` to change an existing account’s role.

For a remote invitation on AWS, use the installed copy. On Azure, replace `aws.sh` with `azure.sh`.

```bash
deploy/aws.sh ssh 'node /opt/agent-office/bin/agent-office.js accounts invite ada --dir "$(cat /etc/agent-office/home)"'
```

**Removing access** takes two steps. Revoke the office account under **Accounts** or with `node bin/agent-office.js accounts revoke ada`. Then remove the SSH key under **Invite teammates** or with `deploy/aws.sh uninvite octocat`, or remove the person's network access. If the shared password is still enabled, rotate it with `deploy/aws.sh reset-password`.

To open a worker's development server on your computer, follow the [tunnel guide](tunnel.md).
