# Security policy

If you find a security issue in UserCue, please tell us privately first. Do not open a public GitHub issue, and do not post details in a public Discord channel.

## Supported versions

We fix security issues in the latest release only. Fixes ship as a new release, and we do not backport them to older versions.

| Version | Supported |
| --- | --- |
| Latest release ([see releases](https://github.com/Paddlewheel-Inc/usercue/releases/latest)) | Yes |
| Any older release | No |
| `main` and release candidates | Best effort |

If you self host, upgrade to the latest release before you report, and check that the issue still happens there. Hosted instances on [usercue.app](https://usercue.app) are upgraded by us.

## How to report

Use either of these:

| Where | How |
| --- | --- |
| GitHub | Open a [private vulnerability report](https://github.com/Paddlewheel-Inc/usercue/security/advisories/new). Only you and the maintainers can see it |
| Discord | Join the [Paddlewheel Community Discord](https://discord.gg/paddlewheel) and send a direct message to someone with the **Paddlewheel Inc.** role |

Please include:

- The UserCue version, and whether it is self hosted or on usercue.app
- What the issue lets someone do
- Steps to reproduce it, or a proof of concept
- Any setup it depends on, such as a setting, a sign in provider, or a reverse proxy

## What happens next

1. We confirm we have your report.
2. We reproduce the issue and work out how serious it is.
3. We ship a fix in a new release and note it in the [changelog](CHANGELOG.md).
4. Once the fix is out, we credit you in the release notes, if you would like that.

Please give us a reasonable time to fix the issue before you share it publicly.

## Out of scope

- Instances that run an unsupported version
- Problems caused by a missing setup step from the README, such as the default `POSTGRES_PASSWORD` or `COOKIE_SECURE=false` on an HTTPS site
- Reports from automated scanners with no working proof of impact
- Denial of service through sheer request volume
