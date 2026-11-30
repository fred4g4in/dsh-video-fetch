# Publish checklist

Published at <https://github.com/fred4g4in/dsh-video-fetch> (branch `main`, release `v1.2.1`). Keep this file for the next release, or for a fork under a different account.

Everything in this repository is ready to push; three things still belong to you on a first publish: the GitHub owner name, the git author identity, and the push itself.

## 1. Point the links at your account

```sh
node scripts/set-owner.mjs <your-github-user-or-org>
```

It rewrites every `github.com/OWNER/...` occurrence in `package.json`, `README.md`, and `README.zh.md`.

## 2. Set a git identity (once per machine)

```sh
git config --global user.name  "Your Name"
git config --global user.email "you@example.com"
```

This repository is already initialized on branch `main` with every file staged — check with `git status`.

## 3. Create the remote repository

```sh
# with the GitHub CLI (creates the repo and pushes in one step)
gh repo create dsh-video-fetch --public --source . --remote origin --push
```

Without `gh`, create an empty repository named `dsh-video-fetch` at <https://github.com/new> (no README, no license, no .gitignore), then:

```sh
git commit -m "feat: sidebar video downloader with Douyin and yt-dlp engines"
git branch -M main
git remote add origin https://github.com/<your-account>/dsh-video-fetch.git
git push -u origin main
```

## 4. Tag the release

```sh
git tag -a v1.2.1 -m "dsh-video-fetch 1.2.1"
git push origin v1.2.1
```

Then draft a GitHub release from the tag and paste the matching section of [CHANGELOG.md](CHANGELOG.md).

## Before you publish

- [ ] `node --check index.js && node --check client.js`
- [ ] `node test/client-smoke.mjs` prints `OK: sidebar id and main panel key agree`
- [ ] `python -m py_compile py/mediadl.py`
- [ ] `node test/tool-smoke.mjs <a real link>` downloads and reports specs (needs network and the Python side installed)
- [ ] `git status` shows no `node_modules/`, `__pycache__/`, `*.mp4`, or `settings.json`
- [ ] `LICENSE` carries the right copyright holder if you are publishing under your own name
- [ ] The plugin still installs from a fresh clone (`plugin_manager install_bundle` with the absolute path)

## Notes

- `package.json` keeps `"private": true` so an accidental `npm publish` cannot claim the name; git installation (`npm i github:<owner>/dsh-video-fetch`) and DSH's local-directory install are unaffected. Remove the flag deliberately if you do want to publish to npm.
- The plugin imports no `@deepseek-ai/*` package at runtime: the Host half uses Node built-ins, and the browser half gets React from the module table. That keeps installation free of peer-dependency resolution.
- The client bundle is plain JavaScript (`client.js`) — no build step, so a clone is directly installable and the CI job only checks syntax plus the registration harness.
