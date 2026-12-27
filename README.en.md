# omp-di18n

**[简体中文](README.md) | English**

**Runtime Simplified Chinese localization for [oh-my-pi](https://github.com/can1357/oh-my-pi) (omp) — no fork, no rebuild, works on the official binary.**

omp-di18n uses omp's runtime extension API to translate displayed text during layout and painting across settings panels, menus, the status bar, slash-command descriptions, the welcome screen and more.

## Screenshots

| Welcome screen | Slash commands | Settings panel |
|---|---|---|
| ![welcome](screenshots/screenshot-welcome.png) | ![commands](screenshots/screenshot-commands.png) | ![settings](screenshots/screenshot-settings.png) |

## Install

### Option 1: Marketplace (recommended)

Inside an omp session:

```
/marketplace add Ronifue/omp-di18n
/marketplace install omp-di18n@omp-di18n
```

### Option 2: Git install

```
omp plugin install github:Ronifue/omp-di18n
```

### Option 3: Manual

Copy the entire `omp-di18n/` extension directory into `~/.omp/agent/extensions/` and restart omp.

Restart omp after installing. Uninstall with `omp plugin uninstall omp-di18n`, or delete `~/.omp/agent/extensions/omp-di18n/` for a manual install.

## What it covers

- Fixed headings, descriptions and choice labels throughout setup, sign-in and settings
- Slash-command menu descriptions
- Welcome tips and status text
- Status bar and footer key hints
- Fixed text in model selection, session resume, approvals, questions and status messages
- Notifications and dynamic text (e.g. `45 skills` → `45 个技能`)

## In-session commands

| Command | Effect |
|---|---|
| `/di18n` | Show status (dictionary size, translated/missed counts) |
| `/di18n off` / `/di18n on` | Toggle localization |
| `/di18n reload` | Hot-reload after editing the dictionary |
| `/di18n misses` | Show where untranslated strings are collected |

## Local maintenance

Run the tests and bundle check from this repository's root with Bun:

```sh
bun run test
bun build omp-di18n/omp-di18n.ts --target=bun \
  --outdir=/tmp/omp-di18n-build --external '@oh-my-pi/*'
```

## Compatibility

- `omp update` keeps installed extensions. Update this extension too when OMP changes its UI.
- Verified on Linux with the official OMP 19.8.14 binary and the 19.8.15 source checkout.

## How it works

OMP 19 shares a UI tree between the terminal and Tern’s native renderer. The extension translates display copy from `omp-di18n.zh-CN.json` and adds translations for fixed labels drawn directly by UI painters.

## License

MIT. Parts of the zh-CN dictionary are derived from [oh-my-pi-zh](https://github.com/LiuQingHuaYang/oh-my-pi-zh) (MIT) — see [THIRD_PARTY_NOTICES.txt](THIRD_PARTY_NOTICES.txt).
