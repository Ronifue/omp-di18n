# omp-di18n

**简体中文 | [English](README.en.md)**

**[oh-my-pi](https://github.com/can1357/oh-my-pi)（omp）的简体中文界面扩展——无需 fork、无需重新编译，直接作用于官方二进制。**

通过 omp 的运行时扩展机制，把设置面板、菜单、状态栏、斜杠命令说明、欢迎屏等显示文案实时翻译为中文。

## 截图

| 欢迎屏 | 斜杠命令 | 设置面板 |
|---|---|---|
| ![欢迎屏](screenshots/screenshot-welcome.png) | ![斜杠命令](screenshots/screenshot-commands.png) | ![设置面板](screenshots/screenshot-settings.png) |

## 安装

### 方式一：Marketplace（推荐）

在 omp 会话中执行：

```
/marketplace add Ronifue/omp-di18n
/marketplace install omp-di18n@omp-di18n
```

### 方式二：Git 直装

```
omp plugin install github:Ronifue/omp-di18n
```

### 方式三：手动

把整个 `omp-di18n/` 扩展目录复制到 `~/.omp/agent/extensions/`，重启 omp 即可。

安装后重启 omp 生效。卸载：`omp plugin uninstall omp-di18n` 或删除 `~/.omp/agent/extensions/omp-di18n/`。

## 覆盖范围

- Setup 引导、登录流程与设置面板的固定标签、说明和选项展示
- `/` 斜杠命令菜单的命令说明
- 欢迎屏的提示和状态文案
- 底部状态栏与快捷键提示
- 模型选择、会话恢复、审批按钮与状态提示等界面的固定文案
- 状态通知与动态文案（如 `45 skills` → `45 个技能`）

`coverage/omp.json` 记录上游版本、文案和出处。`/di18n misses` 提供运行中遇到的额外线索。

## 会话内命令

| 命令 | 作用 |
|---|---|
| `/di18n` | 查看状态（字典条数、已翻译/未命中统计） |
| `/di18n off` / `/di18n on` | 临时关闭/开启汉化 |
| `/di18n reload` | 修改字典后热重载 |
| `/di18n misses` | 查看未翻译字符串收集位置 |

## 本地维护

在插件仓库根目录用 Bun 运行测试（含离线清单检查）和打包检查：

```sh
bun run test
bun build omp-di18n/omp-di18n.ts --target=bun \
  --outdir=/tmp/omp-di18n-build --external '@oh-my-pi/*'
```

## 更新适配

1. 将 OMP 源码检出到目标版本，在其根目录运行 `bun install --frozen-lockfile`，确保对应平台和版本的 `pi-natives` 可用。
2. 回到本仓库运行 `bun run audit /path/to/oh-my-pi`。清单列出新增（`+`）、删除（`-`）和来源变化（`~`）。上游把文案移入标准字段后，复测对应界面，删除不再需要的特殊处理。
3. 在 `omp-di18n/omp-di18n.zh-CN.json` 补译，可按界面限定模板，如 `@omp.prefs.editor Limit: ${value}`。保留原文的理由写入 `coverage/keep.json`。清单外的漏译可用 `/di18n misses` 辅助定位，复现后补场景测试。
4. 核对差异后运行 `bun run audit /path/to/oh-my-pi --write` 更新清单，再运行 `bun run test`。仅检查已有清单用 `bun run audit`。

离线检查只核对词典和清单，`restrictedTemplates` 表示仅用于受保护或未接入界面的模板数。传入 OMP 源码路径后，还会用上游组件实测设置、插件页、命令补全、快捷键、欢迎提示和登录流程。

## 兼容性

- `omp update` 会保留已装扩展。OMP 更新界面后，可以同时更新汉化扩展。
- 已在 Linux 上验证 OMP 19.8.14 官方二进制和 19.8.15 源码版。

## 工作原理

OMP 19 的终端和 Tern 原生界面共享同一棵界面树。扩展根据 `omp-di18n.zh-CN.json` 翻译共享树中的展示文案，并为直接绘制界面的 painter 补充固定文案翻译。

## License

MIT。字典部分翻译数据派生自 [oh-my-pi-zh](https://github.com/LiuQingHuaYang/oh-my-pi-zh)（MIT），详见 [THIRD_PARTY_NOTICES.txt](THIRD_PARTY_NOTICES.txt)。
