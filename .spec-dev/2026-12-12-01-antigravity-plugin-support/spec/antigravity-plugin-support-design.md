# Antigravity（agy）插件完整支持 设计

## 目标与成功标准

> 原始需求：增加对agy plugin 的支持（澄清确认：完整原生支持——含 `.antigravity-plugin/plugin.json`、根级 `hooks.json`、`guardrail/install.mjs` `.agents/hooks.json`、协议适配、1:1 `assets/logo.svg` 与 Marketplace 字段、`--agy-validate` 接入本地/发版/CI，并在 CI 增加不同操作系统与不同系统版本矩阵运行）。

让 `spec-dev` 成为 Google Antigravity（`agy` CLI / Antigravity App / IDE）的一等原生插件：无论是源码仓、`portable` 归档还是 `dist` Git 分支，均可通过 `agy plugin install` 原生加载全部 13 个 skill 与 `SessionStart` 提示；目标仓库安装漂移守卫后可在 Antigravity 中同步获得编辑时拦截与会话提示；并通过多操作系统 × 多系统版本 CI 矩阵持续校验。

**成功标准**：
1. 源码仓、`portable` 分发包与 `git` 分发包均通过 `node scripts/check-plugin.mjs --agy-validate`（零 error、零非预期 warning、零 `no logo` note），且不破坏现有 Claude Code、Codex、Pi 与 Agent Plugins 1.0.0 支持。
2. `session-context.mjs --host antigravity` 与 `check-spec-drift.mjs --hook --host antigravity` 严格遵守 Antigravity 退出码 `0` + JSON stdout 协议，`guardrail/install.mjs` 幂等写入/合并 `.agents/hooks.json`。
3. `.github/workflows/test.yml` 与 `.github/workflows/distribution.yml` 覆盖 `ubuntu-22.04`、`ubuntu-24.04`、`macos-15`、`macos-26`、`windows-2022`、`windows-2025` 六组合矩阵，全量本地 `npm test` 与三项静态校验全部通过。

## 非目标

- 不为 Antigravity 新增独立 MCP 服务器（`mcp_config.json`）或破坏“skill 仅依赖 `skills/`、零外部 MCP 依赖”的约束（ADR-0003）。
- 不把 `commands/` 复制改写成重复的 `skills/`（`/doctor`、`/status` 仍按插件脚本调用；文档说明在 Antigravity 下的调用方式）。
- 不在目标仓库 `.agents/hooks.json` 注册阻断型 `Stop` hook（与 Codex 一致，避免既有工作区漂移锁死只读对话）。
- 不在本次改写与 Antigravity 无关的历史 POSIX-only 测试（如 `visual-path.test.sh`）去兼容 Windows cmd。
- 不替用户执行发版（`scripts/release.mjs`）、打 tag 或推送远端。

## 关键决策

- **支持深度**（用户明确决定）：完整原生支持，覆盖插件清单、根级 `hooks.json`、仓库级 `.agents/hooks.json` 守卫安装、协议适配、诊断校验与文档。
- **清单与图标**（用户明确决定 + 官方 `build-plugins` 规范）：清单置于 `.antigravity-plugin/plugin.json`（保留根级 `plugin.json` 给 Agent Plugins 1.0.0，`dist` 分支删除根 `plugin.json` 后仍由 `.antigravity-plugin/plugin.json` 承接 Antigravity）；新增 `assets/logo.svg`（1:1 方形双主题可读图标）并补齐 `displayName`、`suggestedPrompts`（3 条）等字段；版本号同步扩展为 6 处。
- **CLI 与 Hook 调用契约**（代理设计，基于官方 `docs/hooks` 与 `docs/build-plugins`）：
  - `node scripts/check-plugin.mjs --agy-validate`：
    - 正常：`portable` 与 `git` 分发包经 `agy plugin validate --json` 均无 `error` 且无允许列表外的 `warning`，退出码 `0` 并打印通过摘要。
    - `agy` 缺失（`ENOENT`）：打印告警并软跳过（退出码 `0`）；其他错误或存在非法 finding：输出完整诊断并退出码 `1`。
  - `node guardrail/session-context.mjs --host antigravity`：
    - 正常注入：读 stdin `{ conversationId, workspacePaths }`，输出 `{"injectSteps":[{"ephemeralMessage":"..."}]}`，退出码 `0`；去重窗口内同会话重复触发、非 Git 或无 tracked spec 时输出 `{}`，退出码 `0`；`--explain` 仍输出诊断文本且只读不写盘。
  - `node guardrail/check-spec-drift.mjs --hook --host antigravity`：
    - 正常放行（只读工具 / 未覆盖路径 / spec 已同步 / 仓库外路径）：输出 `{"decision":"allow"}`，退出码 `0`。
    - 漂移阻断（写工具命中 `active` spec `covers` 且 spec 未同步，或冲突态未合并索引）：输出 `{"decision":"deny","reason":"..."}`，退出码 `0`（不返回非零，防止 Antigravity fail-open）。
