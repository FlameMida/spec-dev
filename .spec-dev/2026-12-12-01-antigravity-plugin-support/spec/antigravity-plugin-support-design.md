# Antigravity（agy）插件完整支持 设计

## 目标与成功标准

> 原始需求：增加对agy plugin 的支持（澄清确认：完整原生支持——含 `.antigravity-plugin/plugin.json`、根级 `hooks.json`、`guardrail/install.mjs` `.agents/hooks.json`、协议适配、1:1 `assets/logo.svg` 与 Marketplace 字段、`--agy-validate` 接入本地/发版/CI，并在 CI 增加不同操作系统与不同系统版本矩阵运行）。

让 `spec-dev` 成为 Google Antigravity（`agy` CLI / Antigravity App / IDE）的一等原生插件：无论是源码仓、`portable` 归档还是 `dist` Git 分支，均可通过 `agy plugin install` 原生加载全部 13 个 skill 与 `SessionStart` 提示；目标仓库安装漂移守卫后可在 Antigravity 中同步获得编辑时拦截与会话提示；并通过多操作系统 × 多系统版本 CI 矩阵持续校验。

**成功标准**：
1. 从源码仓运行 `node scripts/check-plugin.mjs --agy-validate`（支持强制校验选项 `--require-agy`，CI 必须启用以禁止软跳过）时，包括初始 `agy --version` 探测在内的全部 `agy` 子进程均在**各自独立且先于调用创建的隔离临时环境**（独立可写 `HOME`/`USERPROFILE`、独立 `SPEC_DEV_SESSION_STATE_DIR`、唯一 `conversationId`、`AGY_CLI_DISABLE_AUTO_UPDATE=true`，探测使用独立临时目录并在探测后清理，源码仓/`portable`/`git` 三种形态各自贯穿 `validate → install → list → SessionStart` 全流程，绝不触碰真实用户 `$HOME/.gemini`）中执行；三种形态均通过官方 `agy plugin validate --json`（零 `error`、零非预期 `warning`、零 `no logo` note、13 个 skill、恰好 1 个 hook 组）、`agy plugin install`、`agy plugin list --json` 组件发现（严格断言总列表长度 `=== 1` 且唯一条目为 `spec-dev`、安装路径落于本次临时 HOME 内）与以安装目录为 `cwd` 的 `SessionStart` 实跑验证；**仅在全部三形态通过且临时目录清理正常结束后**输出通过摘要（校验失败或清理异常时绝不输出通过摘要）；同时不破坏现有 Claude Code、Codex、Pi 与 Agent Plugins 1.0.0 支持。
2. `session-context.mjs --host antigravity` 与 `check-spec-drift.mjs --hook --host antigravity` 严格遵守 Antigravity 现行官方协议（退出码 `0` + JSON stdout：`SessionStart` 使用 `injectSteps[].systemMessage`，`PreToolUse` 以现行 `write_file`/`edit_file`/`read_file` 与 `toolCall.args.Path` 为主契约、空工作区不回退插件进程目录、多工作区按目标文件归属定位），`guardrail/install.mjs` 幂等写入/合并 `.agents/hooks.json`（相对命令基于 `.agents/` 工作目录写作 `node ../scripts/spec-dev/...`）。
3. `.github/workflows/test.yml` 与 `.github/workflows/distribution.yml` 覆盖 `ubuntu-22.04`、`ubuntu-24.04`、`macos-15`、`macos-26`、`windows-2022`、`windows-2025` 六组合矩阵（含 Windows 原生打包、单命令独立步骤防 PowerShell 掩盖失败、权限最小化收敛与矩阵/发布同一不可变 SHA 绑定），全量本地 `npm test` 与三项静态校验全部通过。

## 非目标

- 不为 Antigravity 新增独立 MCP 服务器（`mcp_config.json`）或破坏“skill 仅依赖 `skills/`、零外部 MCP 依赖”的约束（ADR-0013）。
- 不把 `commands/` 复制改写成重复的 `skills/`（`/doctor`、`/status` 仍按插件脚本调用；文档说明在 Antigravity 下的调用方式）。
- 不在目标仓库 `.agents/hooks.json` 注册阻断型 `Stop` hook（与 Codex 一致，避免既有工作区漂移锁死只读对话）。
- 不在本次改写与 Antigravity 无关的历史 POSIX-only 测试（如 `visual-path.test.sh`）去兼容 Windows cmd。
- 不替用户执行发版（`scripts/release.mjs`）、打 tag 或推送远端。

## 关键决策

