# Contributing to JoJo-office

For bugs, include the version of Herdr and Node.js, the operating system, the mode you used, and the shortest steps that reproduce the problem. Replace private pane names and output with examples. For a security report, follow [SECURITY.md](SECURITY.md).

## Run a local copy

Install Git and Node.js 22.12 or newer. Clone your fork, create a branch from the latest main and run the commands below in the repository root.

```sh
npm ci
npm run visitor
```

Open [the sample office](http://127.0.0.1:4720/). The visitor server has no connection to Herdr. To work on terminals or plugin behavior, use a disposable Herdr session and [link the checkout](docs/install-for-agents.md#run-from-source). Keep test data separate from your daily session.

## Change one behavior

Start with the [code layout](docs/code-layout.md). Register a feature in its own module. Keep its client, server and protocol code together by responsibility. The [office map](docs/office-flow.md) and [interface guide](docs/界面设计.md) cover movement and layout. Keep English and Chinese labels in sync.

For a logic change, reproduce the problem first. Run the focused test file for the behavior you touched. For example, to check plugin settings, run these commands.

```sh
npm run typecheck
npm run build
node --import tsx --import=#tests/css --import=#tests/browser-language --test tests/herdr-plugin.test.ts
```

For changes to visitor access, login or terminals, also check visitor isolation, visitor security, authentication, live terminals and the loft boundary.

## Open a pull request

Write commit subjects and bodies in English. Use an English pull request title so the squash commit follows the same convention.

Show one real outcome. For a server change, give a request and the response from a running instance with sensitive details removed. For a visual change, include a screenshot or a short recording from a desktop client or a 2× browser. See [capturing a temporary office](docs/verify-office.md).

Update the user guide if installation, controls or deployment changed. Add sources and permissions for new assets to [the notices](THIRD_PARTY_NOTICES.md). Keep credentials, private captures, local state and built files out of commits.