- **校验与多 OS 矩阵策略**（用户明确决定 + GitHub 2026 Runner 规范）：
  - `check-plugin.mjs` 默认无条件用 `scripts/schemas/antigravity-plugin-1.0.0.json` 校验 `.antigravity-plugin/plugin.json` 并校验根级 `hooks.json`；显式 `--agy-validate` 调本机 `agy` 并按官方建议过滤多工具已知警告（`AGENTS.md`、`commands`、`hooks/hooks.json` 及被遮蔽的 `plugin.json`）。
  - `release.mjs` 发版预检调用 `check-plugin.mjs --codex-validate --agy-validate`。
  - `test.yml` 与 `distribution.yml`（前置 `validate-matrix` job，`distribute` 通过 `needs` 单次发布）采用 6 组 Runner 矩阵：`ubuntu-22.04`、`ubuntu-24.04`、`macos-15`、`macos-26`、`windows-2022`、`windows-2025`，全部安装 `agy` 并跑 `--agy-validate`；Linux/macOS 跑全量 `npm test`，Windows 跑原生跨平台单测集。

## 行为规范

### Requirement: Antigravity 原生清单、图标与六处版本同步

插件 SHALL 提供符合官方 Antigravity v1 schema 的 `.antigravity-plugin/plugin.json` 与 1:1 图标 `assets/logo.svg`，纳入 `npm`/`portable`/`git` 全部发版产物，且 `check-plugin.mjs` 与 `release.mjs` SHALL 将其纳入 6 处版本号同步与无条件 schema 校验。

#### Scenario: 六处清单版本同步与离线 schema 校验
- **GIVEN** 仓库包含 `.claude-plugin/plugin.json`、`.claude-plugin/marketplace.json`、`.codex-plugin/plugin.json`、`.antigravity-plugin/plugin.json`、根 `plugin.json` 与 `package.json`
- **WHEN** 运行 `node scripts/check-plugin.mjs`
- **THEN** 六处版本号一致、`.antigravity-plugin/plugin.json` 通过 `antigravity-plugin-1.0.0` schema 校验、`assets/logo.svg` 存在、且任意字段越界或版本失步均退出码 `1`。

#### Scenario: portable 与 git 分发包均原生保留 Antigravity 清单与图标
- **GIVEN** 分别以 `--format portable` 与 `--format git` 构建分发包
- **WHEN** 检查分发产物目录与 `npm pack --dry-run` 列表
- **THEN** 两者均包含 `.antigravity-plugin/plugin.json`、`hooks.json` 与 `assets/logo.svg`；`git` 分发包仍省略根 `plugin.json` 以保持 Codex 兼容，且不含 `.spec-dev/` 与 `scripts/tests/`。

### Requirement: 插件级与工作区级 Antigravity Hooks 协议适配

插件根 `hooks.json` SHALL 声明 Antigravity `SessionStart` 提醒；`session-context.mjs` 与 `check-spec-drift.mjs` 在 `--host antigravity` 模式下 SHALL 严格遵守 Antigravity 退出码 `0` + JSON stdout 契约，且不改变 Claude/Codex 默认协议。

#### Scenario: session-context 的 Antigravity 注入、静默跳过与同会话去重
- **GIVEN** 一个包含已跟踪 spec 的 Git 仓库，以及 stdin JSON `{ "conversationId": "conv-1", "workspacePaths": ["<repo>"] }`
- **WHEN** 连续两次运行 `node guardrail/session-context.mjs --host antigravity`（进程 cwd 在仓库外）
- **THEN** 首次退出码为 `0` 且 stdout 为合法 JSON `{"injectSteps":[{"ephemeralMessage":"..."}]}`（含 spec 计数与 ADR-0013 口径）；60 秒内第二次触发退出码为 `0` 且 stdout 为 `{}`；非 Git 或无 tracked spec 目录同样退出码 `0` 且 stdout 为 `{}`。