- **支持深度**（用户明确决定）：完整原生支持，覆盖插件清单、根级 `hooks.json`、仓库级 `.agents/hooks.json` 守卫安装、协议适配、诊断校验与文档。
- **清单、图标与三层校验**（用户明确决定 + 官方 `build-plugins` 规范）：清单置于 `.antigravity-plugin/plugin.json`（保留根级 `plugin.json` 给 Agent Plugins 1.0.0，`dist` 分支删除根 `plugin.json` 后仍由 `.antigravity-plugin/plugin.json` 承接 Antigravity）；本插件固定提供 `logo: "assets/logo.svg"`（1:1 方形双主题可读矢量图标，`viewBox` 宽高相等且 `>= 128`）并补齐 `displayName`、`description`、`suggestedPrompts`（本插件固定提供 3 条）、`author.name` 等字段；版本号同步扩展为 6 处。因官方原始 JSON Schema（`https://antigravity.google/schemas/v1/plugin.json`）对 `name` 仅约束 `^[a-zA-Z0-9_-]+$`、接受多种图片格式且未给 `skills` 数组设 `minItems`，校验明确分为三层：① **官方原始 Schema 层**：原样保留官方 v1 Schema 快照做格式校验（`skills: []` 在官方层合法）；② **通用 Marketplace 附加层**（`check-plugin.mjs` 对任意插件执行）：严格小写 kebab-case `^[a-z0-9]+(-[a-z0-9]+)*$`、`displayName`/`description` 非空、`author` 字符串非空或对象 `author.name` 非空、`suggestedPrompts` 为 1–3 条非空串、`logo` 必须为插件根内相对 `.svg` 路径且文件真实存在、根元素为 `<svg` 且 `viewBox` 宽高相等并 `>= 128`；③ **本插件专属层**（`check-plugin.mjs` 在 `name === "spec-dev"` 时以及 `manifests.test.mjs` 均执行）：锁定 `logo === "assets/logo.svg"` 与恰好 3 条 `suggestedPrompts`，确保 CLI 成功标准与本插件规范完全一致。
- **CLI 与 Hook 调用契约**（代理设计，基于官方现行 `docs/hooks`、`docs/plugins` 与 `docs/build-plugins`）：
  - `node scripts/check-plugin.mjs`（默认离线校验）运行于含根 `plugin.json` 的**源码仓**或 **`portable` 分发包**；`git` 分发包按设计省略根 `plugin.json`（Codex 0.164.0 兼容），由源码仓运行 `node scripts/check-plugin.mjs --agy-validate [--require-agy]`（及 `--codex-validate`）统一构建并校验：
    - 参数错误：`--agy-validate` 与非默认 `--root` 混用，或单独传入 `--require-agy`（未配合 `--agy-validate`）时，输出明确错误诊断并退出码 `2`。
    - 正常：先在**独立临时 HOME** 下探测 `agy --version` 可用性（探测后即清理该临时目录，绝不触碰真实用户 `$HOME/.gemini`，且缺失时不触发构建），再对**源码仓、`portable` 与 `git` 三种形态**循环执行——**每形态先创建各自独立的隔离临时环境**（独立可写 `HOME`/`USERPROFILE`、Windows `HOMEDRIVE`/`HOMEPATH`、独立 `SPEC_DEV_SESSION_STATE_DIR`、唯一 `conversationId`、清理继承的 `GIT_*`/`SPEC_DEV_*`、设置 `AGY_CLI_DISABLE_AUTO_UPDATE=true`）并贯穿该形态的完整校验链：① 在该隔离环境下对称执行 `agy plugin validate --json` **并全部通过报告内容断言**（`source` 直接校验 `repoRoot`；先规范化报告内路径分隔符再按形态白名单过滤；均须加载 `.antigravity-plugin/plugin.json`、发现 13 个 skill 与恰好 1 个 hook 组、0 `error`、0 `no logo` note、0 非豁免 `warning`）；② 沿用该隔离环境执行 `agy plugin install`（`source` 安装自排除 `.git`/`.worktrees`/`node_modules`/`.DS_Store` 但保留 `.spec-dev` 与 `scripts/tests` 的源码副本）、`agy plugin list --json` 组件发现（严格断言完整列表长度 `=== 1` 且唯一条目为 `spec-dev`、版本匹配、`realpath` 落于本次临时 HOME 内、13 个 skill 与 `["spec-dev-session"]` 精确匹配）与以实际安装目录为 `cwd` 的 `SessionStart` 实跑验证；**仅在全部三形态无错完成且 `finally` 清理临时目录正常结束后**（置于 `try / finally` 之外）输出三形态通过摘要并退出码 `0`（任一阶段失败或清理异常时绝不输出通过摘要）。
    - `agy` 缺失（`ENOENT` 且 `path === "agy"`）：在 `--agy-validate` 校验分支内，未传 `--require-agy` 时在构建前告警并软跳过（退出码 `0`，该分支零次调用 `npm`/`tar`）；传入强制校验选项 `--require-agy`（CI 必须启用）时在构建前硬失败退出码 `1`（该分支零次调用 `npm`/`tar`；与 `--codex-validate` 并用时前序既有 Codex 校验仍按既有流程独立构建 Git 包并在缺 `codex` 时软跳过）。其他错误（缺 `npm`、缺 `tar`、`agy` 校验/安装失败、组件缺失或存在非法 finding）：输出明确阶段诊断并退出码 `1`。
  - `node guardrail/session-context.mjs --host antigravity`（Hook 模式）与 `node guardrail/session-context.mjs [--host antigravity] --explain`（只读诊断模式）：
    - Hook 正常注入：读 stdin `{ hookEventName, conversationId, cwd, workspacePaths }`，按 `event.cwd` 优先、其次按 `workspacePaths` 顺序定位含 tracked spec 的 Git 仓库；若事件中 `cwd` 与 `workspacePaths` 均为空（无工作区会话），**绝不回退**到 hook 进程目录 `process.cwd()`（避免误注入插件源码仓自身的 `.spec-dev/`），直接输出 `{}` 并退出码 `0`（Claude/Codex 默认模式保留原回退逻辑）。命中仓库时输出官方现行嵌套结构 `{"injectSteps":[{"systemMessage":{"systemMessage":"..."}}]}`（不使用已弃用的 `ephemeralMessage`），退出码 `0`；去重窗口内同会话重复触发、非 Git 或全部工作区无 tracked spec 时输出 `{}`，退出码 `0`。
    - `--explain` 诊断模式：只读不写盘，固定输出纯文本 `decision: <inject|skip> reason: <...>` 并退出码 `0`（不输出 Hook JSON）。
  - `node guardrail/check-spec-drift.mjs --hook --host antigravity`：
    - 协议契约：以现行官方文件写工具（`write_file` / `edit_file`）及 `toolCall.args.Path` 为主契约；已退役旧文件写工具名（`write_to_file` / `replace_file_content` / `multi_replace_file_content`）与旧参数（`TargetFile` / `file_path` / `filePath` / `path` / `target_file`）作为兼容分支单独支持。只读工具（现行 `read_file` / `search_web`，兼容 `view_file` / `grep_search`）以及未由本文件写守卫直接解析的 shell 工具（`run_command`——shell 写入由 Git `pre-commit` / `pre-push` 与 CI 兜底）均在触碰 Git 前短路返回 `{"decision":"allow"}`（退出码 `0`）。
    - 多工作区归属与空工作区保护：候选工作区根目录优先取 `workspacePaths`；若 `workspacePaths` 缺失或为空但 `event.cwd` 非空，则从 `event.cwd`（或其最近已存在祖先）向上解析所属 Git 仓库根，以 `[gitRoot || event.cwd]` 作为候选工作区根目录（确保在子目录如 `<repo>/packages/sub` 下且缺失 `workspacePaths` 时，对同仓库 `<repo>/src/app.mjs` 的写操作仍受守卫保护，同时兄弟目录 `repo-other` 仍被排除）；对每个提取出的目标路径规范化（复用 `canonicalPath`，兼容软链、Windows 盘符根 `C:\`、UNC `\\server\share\` 与分隔符差异），绝对路径使用 `path.relative(ws, resolvedFile)` 判定完整目录归属（排除 `..`、`../`、`..\`、跨卷绝对路径与兄弟同名前缀如 `repo-other`，并按最长匹配目录定位嵌套工作区内层）再解析所属 Git 仓库；相对路径基于 `event.cwd || workspacePaths[0]` 解析；若事件 `cwd` 与 `workspacePaths` 均为空则绝不回退插件/配置进程目录 `process.cwd()`，直接放行；全部有效目标按所属仓库分组检查。
    - 正常放行（只读/未匹配工具、未覆盖路径且索引无冲突、spec 已同步、仓库外路径）：输出 `{"decision":"allow"}`，退出码 `0`。
    - 普通漂移阻断（写工具命中所属仓库 `active` spec `covers` 且 spec 未同步）：输出 `{"decision":"deny","reason":"..."}`（含受保护路径、所属 spec 路径与解除方式，无 ANSI 转义码），退出码 `0`。
    - 冲突态（未合并索引）阻断：写工具命中存在未合并索引的所属仓库时，按 `guardrail/lib/git-view.mjs` 既有 fail-closed 契约（索引冲突期间无法可信解析仓库视图，不区分该路径是否已被某 spec 覆盖，只读工具仍短路放行），输出 `{"decision":"deny","reason":"..."}`（含冲突文件路径、`unmerged index entry` 原因与先解决合并冲突的指引；不强求包含尚未解析的 spec 路径），退出码 `0`（绝不返回非零，防止 Antigravity fail-open）。
  - 工作区 `.agents/hooks.json` 执行目录契约：按 Antigravity 官方规范，hook 进程 `cwd` 为 `hooks.json` 所在目录（插件根为 `<plugin-root>/`，工作区为 `<repo>/.agents/`）。因此插件根 `hooks.json` 使用 `node ./guardrail/session-context.mjs --host antigravity`，而安装器写入 `<repo>/.agents/hooks.json` 的命令使用 `node ../scripts/spec-dev/{check-spec-drift,session-context}.mjs ... --host antigravity`。
- **校验、Windows 打包与多 OS 矩阵策略**（用户明确决定 + GitHub 2026 Runner 规范）：
  - `check-plugin.mjs` 默认无条件用 `scripts/schemas/antigravity-plugin-1.0.0.json`（官方原样快照）+ Marketplace/本插件附加规则校验 `.antigravity-plugin/plugin.json`（含本地 `.svg` 1:1 校验），并与 `doctor.mjs` 共用纯函数校验根级 `hooks.json`（存在 `spec-dev-session` 组、`enabled !== false`、`SessionStart` 为单条扁平 command handler 且指向存在的 `./guardrail/session-context.mjs` 并携带 `--host antigravity`）；显式 `--agy-validate` 调本机 `agy` 并按规范化相对路径过滤多工具已知警告（`AGENTS.md`、`commands`、`hooks/hooks.json`；源码仓与 `portable` 额外允许被遮蔽的根 `plugin.json`，`git` 分发包不含根 `plugin.json` 故不豁免）。
  - `scripts/build-distribution.mjs` 纳入 Windows 原生兼容与环境注入（`buildDistribution(output, { format, env, tempDir, spawnImpl })`）：将调用方传入的 `env`（剥离 `GIT_*`）贯通至 `npm` 与 `tar` 子进程，并支持可选透传 `spawnImpl`（默认 `spawnSync`）以供测试观察真实打包参数；Windows 下按 `env` 的大小写无关 `PATH` 严格定位 `npm.cmd`（不接受 `npm.exe`，亦不回退继承的 `env.npm_execpath`，缺失 `npm.cmd` 则报 `ENOENT` 且 `path === "npm"` 退出 `1`），优先通过 `process.execPath` 直接执行其同源 `node_modules/npm/bin/npm-cli.js`（规避 Node 24 `.cmd` `EINVAL`、`DEP0190` 及 `cmd.exe` 对空格/`&`/中文/`%VAR%` 路径的元字符展开风险；无同源入口时按大小写无关 `ComSpec` 回退 `cmd.exe /d /s /c` 并通过单次展开环境变量传参 + `windowsVerbatimArguments: true` 保证空格/`&`/中文/字面 `%NAME%` 无损传递）；`tar` 在 Windows 下同样严格按 `env` 的大小写无关 `PATH` 解析绝对路径 `tar.exe`（缺失报 `ENOENT` 且 `path === "tar"`，避免绕过隔离 `PATH` 命中 `System32`），并在 `temporary` 目录下以相对文件名调用；确保 `windows-2022` / `windows-2025` 可靠完成 `portable` 与 `git` 构建与校验。
  - `release.mjs` 发版预检调用 `check-plugin.mjs --codex-validate --agy-validate`（真实 CLI 入口顺序执行两项校验，互不互斥）。
  - `test.yml` 与 `distribution.yml` 采用 6 组 Runner 矩阵：`ubuntu-22.04`、`ubuntu-24.04`、`macos-15`、`macos-26`、`windows-2022`、`windows-2025`。Windows Runner 检出前设 `core.autocrlf false`、按官方脚本安装至 `$env:LOCALAPPDATA\agy\bin`；Unix 安装步显式 `shell: bash` + `set -euo pipefail`；两份工作流均将所有原生命令检查（`agy` 核验、`--agy-validate --require-agy`、`validate-skills --size-only`、`check-openai-sync`、单测）拆分为独立 step（杜绝 Windows PowerShell 多行 `run` 掩盖前序命令失败）。测试范围明确分工：`test.yml` 在 Linux/macOS 跑全量 `npm test`、Windows 跑原生跨平台单测集；`distribution.yml` 将**全部前置校验**收敛至只读 job（顶层 `permissions: { contents: read }`、全部 4 个 job 的 checkout 均带 `persist-credentials: false`、禁止 job 级凭据或持久化 `.git/config`，仅允许必要的远端读/写步骤通过步骤级临时认证按需传入，并保留无 token 的本地裸仓路径）：① 只读 `prepare` job 区分触发来源——先验 `RELEASE_TAG` 格式，`push` 事件直接检出触发提交 `github.sha` 并核验远端 `refs/tags/<tag>`（优先 peeled `^{}`，兼容轻量 tag）解析结果严格等于 `github.sha`（彻底堵住排队期 tag 改指窗口），`workflow_dispatch` 显式检出 `refs/tags/<inputs.tag>` 并校验与 `HEAD` 及 `package.json` 版本一致，经步骤 `id: resolve` 写入 `$GITHUB_OUTPUT` 并映射为 `prepare.outputs.tag` / `prepare.outputs.sha` 冻结不可变提交；② 只读 `validate-codex` job（`needs: [prepare]`）检出并核验非空 `needs.prepare.outputs.sha`，运行 Codex 安装、`check-plugin.mjs --codex-validate` 与发版/分发单测；③ 只读 `validate-matrix` job（`needs: [prepare]`，6 组矩阵）检出并核验非空 `needs.prepare.outputs.sha`，运行全部三项独立静态检查（`--agy-validate --require-agy`、`validate-skills --size-only`、`check-openai-sync`）与 Antigravity 专项单测；④ 单独持写权限 `permissions: { contents: write }` 的 `distribute` job（`needs: [prepare, validate-codex, validate-matrix]`，同样 `persist-credentials: false`，不再运行 Codex 安装或任何校验测试，仅在必要的远端读/写步骤通过步骤级环境变量按需提供临时凭据）统一检出并核验非空 `needs.prepare.outputs.sha`，仅负责构建产物与单次发布，并在**构建完成后、`Publish filtered Git branch` 之前**以及 **`actions/upload-artifact` 之后、`Publish GitHub Release` 之前**两次以独立步骤复核远端 tag 仍解析为该提交 SHA。因官方 `install.sh`/`install.ps1` 仅提供最新 SHA512 校验版（无上游版本固定参数），CI 在日志中打印 `agy --version` 留痕并采用跟随官方最新 CLI、如遇上游破坏性变更则发补丁向前修复的策略。

## 行为规范

### Requirement: Antigravity 原生清单、图标与六处版本同步

插件 SHALL 提供符合官方 Antigravity v1 schema 的 `.antigravity-plugin/plugin.json` 与 1:1 图标 `assets/logo.svg`，纳入 `npm`/`portable`/`git` 全部发版产物，且 `check-plugin.mjs` 与 `release.mjs` SHALL 将其纳入 6 处版本号同步与无条件 schema 校验。

#### Scenario: 六处清单版本同步、官方 Schema 与 Marketplace 附加校验
- **GIVEN** 仓库包含 `.claude-plugin/plugin.json`、`.claude-plugin/marketplace.json`、`.codex-plugin/plugin.json`、`.antigravity-plugin/plugin.json`、根 `plugin.json` 与 `package.json`
- **WHEN** 运行 `node scripts/check-plugin.mjs`
- **THEN** 六处版本号一致；`.antigravity-plugin/plugin.json` 通过未修改的官方 `antigravity-plugin-1.0.0` Schema 校验（拒绝如 `"bad/name"`、超 3 条 `suggestedPrompts` 或未知顶层键，允许 `skills: []`）以及 Marketplace 附加校验（拒绝非小写 kebab-case 如 `"Spec_Dev"`、空 `author.name`、非 `.svg` 或路径穿越 `logo`、非 1:1 或小于 `128` 的 SVG）；本插件 `logo` 为 `"assets/logo.svg"` 且 `suggestedPrompts` 为 3 条；任意一项失败或版本失步均退出码 `1`。

#### Scenario: portable 与 git 分发包均原生保留 Antigravity 清单与图标
- **GIVEN** 分别以 `--format portable` 与 `--format git` 构建分发包
- **WHEN** 检查分发产物目录与 `npm pack --dry-run` 列表
- **THEN** 两者均包含 `.antigravity-plugin/plugin.json`、`hooks.json` 与 `assets/logo.svg`；`git` 分发包仍省略根 `plugin.json` 以保持 Codex 兼容，且不含 `.spec-dev/` 与 `scripts/tests/`。

### Requirement: 插件级与工作区级 Antigravity Hooks 协议适配

插件根 `hooks.json` SHALL 声明 Antigravity `SessionStart` 提醒；`session-context.mjs` 与 `check-spec-drift.mjs` 在 `--host antigravity` 模式下 SHALL 严格遵守 Antigravity 退出码 `0` + JSON stdout 契约，且不改变 Claude/Codex 默认协议。

#### Scenario: session-context 的 Antigravity 注入、多工作区定位、空工作区跳过与同会话去重
- **GIVEN** 含已跟踪 spec 的 Git 仓库（含双工作区 `workspacePaths: [repoA, repoB]` 且 `repoA`/`repoB` 拥有不同 spec 数量以验证 `cwd` 优先级；以及 `cwd: ""`、`workspacePaths: []` 而进程 cwd 位于含 `.spec-dev/` 插件源码仓的空工作区会话），以及 stdin JSON `{ "hookEventName": "SessionStart", "conversationId": "<unique>", "cwd": "...", "workspacePaths": [...] }`
- **WHEN** 连续两次运行 `node guardrail/session-context.mjs --host antigravity`（进程 cwd 在目标仓库外，并使用隔离 `SPEC_DEV_SESSION_STATE_DIR`）
- **THEN** 首次退出码为 `0` 且 stdout 为合法官方现行 JSON `{"injectSteps":[{"systemMessage":{"systemMessage":"..."}}]}`（含对应目标仓库的 spec 计数与 ADR-0013 口径）；60 秒内同 `conversationId` 第二次触发退出码为 `0` 且 stdout 为 `{}`；空工作区会话（即便进程 cwd 在插件源码仓内）、非 Git 或全部工作区均无 tracked spec 时均退出码 `0` 且 stdout 为 `{}`。

#### Scenario: check-spec-drift 的 Antigravity 编辑拦截、多工作区归属与只读/冲突处理
- **GIVEN** 含 `status: active` 且 `covers: [src/**]` 的 spec 仓库（以及双工作区 `workspacePaths: [repoA, repoB]`、`repo` 与 `repo-other` 同名前缀、嵌套工作区 `[outer, outer/inner]`、仅提供 `cwd`（含仓库根与子目录 `<repo>/packages/sub`）而缺失 `workspacePaths`、Windows 盘符根/UNC 路径与空工作区）
- **WHEN** 向 `node guardrail/check-spec-drift.mjs --hook --host antigravity` 分别传入官方事件结构 `{ hookEventName: "PreToolUse", cwd, workspacePaths, toolCall: { id, name, args } }`：
  1. 现行写工具 `write_file` / `edit_file` 带 `args: { Path: "<repo>/src/app.mjs" }`（含双工作区 `cwd: repoA` 命中第二工作区 `<repoB>/src/app.mjs`、嵌套工作区命中内层仓库、仅有仓库根或子目录 `cwd: <repo>/packages/sub` 无 `workspacePaths` 命中同仓库 `<repo>/src/app.mjs`，spec 未改）；
  2. 同一现行写工具但在工作区已同步修改 spec，或命中 `repo-other` / 仓库外路径，或空工作区相对路径；
  3. 只读工具（现行 `read_file` / `search_web`，兼容 `view_file` / `grep_search`）与未由文件写守卫解析的 `run_command`（均含正常态与 Git 合并冲突未合并索引态）；
  4. 合并冲突态（索引存在未合并条目）下的现行写工具 `write_file` / `edit_file` 命中所属仓库路径；
  5. 兼容分支：已退役旧写工具 `write_to_file` / `replace_file_content` / `multi_replace_file_content` 带 `args: { TargetFile: "src/app.mjs" }`（spec 未改）
- **THEN** (1) 与 (5) 退出码 `0` 且 stdout 为 `{"decision":"deny","reason":"..."}`（含受保护文件路径、所属仓库 spec 路径与解除方式）；(4) 退出码 `0` 且 stdout 为 `{"decision":"deny","reason":"..."}`（含冲突路径、`unmerged index entry` 与先解决合并冲突的提示）；(2) 与 (3) 退出码 `0` 且 stdout 为 `{"decision":"allow"}`。

### Requirement: 守卫安装器幂等支持 `.agents/hooks.json`

`guardrail/install.mjs` SHALL 在安装与重装时将 Antigravity 工作区守卫（`PreToolUse` + `SessionStart`，相对命令基于 `.agents/` 工作目录写作 `node ../scripts/spec-dev/...`）幂等合并入目标仓库 `.agents/hooks.json`，保留用户自定义命名 hook 组与用户显式关闭开关；`session-context.mjs` 健康自检 SHALL 独立识别 `.agents/hooks.json` 对缺失守卫脚本的引用。

#### Scenario: 重装 `.agents/hooks.json` 幂等且保留用户自定义 hook 组
- **GIVEN** 目标仓库 `.agents/hooks.json` 已有用户自定义组 `my-lint`（以及一次将 `spec-dev-guard.enabled` 设为 `false` 的重装场景）
- **WHEN** 连续运行两次 `node guardrail/install.mjs --repo <target> --no-git-hook --no-ci`，并以 `<target>/.agents`（即 `hooks.json` 所在目录）为进程 `cwd` 实跑安装后的命令
- **THEN** `.agents/hooks.json` 写入 `spec-dev-guard` 组（`PreToolUse` matcher 以现行 `write_file|edit_file` 为主并兼容退役旧名，命令为 `node ../scripts/spec-dev/check-spec-drift.mjs --hook --host antigravity`；`SessionStart` 命令为 `node ../scripts/spec-dev/session-context.mjs --host antigravity`，跨平台无 `$()` 子替换），默认启用态与 `enabled: false` 禁用态连续重装后文件内容均逐字节一致、每次重装后 `my-lint` 与原始定义深度相等且用户 `enabled: false` 不被覆盖；以 `.agents/` 为进程 `cwd` 实跑可真实拦截未同步编辑并注入会话提示；在含 tracked spec 且仅存在 `.agents/hooks.json` 的独立仓库中缺失守卫脚本时，`session-context.mjs --explain`（`decision: inject`）检出 `1 health issue` 且正常注入文本包含缺失脚本名，移除 `.agents/hooks.json` 引用后 `decision: inject` 且告警消失。

### Requirement: `check-plugin.mjs --agy-validate` 与 `doctor.mjs` 诊断支持

`check-plugin.mjs` SHALL 在源码仓提供 `--agy-validate`（及强制校验选项 `--require-agy`，CI 必须启用，与 `--codex-validate` 并用时顺序执行两者、互不互斥），包括初始 `agy --version` 探测在内的全部 `agy` 调用均使用先于调用创建的隔离临时环境（探测使用独立临时 HOME 并清理，源码仓/`portable`/`git` 三形态各自独立贯穿 `validate → install → list → SessionStart` 全流程，绝不触碰真实用户 `$HOME/.gemini`），对称执行真实 `agy plugin validate --json` 与报告内容断言（先规范化路径分隔符再过滤已知多工具仓库警告），再在同一隔离环境下执行 `agy plugin install`、`agy plugin list --json` 组件发现（严格断言总列表长度 `=== 1` 且唯一条目为 `spec-dev`）与安装后 `SessionStart` 实跑验证（仅在全部三形态通过且清理正常结束后输出通过摘要，校验失败或清理异常时绝不输出通过摘要）；`doctor.mjs` SHALL 准确检测 Antigravity 平台态（能区分存在与不存在）、与 `check-plugin.mjs` 同口径校验根级 `hooks.json` 声明及 `~/.gemini/` 下 `anysearch` 独立副本。

#### Scenario: `--agy-validate` 校验三种形态、完成隔离安装与组件发现并在缺 CLI 时按模式处理
- **GIVEN** 源码仓与隔离构建的 `portable`、`git` 分发包
- **WHEN** 从源码仓运行 `node scripts/check-plugin.mjs --agy-validate`（及 `--require-agy`、以及与 `--codex-validate` 并用）
- **THEN** 本机存在 `agy` 时：
  1. 初始 `agy --version` 探测在独立临时 HOME 下执行并清理；随后三种形态均**先创建各自独立**的临时 `HOME`/`USERPROFILE`、独立 `SPEC_DEV_SESSION_STATE_DIR`、唯一 `conversationId` 与 `AGY_CLI_DISABLE_AUTO_UPDATE=true`，并在该隔离环境下对源码仓（直接对 `repoRoot`）、`portable` 与 `git` 对称执行 `agy plugin validate --json` 与报告内容断言：加载 `.antigravity-plugin/plugin.json`、发现 `skills === 13` 与 `hooks === 1`（恰好 1 个 hook 组）、0 `error`、0 `no logo` note、0 非豁免 `warning`（`git` 不允许根 `plugin.json` warning），全程绝不读写真实用户 `$HOME/.gemini`；
  2. 三者沿用各自同一隔离环境通过 `agy plugin install`（`source` 安装自排除 `.git`/`.worktrees`/`node_modules`/`.DS_Store` 的源码副本）与 `agy plugin list --json`（严格断言完整列表长度 `=== 1`、唯一条目 `name === "spec-dev"`、版本匹配、`realpath` 落于本次临时 HOME 内、发现全部 13 个 skill 与 `["spec-dev-session"]` hook；`portable`/`git` 安装目录无 `.spec-dev` 或 `scripts/tests` 泄漏），且从安装产物目录作为 `cwd` 实跑其 `hooks.json` `SessionStart` 命令（同样沿用该形态隔离环境）退出码 `0` 并输出合法 `systemMessage`；仅在全部三形态通过且 `finally` 清理临时目录正常结束后输出通过摘要并退出码 `0`；
  3. 当 `agy` 缺失（`ENOENT && path === "agy"`）时，在 `--agy-validate` 校验分支内：未传 `--require-agy` 时在构建前告警并软跳过（退出码 `0`，该分支零次调用 `npm`/`tar`）；传入 `--require-agy` 时在构建前硬失败退出码 `1`（该分支零次调用 `npm`/`tar`）；当 `agy` 存在但缺少 `npm` 或缺少 `tar`，或 `agy` 校验/安装失败，或存在任意 `error`/未豁免 `warning`/hook 组数不等于 `1`/列表含额外插件条目，或临时目录清理异常时，均输出明确阶段诊断、绝不输出通过摘要并退出码 `1`；当 `--require-agy` 单独使用或 `--agy-validate` 与非默认 `--root` 混用时，输出明确参数错误并退出码 `2`；当 `--codex-validate` 与 `--agy-validate` 并用时两者顺序执行（前序 Codex 校验按既有流程独立构建 Git 包并在通过或软跳过后，仍执行 `agy` 校验并传播其失败）。

#### Scenario: doctor 报告 Antigravity 平台、hooks 声明与副本
- **GIVEN** 分别构造空 `DOCTOR_HOME`、含 `~/.gemini/antigravity-cli` 或 `~/.gemini/config/plugins`（及 `~/.gemini/config/skills/anysearch`）的隔离 `DOCTOR_HOME`，以及包含合法 Claude/Codex hooks（基线退出码 `0`）的独立隔离插件根
- **WHEN** 运行 `node scripts/doctor.mjs --json --root <fakePlugin>` 并对根级 `hooks.json` 做“完整 → 缺失 / 组名错误 / 禁用 / 命令错误 / 脚本缺失 → 恢复”变异
- **THEN** 空 `DOCTOR_HOME` 下 `report.platform.antigravity === false`，存在任一 Antigravity 目录时 `report.platform.antigravity === true`；基线完整时 `report.hooks.agyDeclarative === "ok"` 且退出码 `0`，删去根级 `hooks.json` 变为 `"missing"`、组名/禁用/命令/脚本异常变为非 `"ok"` 且均退出码 `1`，恢复合法 `hooks.json` 与目标脚本后恢复 `"ok"` 且退出码 `0`；`report.anysearch.duplicates` 检出 `~/.gemini/config/skills/anysearch`。

### Requirement: 跨操作系统与跨版本 CI 矩阵、权限收敛、提交绑定及文档同步

`.github/workflows/test.yml` 与 `.github/workflows/distribution.yml` SHALL 配置覆盖 Linux（`ubuntu-22.04`、`ubuntu-24.04`）、macOS（`macos-15`、`macos-26`）与 Windows（`windows-2022`、`windows-2025`）的校验矩阵，安装 `agy` 并以独立步骤执行 `--agy-validate --require-agy`、`validate-skills --size-only`、`check-openai-sync` 与各自测试集；`scripts/build-distribution.mjs` SHALL 原生兼容 Windows 打包链路并支持环境注入；发布工作流 SHALL 将全部前置校验（含 `prepare`、Codex 校验与 6 组矩阵）收敛为只读权限（全部 checkout 设 `persist-credentials: false`，禁止 job 级凭据与持久化 `.git/config`），在 `push` 事件下绑定触发提交 `github.sha` 并在 `workflow_dispatch` 下冻结显式 tag 提交、经 `$GITHUB_OUTPUT` 映射为 `prepare.outputs.sha` 供下游检出与非空核验，使全部只读校验与单独持写权限的单次发布（同样关闭默认凭据持久化、仅在必要的远端读/写步骤通过步骤级临时认证按需供凭据且不运行校验测试）共享同一不可变提交 SHA（发布前按附注/轻量 tag 规则两次复核远端 tag 指向）；仓库多宿主文档 SHALL 同步覆盖 Antigravity 现行协议与命令调用方式。

#### Scenario: 发布流水线权限收敛、提交绑定、矩阵前置与单次发布解耦
- **GIVEN** `.github/workflows/distribution.yml` 与 `.github/workflows/test.yml`
- **WHEN** 检查工作流定义并运行 `distribution.test.mjs` 与 `release-publish.test.mjs`
- **THEN** 两份工作流均包含上述 6 个 Runner 矩阵项、Unix 显式 `shell: bash` + `set -euo pipefail` 执行 `install.sh`（`$HOME/.local/bin`）、Windows 执行 `install.ps1`（`$env:LOCALAPPDATA\agy\bin`）、独立步骤核验 `Get-Command agy`/`command -v agy` 与 `agy --version`、Windows 检出前配置 `core.autocrlf false`、原生校验与两项静态检查（`validate-skills --size-only`、`check-openai-sync`）拆为独立步骤并强制 `--agy-validate --require-agy`；`distribution.yml` 顶层与 `prepare` / `validate-codex` / `validate-matrix` 全部前置 job 权限均为 `contents: read`（全部 4 个 job 的 checkout 均带 `persist-credentials: false`，无 job 级凭据，仅在必要的远端读/写步骤经步骤级临时认证按需传入且保留无 token 本地裸仓路径），`prepare` 在 `push` 事件检出 `github.sha` 并校验远端 tag 解析结果等于 `github.sha`、在 `workflow_dispatch` 检出 `refs/tags/<inputs.tag>` 并冻结该 SHA（均核验 `RELEASE_TAG` 与 `package.json` 版本一致，经 `id: resolve` 写入 `$GITHUB_OUTPUT` 映射为 `outputs.tag` / `outputs.sha`），`validate-codex`（运行 Codex 安装、`--codex-validate` 与发版单测）、`validate-matrix` 与单独持 `permissions: { contents: write }` 的 `distribute`（`needs: [prepare, validate-codex, validate-matrix]`，仅负责构建与发布，不运行 Codex 安装或前置校验测试）统一检出并核验非空 `needs.prepare.outputs.sha`，`distribute` 按 `Build → Verify dist → Publish dist → Upload artifact → Verify Release → Publish Release` 顺序在两次独立步骤中复核远端 tag（优先 peeled `^{}`，兼容轻量 tag）仍指向该 SHA，并保持单次发布 `dist` 与 GitHub Release；`README.md`、`README.zh-CN.md`（含运行时依赖表与维护者参考节 L265–294：六处版本同步、本地 `agy` 软跳过与 CI `--require-agy`、Linux/macOS 全量 `npm test` vs Windows 精选跨平台测试集及 `distribution.yml` 矩阵门禁说明）、`host-compat.md`、`plugin-root.md`（含 Windows 绝对路径与 Antigravity 脚本调用方式）、`guardrail/README*.md`、`AGENTS.md`、`check-plugin.mjs` 与 `validate-output.mjs` 帮助文本均按职责同步更新。
