# Contributing to UserCue

The rules for code, tests, commits and pull requests are in [AGENTS.md](AGENTS.md). It is written for people as well as AI coding agents, so read it before you start. This page points you to the parts you need first.

## Ask first

- Bugs and feature ideas go in [issues](https://github.com/Paddlewheel-Inc/usercue/issues). Questions and setup help are best in [Discord](https://discord.usercue.app).
- Report a security problem privately, as the [security policy](SECURITY.md) explains, and never in a public issue.
- Some changes need a decision from Paddlewheel before you write code, such as plan limits, new external services or large features. [Before you write code](AGENTS.md#before-you-write-code) lists them.

## Set up

You need [Bun](https://bun.com) and PostgreSQL 17.

```sh
bun install
bun run dev
```

The app opens at [localhost:5173](http://localhost:5173). The [development guide](docs/development.md) covers the scripts, Docker and the project layout.

## Open a pull request

- Keep one feature per pull request, rebased on `main`. Bug fixes and small tidy-ups can share one.
- Run the checks in [Check your work](AGENTS.md#check-your-work-before-you-say-it-works), and say in the pull request what you couldn't check.
- Follow the [commit](AGENTS.md#commits) and [pull request](AGENTS.md#pull-requests) rules, and add a `CHANGELOG.md` line for anything users would notice.