#### Scenario: check-spec-drift 的 Antigravity 编辑拦截与只读/冲突放行
- **GIVEN** 一个包含 `status: active` 且 `covers: [src/**]` 的 spec 仓库
- **WHEN** 向 `node guardrail/check-spec-drift.mjs --hook --host antigravity` 分别传入：
  1. 写工具 `write_to_file` / `replace_file_content` / `multi_replace_file_content` 命中 `src/app.mjs`（spec 未改）；
  2. 同一写工具但在工作区已同步修改 spec；
  3. 只读工具 `view_file` / `grep_search`（含 Git 合并冲突未合并索引状态）
- **THEN** (1) 退出码 `0` 且 stdout 为 `{"decision":"deny","reason":"..."}`（含 spec 路径与解除方式）；(2) 与 (3) 退出码 `0` 且 stdout 为 `{"decision":"allow"}`。

### Requirement: 守卫安装器幂等支持 `.agents/hooks.json`

`guardrail/install.mjs` SHALL 在安装与重装时将 Antigravity 工作区守卫（`PreToolUse` + `SessionStart`）幂等合并入目标仓库 `.agents/hooks.json`，保留用户自定义命名 hook 组。

#### Scenario: 重装 `.agents/hooks.json` 幂等且保留用户自定义 hook 组
- **GIVEN** 目标仓库 `.agents/hooks.json` 已有用户自定义组 `my-lint`
- **WHEN** 连续运行两次 `node guardrail/install.mjs --repo <target> --no-git-hook --no-ci`
- **THEN** `.agents/hooks.json` 写入 `spec-dev-guard` 组（含 `PreToolUse` 与 `SessionStart`，命令路径跨平台无 `$()` 子替换），两次运行后文件内容一致，且 `my-lint` 组完整保留。

### Requirement: `check-plugin.mjs --agy-validate` 与 `doctor.mjs` 诊断支持

`check-plugin.mjs` SHALL 提供 `--agy-validate` 对 `portable` 与 `git` 分发包执行真实 `agy plugin validate --json` 并过滤已知多工具仓库警告；`doctor.mjs` SHALL 检测 Antigravity 平台态、根级 `hooks.json` 声明及 `~/.gemini/` 下 `anysearch` 独立副本。

#### Scenario: `--agy-validate` 识别真实错误、过滤他端预期警告并在缺 CLI 时软跳过
- **GIVEN** 隔离构建的 `portable` 与 `git` 分发包
- **WHEN** 运行 `node scripts/check-plugin.mjs --agy-validate`
- **THEN** 本机存在 `agy` 时对两类包均加载 `.antigravity-plugin/plugin.json`（发现 13 个 skill、1 个 hook 组、0 个 `no logo` note），过滤已知他端文件警告后退出码 `0`；若 `agy` 缺失（`ENOENT`）则打印提示并软跳过（退出码 `0`）；若存在任意 `error` 或未豁免 `warning` 则退出码 `1`。

#### Scenario: doctor 报告 Antigravity 平台、hooks 声明与副本
- **GIVEN** 隔离 `DOCTOR_HOME` 下存在 `~/.gemini/config/skills/anysearch` 与缺失根级 `hooks.json` 的隔离插件根
- **WHEN** 运行 `node scripts/doctor.mjs --json --root <fakePlugin>`
- **THEN** `report.platform.antigravity` 为布尔值，`report.hooks.agyDeclarative` 报告 `"missing"` 并使退出码为 `1`，`report.anysearch.duplicates` 检出 `~/.gemini/config/skills/anysearch`。

### Requirement: 跨操作系统与跨版本 CI 矩阵及文档同步

`.github/workflows/test.yml` 与 `.github/workflows/distribution.yml` SHALL 配置覆盖 Linux（`ubuntu-22.04`、`ubuntu-24.04`）、macOS（`macos-15`、`macos-26`）与 Windows（`windows-2022`、`windows-2025`）的校验矩阵安装 `agy` 并执行 `--agy-validate`；发布动作 SHALL 仅在矩阵全绿后单次执行；仓库多宿主文档 SHALL 同步覆盖 Antigravity。

#### Scenario: 发布流水线矩阵前置与单次发布解耦
- **GIVEN** `.github/workflows/distribution.yml` 与 `.github/workflows/test.yml`
- **WHEN** 检查工作流定义并运行 `distribution.test.mjs` 与 `release-publish.test.mjs`
- **THEN** 两份工作流均包含上述 6 个 Runner 矩阵项、按 OS 分支执行 `install.sh` / `install.ps1` 并运行 `--agy-validate`；`distribution.yml` 的 `distribute` job 声明 `needs` 依赖矩阵 job 且保持单次发布 `dist` 与 GitHub Release；`README.md`、`README.zh-CN.md`、`host-compat.md`、`plugin-root.md`、`guardrail/README*.md`、`AGENTS.md` 均同步登记 Antigravity。
