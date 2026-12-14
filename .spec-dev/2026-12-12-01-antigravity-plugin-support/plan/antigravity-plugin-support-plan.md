# Antigravity（agy）插件完整支持 实施计划

> **执行方式**：用 executing-plans skill 逐任务执行；没有该 skill 的环境从任务 1 起按序执行。进度只看本文件的复选框，完成一步勾一步。
>
> **偏差处理**：小偏差（路径笔误、意图明确的遗漏）就地修正并记入执行记录；接口、数据结构等契约级偏差停下问计划作者，不猜着改。
>
> **计划格式**：9.3

**目标**：为 `spec-dev` 补齐 Google Antigravity（`agy` CLI / App / IDE）完整原生插件支持，覆盖 `.antigravity-plugin/plugin.json`、1:1 图标 `assets/logo.svg`、插件根 `hooks.json`、工作区 `.agents/hooks.json` 守卫安装、hooks 协议适配、`doctor` 与 `check-plugin --agy-validate` 校验、6 组合跨操作系统 × 跨系统版本 CI 矩阵以及全套多宿主文档。

**Spec**：`.spec-dev/2026-12-12-01-antigravity-plugin-support/spec/antigravity-plugin-support-design.md`

**非目标与全局约束**：

- 不引入任何外部 MCP 服务器（`mcp_config.json`），保持 ADR-0013（skill 仅依赖 `skills/`、零外部 MCP 依赖）。
- 不把 `commands/` 复制改写成重复的 `skills/`；不在目标仓库 `.agents/hooks.json` 安装阻断型 `Stop` hook（与 Codex 对齐）。
- 不修改五处现有清单版本号数值本身（保持 `9.4.0`，新增 `.antigravity-plugin/plugin.json` 同为 `9.4.0`），不手改 `CHANGELOG.md`、不发版、不打 tag、不推送远端。
- 保持 Claude Code、Codex、Grok Build、Pi、Agent Plugins 1.0.0 既有协议与分发行为零回归（`git` 分发包仍删除根 `plugin.json` 兼容 Codex 0.164.0 hooks，但保留 `.antigravity-plugin/plugin.json`）。
- 不改写与 Antigravity 无关的历史 POSIX-only 测试（如 `visual-path.test.sh`、`validate-skills.test.mjs`）以迁就 Windows cmd；Windows CI 矩阵在检出前配置 `core.autocrlf false` 并跑原生跨平台单测集。
- **获批更新的既有测试夹具与断言**（随 6 处版本同步、根级 `hooks.json` 与目标脚本校验、`release.mjs` 传入 `--agy-validate` 与 Windows 跨平台兼容同步更新）：
  1. `scripts/tests/manifests.test.mjs`：`五处版本号一致` 扩展为 6 处（加入 `.antigravity-plugin/plugin.json`）。
  2. `scripts/tests/release-hooks.test.mjs`：`versionFiles` 列表补入 `.antigravity-plugin/plugin.json`；`check-plugin --root` 夹具补入 `.antigravity-plugin/plugin.json`、`hooks.json`、`assets/logo.svg` 与目标脚本 `guardrail/session-context.mjs`；发版断言 `args: ['--codex-validate']` 更新为 `['--codex-validate', '--agy-validate']`，并补充 `--agy-validate` 单独失败时的回滚断言。
  3. `scripts/tests/validate-keywords.test.mjs`：`check-plugin.mjs --root` 夹具补入 `.antigravity-plugin/plugin.json`、`hooks.json`、`assets/logo.svg` 与目标脚本 `guardrail/session-context.mjs`；既有的软链 CLI 测试在 Windows 无创建软链权限（`EPERM`）时条件跳过以保证跨平台执行稳定。
  4. `scripts/tests/doctor.test.mjs`：为既有的 Codex 缺失隔离夹具（L108–137）补齐合法根级 `hooks.json` 并断言 `agyDeclarative === "ok"`（避免缺根级 `hooks.json` 掩盖 `codexDeclarative === "missing"` 对退出码 `1` 的独立证明力）；同时新增含合法 Claude/Codex hooks、根级 `hooks.json` 与 `guardrail/session-context.mjs` 的独立隔离插件根夹具（基线退出码 `0`），验证 `platform.antigravity`（正反两态）与 `hooks.agyDeclarative` 的完整变异。
  5. `scripts/tests/distribution.test.mjs`：分发包文件列表补入 `.antigravity-plugin/plugin.json`、`hooks.json`、`assets/logo.svg`、`scripts/lib/agy-hooks-manifest.mjs`、`scripts/lib/agy-plugin-check.mjs`、`scripts/schemas/antigravity-plugin-1.0.0.json`；验证 `distribution.yml` 权限收敛（顶层/`prepare`/`validate-codex`/`validate-matrix` 全部前置 job 为 `contents: read`，全部 4 个 job 的 checkout 均带 `persist-credentials: false`，无 job 级凭据或持久化 `.git/config`，仅 `distribute` 为 `contents: write` 且不运行 Codex 安装或前置校验测试，仅允许必要的远端读/写步骤经步骤级临时认证按需传入并保留无 token 本地裸仓路径）、`prepare` 区分 `push`（检出 `github.sha` 并校验远端 tag 等于 `github.sha`）与 `workflow_dispatch`（冻结显式 tag SHA，且覆盖触发 `GITHUB_SHA !== 目标 tag SHA`）及 `$GITHUB_OUTPUT` → `prepare.outputs.sha` 映射与下游非空核验、发布前两次独立远端 tag 复核（附注 peeled `^{}` / 轻量）与完整步骤顺序、全 job 无 job 级 `${{ runner.` 与单 job 发布约束。

**架构与关键取舍**：

- 清单置于 `.antigravity-plugin/plugin.json`、组件与 `hooks.json` 置于插件根（官方多工具仓库规范，spec「关键决策」），保证源码仓、`portable` 与 `git` 三形态共存且互不冲突；`scripts/schemas/antigravity-plugin-1.0.0.json` 保持官方原样快照，通用 Marketplace 附加规则与 `spec-dev` 专属固定字段（`logo === "assets/logo.svg"`、3 条 `suggestedPrompts`）均在 `check-plugin.mjs` 校验。
- 复用单一 `guardrail/session-context.mjs` 与 `guardrail/check-spec-drift.mjs`，通过 `--host antigravity` 适配现行官方 JSON 协议（`SessionStart` 用 `injectSteps[].systemMessage`，`PreToolUse` 以 `write_file`/`edit_file`/`read_file` 与 `toolCall.args.Path` 为主并兼容退役旧名，空工作区不回退插件进程目录，按 `path.relative()` 判定多工作区与盘符根/UNC 归属）与退出码 `0` 契约，不复制脚本副本；按 Antigravity hook 执行目录契约，插件根 `hooks.json` 用 `node ./guardrail/...`，工作区 `.agents/hooks.json` 用 `node ../scripts/spec-dev/...`；根级 `hooks.json` 校验抽取为共享纯函数 `scripts/lib/agy-hooks-manifest.mjs` 供 `check-plugin.mjs` 与 `doctor.mjs` 共用。
- `scripts/build-distribution.mjs` 扩展 `env`、`tempDir` 与可选透传 `spawnImpl` 选项并贯通 `npm`/`tar` 子进程，Windows 下按注入 `env` 的 `PATH` 严格解析 `npm.cmd`（不接受 `npm.exe`，亦不回退 `env.npm_execpath`）并优先直接用 `process.execPath` 执行同源 `npm-cli.js`（无同源入口时按大小写无关 `ComSpec` 回退 `cmd.exe /d /s /c` 并经单次展开环境变量传参 + `windowsVerbatimArguments: true` 保真 `%NAME%`/`&`/空格/中文），`tar` 在 Windows 下同样严格按注入 `PATH` 解析绝对路径 `tar.exe` 并以相对文件名在临时目录解压；`check-plugin.mjs --agy-validate [--require-agy]`（与 `--codex-validate` 并用时顺序执行互不互斥）先在独立临时 HOME 下探测 `agy --version`（探测后即清理），再为源码仓、`portable`、`git` 三形态各自预先创建独立隔离临时环境（贯穿 `validate → install → list → SessionStart`，绝不触碰真实 `$HOME/.gemini`），对称执行官方校验 + 报告断言 + 隔离安装/列表长度唯一性检查/`SessionStart` 实跑（仅在全部通过且 `try/finally` 清理正常结束后打印通过摘要，校验失败或清理异常时绝不输出）；`distribution.yml` 拆为只读 `prepare`（`push` 检出 `github.sha` 并校验远端 tag 等于 `github.sha`，`workflow_dispatch` 冻结显式 tag SHA）→ 并行只读 `validate-codex`（Codex 安装 + `--codex-validate` + 发版单测）与只读 6 组合 `validate-matrix`（三项独立静态检查 + Antigravity 专项单测）→ 单独持写权限的单次 `distribute`（同样 `persist-credentials: false`，仅构建与发布，在构建后/`Publish filtered Git branch` 前及 `upload-artifact` 后/`Publish GitHub Release` 前两次复核远端 peeled/轻量 tag 指向同一 SHA），且两份工作流所有原生命令均拆为独立 step。

**界面定稿**：无

**测试命令**：

- 单个测试：`node --test scripts/tests/<名称>.test.mjs`
- 快检：`node scripts/check-plugin.mjs && node scripts/validate-skills.mjs --size-only && node scripts/check-openai-sync.mjs`
- 受影响范围：`node --test scripts/tests/validate-keywords.test.mjs scripts/tests/manifests.test.mjs scripts/tests/distribution.test.mjs scripts/tests/release-hooks.test.mjs scripts/tests/release-publish.test.mjs scripts/tests/hook-protocol.test.mjs scripts/tests/agy-hook-protocol.test.mjs scripts/tests/agy-plugin-check.test.mjs scripts/tests/drift-guard.test.mjs scripts/tests/session-explain.test.mjs scripts/tests/guard-install.test.mjs scripts/tests/doctor.test.mjs scripts/tests/plugin-root.test.mjs scripts/tests/host-compat.test.mjs scripts/tests/status-entry.test.mjs`
- 全量：`npm test`

**收尾预先决定**：做完再问

---

## 任务导航

| 任务 | 依赖 | 消费接口 | 产出接口 |
|---|---|---|---|
| T01 Antigravity 清单、图标、三层校验与六处版本同步 | — | — | `.antigravity-plugin/plugin.json`、`assets/logo.svg`、`scripts/schemas/antigravity-plugin-1.0.0.json`（官方原样快照）、`validate-output.mjs`（支持 `anyOf`/`oneOf`）、6 处版本同步与 Marketplace/`spec-dev` 专属校验的 `check-plugin.mjs`/`release.mjs` |
| T02 Antigravity Hooks 现行协议适配、多工作区定位与插件根 `hooks.json` | T01 | `.antigravity-plugin/plugin.json`、`scripts/check-plugin.mjs` | 根级 `hooks.json`、`scripts/lib/agy-hooks-manifest.mjs`（`inspectAntigravityHooksManifest`）、`session-context.mjs --host antigravity`（`systemMessage` + 多工作区 + 空工作区保护）、`check-spec-drift.mjs --hook --host antigravity`（`write_file`/`edit_file` + `Path` + `path.relative` 多工作区 + 旧名兼容）、`check-plugin.mjs` 根 `hooks.json` 校验 |
| T03 守卫安装器接入 `.agents/hooks.json` 与 `doctor.mjs` 诊断扩展 | T02 | `session-context.mjs --host antigravity`、`check-spec-drift.mjs --hook --host antigravity`、根级 `hooks.json`、`scripts/lib/agy-hooks-manifest.mjs` | `guardrail/templates/antigravity-hooks.json`、幂等合并 `.agents/hooks.json` 的 `guardrail/install.mjs`、带 `platform.antigravity` 与共享口径 `hooks.agyDeclarative` 的 `scripts/doctor.mjs` |
| T04 Windows 打包兼容、`--agy-validate` 三形态校验与权限收敛的 6 组合 CI 矩阵 | T01, T02 | `.antigravity-plugin/plugin.json`、`assets/logo.svg`、根级 `hooks.json`、`scripts/check-plugin.mjs` | 支持 `env`/`tempDir`/`spawnImpl` 与 Windows 严格 `npm.cmd`/`tar.exe` 解析的 `scripts/build-distribution.mjs`、`scripts/lib/agy-plugin-check.mjs`（`probeAgyCli` / `assertAgyValidationReport` / `runAgyValidate` / `installAndVerifyAgyPlugin` / `runOfficialAgyValidateCheck`）、`check-plugin.mjs --agy-validate [--require-agy]`、`release.mjs` 双校验、独立 step 的 6 组矩阵 `test.yml` 与 `push` SHA 绑定 + 全只读前置（`prepare`/`validate-codex`/`validate-matrix`）+ 双点 tag 复核 + 凭据收敛的 `distribution.yml` |
| T05 多宿主与用户文档全量同步 | T03, T04 | T01–T04 全部清单、hooks、安装器、诊断与 CI 行为 | 更新后的 `host-compat.md`、`plugin-root.md`、`commands/doctor.md`、`guardrail/README*.md`、`guardrail/templates/*.snippet`、`README*.md`、`AGENTS.md` |

---

### 任务 1：Antigravity 清单、图标、三层校验与六处版本同步

**交付与验证**：打通 Antigravity 原生插件的第一条端到端闭环——提供符合官方 v1 schema 与 Marketplace 规范的 `.antigravity-plugin/plugin.json` 与 1:1 方形图标 `assets/logo.svg`，在 `validate-output.mjs` 补齐 `anyOf`/`oneOf` 支持并原样引入 vendored `antigravity-plugin-1.0.0.json`，将 6 处版本号同步、官方 schema 校验、通用 Marketplace 附加规则与 `spec-dev` 专属固定约束（`logo === "assets/logo.svg"`、恰好 3 条 `suggestedPrompts`）接入 `check-plugin.mjs`、`release.mjs` 与 `package.json` 分发白名单。覆盖 spec Requirement「Antigravity 原生清单、图标与六处版本同步」的 2 个 Scenario。

**文件**：

- 创建：`.antigravity-plugin/plugin.json`
- 创建：`assets/logo.svg`
- 创建：`scripts/schemas/antigravity-plugin-1.0.0.json`（原样保存官方 `https://antigravity.google/schemas/v1/plugin.json` 快照，不篡改上游约束）
- 修改：`scripts/validate-output.mjs`（`validate` 新增 `anyOf` 与 `oneOf` 关键字支持，并同步更新 `printUsage()` 支持关键字说明）
- 修改：`scripts/schemas/README.md`（更新关键字表与 `## 契约清单` 登记 `antigravity-plugin-1.0.0`）
- 修改：`package.json`（`"files"` 补入 `.antigravity-plugin/`、`assets/logo.svg`）
- 修改：`scripts/check-plugin.mjs`（`assertManifestVersionsInSync` 扩展为 6 处，新增 `assertAntigravityPluginSchema` 执行三层校验：官方原样 schema + 通用 Marketplace 附加规则与本地 1:1 SVG + `spec-dev` 专属固定字段，同步更新 `printUsage()` 为六处清单）
- 修改：`scripts/release.mjs`（`versionedFiles` 加入 `.antigravity-plugin/plugin.json` 并在 `main()` 中调用 `writeVersionField` 同步版本）
- 测试：`scripts/tests/validate-keywords.test.mjs`、`scripts/tests/manifests.test.mjs`、`scripts/tests/distribution.test.mjs`、`scripts/tests/release-hooks.test.mjs`

**接口**：

- 消费：无
- 产出：
  - `validate(value, schema, pathLabel, errors)` 支持 `anyOf`、`oneOf`
  - `validateFileAgainstSchema("antigravity-plugin-1.0.0", filePath) -> Array<{path, expected, actual}>`
  - `.antigravity-plugin/plugin.json`（含 `name`/`displayName`/`version`/`description`/`logo`/`suggestedPrompts`/`author`/`homepage`/`repository`/`license`/`keywords`）与 `assets/logo.svg`（1:1 方形 `viewBox="0 0 128 128"`）

- [x] **步骤 1：写失败测试**

  1. `scripts/tests/validate-keywords.test.mjs`：
     - 新增 `validate 支持 anyOf 与 oneOf 组合关键字`：测 `author` 的 `anyOf` 接受字符串或合法 `{name, url}` 对象、拒绝数字或带未知键对象；测 `skills` 的 `oneOf` 接受非空字符串或非空字符串数组、拒绝数字、空串 `""` 与含空白项 `[""]`；另测显式 `oneOf` 命中 0 分支或同时命中 2 分支时均报错；同时断言运行无参数 `node scripts/validate-output.mjs` 的帮助输出包含 `anyOf` 与 `oneOf`；
     - 新增 `Scenario: 六处清单版本同步、官方 Schema 与 Marketplace 附加校验`（显式区分三层规则）：
       - **官方原始 Schema 层**：对真实 `.antigravity-plugin/plugin.json` 调用 `validateFileAgainstSchema("antigravity-plugin-1.0.0", ...)` 返回 `[]`；对临时 JSON 传入官方 schema 明确非法输入（如 `name: "bad/name"`、`suggestedPrompts` 含 4 条超 `maxItems: 3`、非法 `logo` 后缀/URL、未知顶层键）断言 `validateFileAgainstSchema` 返回非空错误；并显式断言官方快照保持上游语义（`Spec_Dev` 与 `skills: []` 在纯官方 schema 层返回 `[]`，防止篡改官方快照或擅加 `minItems`）；
       - **通用 Marketplace + 本插件专属层**：先构造完整合法 `spec-dev` 夹具运行 `check-plugin.mjs --root <tmp>` 断言退出码 `0`（基线），再逐字段单点变异并同时断言非 `0` 退出与对应错误来源诊断：
         - `name: "Spec_Dev"`（违反严格 kebab-case）；
         - `author: {}`（缺少非空 `author.name`）；
         - `suggestedPrompts` 含 4 条（超过上限）；
         - `suggestedPrompts` 仅 2 条（`spec-dev` 专属层要求恰好 3 条）；
         - `logo: "assets/other.svg"`（合法 1:1 SVG 但违反 `spec-dev` 专属层固定 `assets/logo.svg`）；
         - `logo: "assets/logo.png"`（非 `.svg` 绕过本地 SVG 校验）；
         - `logo: "../escape.svg"`（路径穿越插件根）；
         - `logo` 指向不存在文件；
         - `logo` 指向非正方形 SVG（`viewBox="0 0 200 100"`）与过小 SVG（`viewBox="0 0 64 64"`）；
       - 同步更新原有 `check-plugin.mjs --root` 夹具补上合法 `.antigravity-plugin/plugin.json` 与合法 1:1 `assets/logo.svg`；
     - 为既有软链 CLI 测试在 Windows 下无软链权限（`EPERM`）时加条件保护，保证 Windows CI 稳定执行。
  2. `scripts/tests/manifests.test.mjs`：
     - 将 `五处版本号一致` 更新为 `六处版本号一致`（先 `assert.ok(existsSync(...))` 确认 `.antigravity-plugin/plugin.json` 存在再读版本号，保证有效红为断言失败而非 `ENOENT`）；
     - 新增 `Antigravity 清单具备 Marketplace 必需展示字段与本地 1:1 图标`：先 `assert.ok(existsSync(...))` 断言 `.antigravity-plugin/plugin.json` 与 `assets/logo.svg` 存在，再断言本插件清单含 `$schema`、`name === "spec-dev"`（符合 `^[a-z0-9]+(-[a-z0-9]+)*$`）、非空 `displayName` 与 `description`、固定 `logo === "assets/logo.svg"`、恰好 3 条非空 `suggestedPrompts`、非空 `author.name`、`license`、`keywords`；读取 `assets/logo.svg` 断言包含 `<svg` 根元素且 `viewBox` 宽高相等并 `>= 128`（验证 1:1 方形比例）。
  3. `scripts/tests/distribution.test.mjs`：
     - 在 `Scenario: portable 与 git 分发包均原生保留 Antigravity 清单与图标`（扩展既有 `npm pack` 与 `built plugin` 测试）中断言 `.antigravity-plugin/plugin.json`、`assets/logo.svg` 与 `scripts/schemas/antigravity-plugin-1.0.0.json` 均存在于 `npm pack`、`portable`、`git` 及克隆后的 `dist` 分支中，而 `git` 仍省略根 `plugin.json`。
  4. `scripts/tests/release-hooks.test.mjs`：
     - 将 `versionFiles` 补入 `.antigravity-plugin/plugin.json`，并在 `explicit release` 中断言 `.antigravity-plugin/plugin.json` 版本同步升至 `1.0.1`，在 `check-plugin --root` 夹具补入合法 `.antigravity-plugin/plugin.json`（含展示字段）与合法 1:1 `assets/logo.svg`。

- [x] **步骤 2：确认有效红**

  运行：`node --test scripts/tests/validate-keywords.test.mjs scripts/tests/manifests.test.mjs scripts/tests/distribution.test.mjs scripts/tests/release-hooks.test.mjs`
  预期（逐 Scenario）：
  - `validate 支持 anyOf 与 oneOf 组合关键字`：`validate()` 未实现 `anyOf`/`oneOf`（返回空错误数组），且 `validate-output.mjs` 帮助文本未列 `anyOf`/`oneOf` 导致断言失败；
  - `Scenario: 六处清单版本同步、官方 Schema 与 Marketplace 附加校验`：`validateFileAgainstSchema` 返回 schema missing，且变异夹具在 `check-plugin.mjs` 未报预期错误；
  - `六处版本号一致` 与 `Antigravity 清单具备 Marketplace 必需展示字段与本地 1:1 图标`：`.antigravity-plugin/plugin.json` 与 `assets/logo.svg` 的 `existsSync` 断言失败；
  - `Scenario: portable 与 git 分发包均原生保留 Antigravity 清单与图标`：`npm pack` 文件列表缺少新文件断言失败；
  - `release-hooks.test.mjs`：`.antigravity-plugin/plugin.json` 仍为 `1.0.0` 而非 `1.0.1`。

- [x] **步骤 3：最小实现**

  - 在 `scripts/validate-output.mjs` 的 `validate()` 中新增 `anyOf`（至少 1 个子 schema 零错误）与 `oneOf`（恰有 1 个子 schema 零错误）支持，同步更新 `printUsage()` 关键字列表；在 `scripts/schemas/antigravity-plugin-1.0.0.json` **原样落盘**官方 `https://antigravity.google/schemas/v1/plugin.json` 快照（不做删改），并在 `scripts/schemas/README.md` 同步关键字表与 `## 契约清单`。
  - 创建 1:1 简洁双主题可读矢量图标 `assets/logo.svg`（`viewBox="0 0 128 128"`，带约 10% 透明留白，深浅背景清晰可辨）。
  - 创建 `.antigravity-plugin/plugin.json`（version `9.4.0`、`$schema: "https://antigravity.google/schemas/v1/plugin.json"`、`name: "spec-dev"`、`displayName: "Spec Dev"`、`logo: "assets/logo.svg"`、3 条中英双语 `suggestedPrompts`、`author`/`homepage`/`repository`/`license`/`keywords` 覆盖全部 13 个 skill）。
  - 更新 `package.json` `"files"` 加入 `.antigravity-plugin/`、`assets/logo.svg`。
  - 更新 `scripts/check-plugin.mjs`：6 处版本号同步（同步更新 `printUsage()` 描述为六处清单）+ `assertAntigravityPluginSchema()`：
    1. **官方 Schema 层**：无条件调用 `validateFileAgainstSchema("antigravity-plugin-1.0.0", ...)`；
    2. **通用 Marketplace 层**：`name` 匹配 `^[a-z0-9]+(-[a-z0-9]+)*$`、`displayName`/`description` 非空、`author` 为非空串或含非空 `author.name` 的对象、`suggestedPrompts` 为 1–3 条非空串；强制 `logo` 为插件根内相对 `.svg` 路径（拒绝 URL、绝对路径、`..` 穿越及 `.png`/非 `.svg`），文件真实存在，且含 `<svg` 根元素与合法 `viewBox`（`width > 0 && height > 0 && width === height && width >= 128`）；
    3. **本插件专属层**：当 `manifest.name === "spec-dev"` 时，额外强制 `logo === "assets/logo.svg"` 与 `suggestedPrompts.length === 3`。
  - 更新 `scripts/release.mjs`：将 `.antigravity-plugin/plugin.json` 加入 `versionedFiles` 并调用 `writeVersionField(agyPluginJsonPath, ["version"], current, next)`。

- [x] **步骤 4：确认绿并跑快检**

  运行：`node --test scripts/tests/validate-keywords.test.mjs scripts/tests/manifests.test.mjs scripts/tests/distribution.test.mjs scripts/tests/release-hooks.test.mjs scripts/tests/plugin-root.test.mjs && node scripts/check-plugin.mjs && node scripts/validate-skills.mjs --size-only && node scripts/check-openai-sync.mjs`
  预期：全部通过。

- [x] **步骤 5：提交**

  `git commit -m "feat(antigravity): 新增 Antigravity 清单、图标、schema 校验与六处版本同步"`

红转绿记录：先行红绿。红：`node --test scripts/tests/validate-keywords.test.mjs scripts/tests/manifests.test.mjs scripts/tests/distribution.test.mjs scripts/tests/release-hooks.test.mjs` 7 项新增/更新用例到达目标断言失败（`anyOf must reject number`、`.antigravity-plugin/plugin.json must exist`、`missing runtime file`、`release` 后 `.antigravity-plugin/plugin.json` 仍为 `1.0.0`）。绿：补齐实现后 40/40 通过，三项静态校验全部通过。

---

### 任务 2：Antigravity Hooks 现行协议适配、多工作区定位与插件根 `hooks.json`

**交付与验证**：在插件根提供 Antigravity 原生 `hooks.json`（`SessionStart`），扩展 `guardrail/session-context.mjs` 与 `guardrail/check-spec-drift.mjs` 支持 `--host antigravity` 现行官方 JSON 协议（`SessionStart` 用 `injectSteps[].systemMessage`，`PreToolUse` 以 `write_file`/`edit_file`/`read_file` 与 `toolCall.args.Path` 为主、单独兼容退役旧名与旧参数、并支持多工作区按目标文件定位所属仓库）与退出码 `0` 契约，在 `check-plugin.mjs` 中无条件校验根级 `hooks.json` 结构，并将 `hooks.json` 纳入 `package.json` 分发白名单。覆盖 spec Requirement「插件级与工作区级 Antigravity Hooks 协议适配」的 2 个 Scenario。

**文件**：

- 创建：`hooks.json`（插件根）
- 创建：`scripts/lib/agy-hooks-manifest.mjs`（共享纯函数 `inspectAntigravityHooksManifest(repoRoot)`，供 `check-plugin.mjs` 与 T03 `doctor.mjs` 共用同口径根级 `hooks.json` 校验）
- 修改：`package.json`（`"files"` 补入 `hooks.json`）
- 修改：`guardrail/session-context.mjs`（支持 `--host antigravity`：`conversationId`、`cwd` 优先 + 遍历 `workspacePaths` 定位含 tracked spec 仓库、空工作区不回退 `process.cwd()`、注入输出 `{"injectSteps":[{"systemMessage":{"systemMessage":"..."}}]}`、跳过输出 `{}` 且退出码 `0`）
- 修改：`guardrail/lib/spec-data.mjs`（新增纯函数 `isWithinWorkspace(ws, target, pathImpl)`，不新增 `guardrail/lib/` 文件以保持 `guard-install.test.mjs` lib 集合契约）
- 修改：`guardrail/check-spec-drift.mjs`（支持 `--hook --host antigravity`：`toolCall.name`/`toolCall.args.Path` 主契约 + 退役旧名/旧参数兼容分支、复用 `isWithinWorkspace` 做多工作区与盘符根/UNC 归属分组检查、拦截输出 `{"decision":"deny","reason":"..."}` 且退出码 `0`、放行/只读/冲突期只读输出 `{"decision":"allow"}` 且退出码 `0`）
- 修改：`scripts/check-plugin.mjs`（调用 `inspectAntigravityHooksManifest(repoRoot)` 严格校验根级 `hooks.json` 结构与目标脚本存在性）
- 创建：`scripts/tests/agy-hook-protocol.test.mjs`
- 测试：`scripts/tests/agy-hook-protocol.test.mjs`、`scripts/tests/hook-protocol.test.mjs`、`scripts/tests/distribution.test.mjs`、`scripts/tests/validate-keywords.test.mjs`、`scripts/tests/release-hooks.test.mjs`

**接口**：

- 消费：T01 的 `.antigravity-plugin/plugin.json`、`scripts/check-plugin.mjs`
- 产出：
  - `hooks.json`（`spec-dev-session.SessionStart` 扁平 handler 数组指向 `node ./guardrail/session-context.mjs --host antigravity`）
  - `scripts/lib/agy-hooks-manifest.mjs`：`inspectAntigravityHooksManifest(repoRoot) -> { status: "ok" | "declared-empty" | "invalid" | "missing", errors: string[] }`
  - Hook CLI：`node guardrail/session-context.mjs --host antigravity`（stdin `{hookEventName?, conversationId?, cwd?, workspacePaths?}` → exit `0`, stdout `{"injectSteps":[{"systemMessage":{"systemMessage":string}}]}` | `{}`）
  - 诊断 CLI：`node guardrail/session-context.mjs [--host antigravity] --explain`（只读不写盘 → exit `0`, stdout 纯文本 `decision: <inject|skip> reason: <...>`）
  - Hook CLI：`node guardrail/check-spec-drift.mjs --hook --host antigravity`（stdin `{hookEventName?, cwd?, workspacePaths?, toolCall:{id?, name, args}}` → exit `0`, stdout `{"decision":"allow"}` | `{"decision":"deny","reason":string}`）

- [x] **步骤 1：写失败测试**

  1. 为满足有效红（禁止缺失导出 `SyntaxError`），先在 `guardrail/lib/spec-data.mjs` 添加占位空桩 `export function isWithinWorkspace() { return false; }`，再新建 `scripts/tests/agy-hook-protocol.test.mjs`（所有 `session-context` 用例使用独立临时 `SPEC_DEV_SESSION_STATE_DIR` 与唯一 `conversationId`，并封装 `parseHookJson(stdout)` 先断言非空再 `JSON.parse`）：
     - **独立用例 `插件根 hooks.json 声明与 check-plugin 严格结构校验`**（与脚本协议测试拆分，避免首句失败截断后续断言）：
       - 断言 `hooks.json` 存在且声明启用的 `spec-dev-session` 组、扁平单条 `SessionStart` command 指向 `./guardrail/session-context.mjs --host antigravity`；
       - 在 `check-plugin.mjs --root <tmp>` 完整合法基线（含 `guardrail/session-context.mjs`）通过（退出码 `0`）后，逐项变异测试均退出码 `1` 并报对应诊断：缺失 `hooks.json`、`spec-dev-session` 缺失或 `enabled: false`、嵌套 `{ hooks: [...] }` 组、空命令、缺少 `--host antigravity`、指向错误/不存在脚本（删去夹具内 `guardrail/session-context.mjs` 报错、恢复后复绿）、额外多余 handler。
     - `Scenario: session-context 的 Antigravity 注入、多工作区定位、空工作区跳过与同会话去重`：
       - 直接调用 `node guardrail/session-context.mjs --host antigravity`（进程 cwd 位于仓库外），传入官方 `SessionStart` 事件 `{ hookEventName: "SessionStart", conversationId, cwd: repo, workspacePaths: [repo] }`，先断言 `Array.isArray(parsed.injectSteps) && parsed.injectSteps.length === 1` 与 `typeof parsed.injectSteps[0]?.systemMessage?.systemMessage === "string"`（避免旧输出下抛 `TypeError`），再断言其包含 `1 spec(s): 1 active`（不含已弃用的 `ephemeralMessage`）；
       - 60 秒内同 `conversationId` 第二次调用退出码 `0` 且 stdout 为 `{}`；`--explain` 仍返回纯文本诊断且只读不写盘；
       - **空工作区反例**：进程 `cwd` 位于含 tracked spec 的插件源码仓（`root`），传入 `{ hookEventName: "SessionStart", cwd: "", workspacePaths: [] }`，断言退出码 `0` 且 stdout 为 `{}`（绝不误注入插件自身 spec）；
       - **多工作区优先级**：`repoA` 含 2 份 spec（1 active）、`repoB` 含 1 份 spec（1 active），传 `workspacePaths: [repoA, repoB]` 且 `cwd: repoB` → 断言注入 `1 spec(s)`（证明 `cwd` 优先于 `workspacePaths[0]`）；另测 `cwd: ""` 且 `workspacePaths: [emptyRepoA, repoB]` → 断言回退命中 `repoB`；
       - 非 Git 目录与全部无 tracked spec 仓库均退出码 `0` 且 stdout 为 `{}`；`0 active` 仓库同样按 ADR-0013 冻结口径输出。
     - `Scenario: check-spec-drift 的 Antigravity 编辑拦截、多工作区归属与只读/冲突处理`（使用官方事件结构 `{ hookEventName: "PreToolUse", cwd, workspacePaths, toolCall: { id, name, args } }`）：
       - **现行官方协议**：`write_file` 与 `edit_file` 带 `args: { Path: "<repo>/src/app.mjs", Content / Target / Replacement }`（spec 未改）→ 退出码 `0`、`decision === "deny"`、`reason` 含 `src/app.mjs`、所属 spec 路径与解除方式且不含 ANSI 转义码；
       - **同步放行**：工作区同步修改 spec 后同一 `write_file` / `edit_file`（`args.Path`）调用 → 退出码 `0`、`decision === "allow"`；
       - **多工作区与路径边界**：
         - `workspacePaths: [repoA, repoB]` 且 `cwd: repoA`（`repoB` 有覆盖 `src/**` 的 active spec），`edit_file` 传 `args: { Path: "<repoB>/src/app.mjs" }` → `decision === "deny"` 且 `reason` 含 `repoB` 的 spec 路径；同步修改 `repoB` spec 后放行；
         - **仅有 `cwd` 无 `workspacePaths`（含仓库根、子目录与带 active spec 的兄弟仓库对照）**：令 `repo` 与同级兄弟目录 `repo-other` **均为拥有独立 `active` spec（均覆盖 `src/**`）的 Git 仓库**：① `cwd: repo`、`workspacePaths` 缺失或为 `[]`，传仓库内绝对路径 `args: { Path: "<repo>/src/app.mjs" }` → 归属 `repo` 并 `decision === "deny"`；② **子目录正例与兄弟仓库排除对照**：`cwd: <repo>/packages/sub`、`workspacePaths: []` 时，写 `<repo>/src/app.mjs` → 向上定位 Git 根 `repo` 并 `decision === "deny"`，写兄弟仓库 `<repo-other>/src/app.mjs` → 必须 `decision === "allow"`（即便 `repo-other` 自身有可独立命中的 active spec！）；③ **正例对照**：显式将 `repo-other` 加入 `workspacePaths: [repo, repo-other]` 后，写入同一 `<repo-other>/src/app.mjs` → `decision === "deny"`（证明 `repo-other` 的 active spec 真实可触发，杜绝假绿）；
         - **同名前缀边界**：`repo` 与带独立 active spec 的兄弟仓库 `repo-other`（`workspacePaths: [repo]`），编辑 `<repo-other>/src/app.mjs` → `decision === "allow"`（不得误匹配 `repo`）；
         - **嵌套工作区**：`workspacePaths: [outerRepo, innerRepo]`（`innerRepo` 位于 `outerRepo/packages/inner`），编辑 `innerRepo/src/app.mjs` 归属 `innerRepo` 最长匹配目录并命中其 spec；
         - **Windows 根盘符/UNC/跨卷目录归属单测**（基于 `path.win32.relative` 逻辑）：断言 `C:\` 包含 `C:\src\app.mjs`、`\\server\share\` 包含 `\\server\share\src\app.mjs`、`C:\repo` 不包含 `C:\repo-other\src\app.mjs` 与跨卷 `D:\repo\src\app.mjs`；
         - **空工作区相对路径**：`cwd: ""`、`workspacePaths: []`、进程 `cwd` 在含 active spec 的仓库内，传相对路径 `args: { Path: "src/app.mjs" }` → `decision === "allow"`（不回退到进程目录）；
         - 软链子目录（Unix）与仓库外绝对路径 `args: { Path: "<outside>/foo.mjs" }` → 符合预期（软链内覆盖路径拒绝、仓库外路径放行）；
       - **只读与未匹配工具放行**：现行只读 `read_file`（带 `args: { Path: "<repo>/src/app.mjs" }`）、`search_web`、兼容只读 `view_file`/`grep_search`，以及未由本文件写守卫解析的 shell 工具 `run_command` 在正常态与 Git 合并冲突未合并索引态均返回退出码 `0`、`decision === "allow"`；
       - **冲突态（未合并索引）写拦截**：合并冲突态下现行 `write_file` / `edit_file` 命中所属仓库路径（覆盖路径与未覆盖路径均 fail-closed）→ 退出码 `0`、`decision === "deny"`，`reason` 含冲突路径、`unmerged index entry` 与先解决合并冲突提示；
       - **退役旧协议兼容分支**：`write_to_file` / `replace_file_content` / `multi_replace_file_content` 带 `args: { TargetFile: "src/app.mjs" }`（spec 未改）→ 退出码 `0`、`decision === "deny"`；同步修改 spec 后 → 退出码 `0`、`decision === "allow"`。
  2. 更新 `scripts/tests/distribution.test.mjs`、`validate-keywords.test.mjs`、`release-hooks.test.mjs`：
     - `distribution.test.mjs` 断言 `hooks.json` 与 `scripts/lib/agy-hooks-manifest.mjs` 进入 `npm pack`/`portable`/`git`/`dist`；
     - `validate-keywords.test.mjs`（L91–111）与 `release-hooks.test.mjs`（L129–155）的 `check-plugin --root` 临时夹具同时补齐合法 `hooks.json` **与目标脚本 `guardrail/session-context.mjs`**（确保合法基线退出码 `0`，且删除脚本时失败、恢复后单项字段变异仍按各自原因失败）。

- [x] **步骤 2：确认有效红**

  运行：`node --test scripts/tests/agy-hook-protocol.test.mjs scripts/tests/distribution.test.mjs`
  预期（逐 Scenario）：
  - `插件根 hooks.json 声明与 check-plugin 严格结构校验`：`hooks.json` `existsSync` 断言失败；
  - `Scenario: session-context 的 Antigravity 注入...`：`Array.isArray(parsed.injectSteps)` 断言失败（旧输出为 `hookSpecificOutput`，无 `TypeError`），且空工作区反例在源码仓内误输出非 `{}`；
  - `Scenario: check-spec-drift 的 Antigravity 编辑拦截...`：`parseHookJson` 断言失败（当前输出空 stdout 而非 JSON `decision`）；
  - `distribution.test.mjs`：`npm pack` 列表缺少 `hooks.json` 与 `scripts/lib/agy-hooks-manifest.mjs` 断言失败。

- [x] **步骤 3：最小实现**

  - 创建插件根 `hooks.json`：
    ```json
    {
      "spec-dev-session": {
        "enabled": true,
        "SessionStart": [
          {
            "type": "command",
            "command": "node ./guardrail/session-context.mjs --host antigravity",
            "timeout": 10
          }
        ]
      }
    }
    ```
  - 创建共享纯函数 `scripts/lib/agy-hooks-manifest.mjs`，导出 `inspectAntigravityHooksManifest(repoRoot)`：
    - `hooks.json` 缺失返回 `{ status: "missing", errors: [...] }`；
    - 校验顶层为纯对象、存在 `spec-dev-session` 命名组且 `enabled !== false`、`SessionStart` 为长度恰好为 `1` 的扁平数组（元素不含嵌套 `hooks` 键）、单条 handler 的 `type` 缺省或为 `"command"`、`command` 为非空字符串并指向 `./guardrail/session-context.mjs` 且含 `--host antigravity`、且目标脚本在 `repoRoot` 内真实存在；
    - `SessionStart` 缺失或空数组返回 `"declared-empty"`，组名/禁用/命令/脚本/多余 handler 异常返回 `"invalid"`，全通过返回 `{ status: "ok", errors: [] }`。
  - 更新 `package.json` `"files"` 加入 `"hooks.json"`。
  - 更新 `guardrail/session-context.mjs`：解析 `--host <val>`（校验缺值或未知值退出码 `2`，默认 `"default"`），`IS_AGY = host === "antigravity"`；
    - `IS_AGY` 下候选目录仅来自 `[event.cwd, ...(Array.isArray(event.workspacePaths) ? event.workspacePaths : [])]` 过滤非空并去重；**若候选列表为空则绝不回退 `process.cwd()`**，直接 `decide("skip", "no workspace path in Antigravity event")` 输出 `{}`（exit `0`）；Claude/Codex 默认模式保留原 `event.cwd || process.cwd()` 逻辑；
    - 按候选顺序优先选出首个含 tracked spec 的 Git 仓库（先检验 `event.cwd`，确保 `cwd` 优先于 `workspacePaths[0]`）；若全部非 Git 或均无 tracked spec 则按原逻辑 skip；
    - 从 `event.session_id || event.conversationId` 取去重 ID；`--explain` 模式只读输出纯文本；`IS_AGY` Hook 模式下 `skip` 输出 `{}`（exit `0`），`inject` 输出 `{"injectSteps":[{"systemMessage":{"systemMessage": context}}]}`（exit `0`）。
  - 更新 `guardrail/check-spec-drift.mjs`：解析 `--host <val>`（仅 `--hook` 支持，缺值或未知值退出码 `2`，`IS_AGY = host === "antigravity"`）；在 `extractHookPayload` 中按 `IS_AGY` 提取 `cwd`、`workspacePaths` 与写工具白名单：
    - 现行官方写工具主分支：`write_file|edit_file`，主路径字段 `"Path"`；
    - 退役旧工具兼容分支：`write_to_file|replace_file_content|multi_replace_file_content`，路径字段兼容 `"Path"`、`"TargetFile"`、`"file_path"`、`"filePath"`、`"path"`、`"target_file"`；
    - 非文件写工具（现行只读 `read_file`/`search_web`、兼容只读 `view_file`/`grep_search`、未由本文件写守卫解析的 `run_command`）返回 `files: []`，立即短路输出 `{"decision":"allow"}` 并 exit `0`（不触碰 git，天然兼容冲突态）；
    - 多工作区定位与空工作区保护：候选工作区优先取规范化后的 `workspacePaths`；若 `workspacePaths` 缺失或为空且 `event.cwd` 非空，则从 `event.cwd`（或其最近已存在祖先）经 `git rev-parse --show-toplevel` 向上解析所属 Git 仓库根，以 `[gitRoot || event.cwd]` 为候选工作区（确保子目录 `cwd` 下修改同仓库其他目录受保护，同时兄弟目录 `repo-other` 仍被排除）；用纯函数 `isWithinWorkspace(ws, target, pathImpl)` 基于 `pathImpl.relative(ws, target)` 判断归属（`rel === "" || (rel !== ".." && !rel.startsWith(".." + pathImpl.sep) && !pathImpl.isAbsolute(rel))`，正确支持 Windows 盘符根 `C:\`、UNC `\\server\share\`、拒绝 `repo-other` 与跨卷路径）；绝对路径在候选工作区中选最长匹配目录并从其最近已存在祖先解析所属 Git 根；相对路径基于 `event.cwd || workspacePaths[0]` 解析，若事件工作区均为空则不回退 `process.cwd()` 直接放行；按所属 `repo` 根分组运行 `createGitView` + `check` 并汇总违例；全部路径在仓库外时输出 `{"decision":"allow"}` 并 exit `0`；
    - 普通漂移违例在 `IS_AGY` 下输出 `{"decision":"deny","reason": stripAnsi(...)}`（含受保护路径、spec 路径与解除方式）并 exit `0`；`GuardFailure`（如 `unmerged index entry`）在 `IS_AGY` 下输出 `{"decision":"deny","reason": "[spec-dev guard] <err.message> — resolve merge conflicts / git index issues before editing."}` 并 exit `0`；内部非预期异常输出告警到 stderr 并 stdout `{"decision":"allow"}` exit `0`。
  - 更新 `scripts/check-plugin.mjs`：新增 `assertAntigravityHooksManifest()` 调用共享 `inspectAntigravityHooksManifest(repoRoot)`，非 `"ok"` 时抛出详细诊断。

- [x] **步骤 4：确认绿并跑快检**

  运行：`node --test scripts/tests/agy-hook-protocol.test.mjs scripts/tests/hook-protocol.test.mjs scripts/tests/drift-guard.test.mjs scripts/tests/session-explain.test.mjs scripts/tests/distribution.test.mjs scripts/tests/validate-keywords.test.mjs scripts/tests/release-hooks.test.mjs && node scripts/check-plugin.mjs && node scripts/validate-skills.mjs --size-only && node scripts/check-openai-sync.mjs`
  预期：全部通过。

- [x] **步骤 5：提交**

  `git commit -m "feat(guardrail): 适配 Antigravity hooks JSON 协议并新增插件根 hooks.json"`

红转绿记录：先行红绿。红：`node --test scripts/tests/agy-hook-protocol.test.mjs scripts/tests/distribution.test.mjs` 5 项失败（`hooks.json` 缺失、`session-context` 返回 `hookSpecificOutput` 而非 `injectSteps`、`check-spec-drift` 输出空 stdout 而非 JSON `decision`、`npm pack`/`portable` 缺 `hooks.json`）。绿：补齐实现后 66/66 全部通过，三项静态校验全部通过。

---

### 任务 3：守卫安装器接入 `.agents/hooks.json` 与 `doctor.mjs` 诊断扩展

**交付与验证**：`guardrail/install.mjs` 安装/重装时幂等写入并合并目标仓库 `.agents/hooks.json`（保留用户自定义组与用户显式 `enabled: false`），`session-context.mjs` 健康自检覆盖 `.agents/hooks.json`；`scripts/doctor.mjs` 与 `commands/doctor.md` 纳入 Antigravity 平台检测、根级 `hooks.json`（`agyDeclarative`）与 `~/.gemini/` 副本扫描。覆盖 spec Requirement「守卫安装器幂等支持 `.agents/hooks.json`」与 Requirement「`doctor.mjs` 诊断支持」的 2 个 Scenario。

**文件**：

- 创建：`guardrail/templates/antigravity-hooks.json`
- 修改：`guardrail/install.mjs`（新增 `mergeAntigravityHooks`，在步骤 3 后合并 `.agents/hooks.json` 并更新顶部注释与日志）
- 修改：`guardrail/session-context.mjs`（健康自检 `referencesGuard` 加入 `.agents/hooks.json`）
- 修改：`scripts/doctor.mjs`（`platform.antigravity`、`hooks.agyDeclarative`、`duplicates` 增扫 `.gemini/config/skills`、`.gemini/antigravity-cli/skills`、`.gemini/skills`）
- 修改：`commands/doctor.md`（同步 `hooks.agyDeclarative` 与 `.gemini/` 副本路径说明）
- 测试：`scripts/tests/guard-install.test.mjs`、`scripts/tests/agy-hook-protocol.test.mjs`、`scripts/tests/doctor.test.mjs`

**接口**：

- 消费：T02 的 `session-context.mjs --host antigravity`、`check-spec-drift.mjs --hook --host antigravity`、根级 `hooks.json`、`scripts/lib/agy-hooks-manifest.mjs`（`inspectAntigravityHooksManifest`）
- 产出：
  - `guardrail/templates/antigravity-hooks.json`（`spec-dev-guard` 命名组：按 `.agents/hooks.json` 执行目录为 `<repo>/.agents/` 的官方语义，命令写作 `node ../scripts/spec-dev/{check-spec-drift,session-context}.mjs ... --host antigravity`）
  - `doctor.mjs --json` 报告扩展：`report.platform.antigravity`（boolean）、`report.hooks.agyDeclarative`（`"ok" | "declared-empty" | "invalid" | "missing"`）

- [x] **步骤 1：写失败测试**

  1. `scripts/tests/agy-hook-protocol.test.mjs`：
     - `Scenario: 重装 .agents/hooks.json 幂等且保留用户自定义 hook 组`：目标仓库预置 `.agents/hooks.json` 含用户自定义组 `my-lint`（保存原始深拷贝 `expectedMyLint`），先运行首次安装 `guardrail/install.mjs --repo <dir> --no-git-hook --no-ci` 并**先断言首次安装默认启用与结构合法**（在修改 `enabled: false` 之前！）：
       - 断言 `config["spec-dev-guard"]` 存在且 `config["spec-dev-guard"].enabled !== false`（默认启用 `true`）、不含 `Stop`、`assert.deepStrictEqual(config["my-lint"], expectedMyLint)`；
       - 断言 `PreToolUse` 为合法分组结构 `[{ matcher, hooks: [...] }]`、`new RegExp(matcher)` 能匹配 `write_file` 与 `edit_file`（并兼容旧名）、命令为 `node ../scripts/spec-dev/check-spec-drift.mjs --hook --host antigravity`（无 `$(` 子替换）；
       - 断言 `SessionStart` 为扁平 handler 数组、命令为 `node ../scripts/spec-dev/session-context.mjs --host antigravity`；
       - **默认启用态重复安装**：在未改开关的情况下再次运行安装器，断言 `config["spec-dev-guard"].enabled !== false`、`assert.deepStrictEqual(config["my-lint"], expectedMyLint)`，且文件内容与首次安装逐字节一致；
       - **禁用态连续重装**：将 `spec-dev-guard.enabled` 设为 `false` 后连续重装两次，**每次重装后均断言** `config["spec-dev-guard"].enabled === false` 与 `assert.deepStrictEqual(config["my-lint"], expectedMyLint)`，且两次禁用重装文件内容逐字节一致；
       - **按真实执行目录实跑**：同时在 `<dir>` 同级预置拥有独立 active spec（覆盖 `src/**`）的兄弟 Git 仓库 `<dir-other>`，以 `cwd: path.dirname(installedHooksJson)`（即 `<dir>/.agents/`，而非 `<dir>`！）分别执行安装后的 `PreToolUse`（覆盖① 事件 `cwd: <dir>` + `workspacePaths: [<dir>]` 写 `<dir>/src/app.mjs` → `decision: "deny"`；② 事件子目录 `cwd: <dir>/packages/sub` + `workspacePaths: []` 写 `<dir>/src/app.mjs` → `decision: "deny"`；③ 同一子目录事件 `cwd: <dir>/packages/sub` + `workspacePaths: []` 写带独立 active spec 的兄弟仓库 `<dir-other>/src/app.mjs` → `decision: "allow"`，`write_file`/`edit_file` + `args.Path`）与 `SessionStart`（隔离 `SPEC_DEV_SESSION_STATE_DIR` 与唯一 `conversationId`），断言均返回退出码 `0` 且 `SessionStart` 返回合法 `injectSteps[0].systemMessage.systemMessage`；
     - **独立 `.agents/hooks.json` 健康自检测试（防假阳性）**：复用 `trackedRepo()` 模式构造一个**含已跟踪 active spec**、且**仅含 `.agents/hooks.json`** 引用 `scripts/spec-dev/check-spec-drift.mjs` 的隔离 Git 仓库（不含 `.claude/settings.json`、`.codex/hooks.json`、`.githooks/` 与 `scripts/spec-dev/check-spec-drift.mjs`）：
       - 删除前断言 `session-context.mjs --explain` 匹配 `decision: inject` 与 `1 health issue`，且正常 `--host antigravity` 注入文本包含缺失脚本名 `scripts/spec-dev/check-spec-drift.mjs`；
       - 移除 `.agents/hooks.json` 中的该引用（或删除 `.agents/hooks.json`）后，再次运行 `session-context.mjs --explain` 断言仍为 `decision: inject` 且不匹配 `health issue`。
  2. `scripts/tests/doctor.test.mjs`：
     - `Scenario: doctor 报告 Antigravity 平台、hooks 声明与副本`：
       - 在**空 `DOCTOR_HOME`** 下断言 `r.platform.antigravity === false`；在仅含 `.gemini/antigravity-cli` 的 `DOCTOR_HOME` 下断言 `r.platform.antigravity === true`；在仅含 `.gemini/config/plugins` 的 `DOCTOR_HOME` 下断言 `r.platform.antigravity === true`（确保固定返回 `false` 或 `true` 均无法通过）；
       - 在真实仓库断言 `r.hooks.agyDeclarative === "ok"`；
       - **既有 Codex 缺失夹具防掩盖更新**（`scripts/tests/doctor.test.mjs:108–137`）：在原有故意缺失 `hooks/codex-hooks.json` 的隔离夹具内补入合法根级 `hooks.json`（目标 `guardrail/session-context.mjs` 已在 L122 存在），在保留 `code === 1` 与 `codexDeclarative === "missing"` 断言的同时新增 `assert.equal(r.hooks.agyDeclarative, "ok")`，防止缺根级 `hooks.json` 掩盖 Codex 缺失对退出码的影响；
       - **独立健康基线变异测试（与 `check-plugin` 同口径）**：新建独立的隔离插件根夹具（补齐合法 `hooks/hooks.json`、`hooks/codex-hooks.json`、根级 `hooks.json` 与 `guardrail/session-context.mjs`，配合非 Git 的 `fakeProject` 与 stub 脚本），先断言基线退出码 `0` 且 `r.hooks.agyDeclarative === "ok"`；随后逐项变异均断言退出码 `1` 且 `agyDeclarative` 符合预期：删除根级 `hooks.json`（`"missing"`）、改用错误组名 `other-hook`（`"invalid"`）、设置 `spec-dev-session.enabled: false`（`"invalid"`）、命令缺少 `--host antigravity`（`"invalid"`）、删去 `guardrail/session-context.mjs`（`"invalid"`）；恢复合法配置与脚本后断言退出码恢复 `0` 且 `r.hooks.agyDeclarative === "ok"`；
       - 在 `DOCTOR_HOME` 下预置 `~/.gemini/config/skills/anysearch` 与 `~/.gemini/antigravity-cli/skills/anysearch-copy`，断言均被 `r.anysearch.duplicates` 检出。

- [x] **步骤 2：确认有效红**

  运行：`node --test scripts/tests/agy-hook-protocol.test.mjs scripts/tests/doctor.test.mjs`
  预期（逐 Scenario）：
  - `Scenario: 重装 .agents/hooks.json 幂等且保留用户自定义 hook 组`：首次安装后读取预置的 `.agents/hooks.json`，`assert.ok(config["spec-dev-guard"])` 断言失败（尚未写入 `spec-dev-guard` 组，不会因访问未定义属性抛异常）；
  - 独立 `.agents/hooks.json` 健康自检测试：`session-context.mjs --explain` 返回 `decision: inject` 但无 `1 health issue`，断言失败；
  - `Scenario: doctor 报告 Antigravity 平台、hooks 声明与副本`：`report.platform.antigravity` 与 `report.hooks.agyDeclarative` 均为 `undefined`，`~/.gemini/` 副本未检出。

- [x] **步骤 3：最小实现**

  - 创建 `guardrail/templates/antigravity-hooks.json`（命名组 `spec-dev-guard`，显式 `"enabled": true`，`PreToolUse` matcher 为 `write_file|edit_file|write_to_file|replace_file_content|multi_replace_file_content`，命令为 `node ../scripts/spec-dev/check-spec-drift.mjs --hook --host antigravity`；`SessionStart` 扁平数组命令为 `node ../scripts/spec-dev/session-context.mjs --host antigravity`——基于 `.agents/` 执行目录相对解析到 `<repo>/scripts/spec-dev/`）。
  - 在 `guardrail/install.mjs` 新增 `mergeAntigravityHooks(file, tplGroups)`：读取既有 JSON（容错空文件），保留所有其他命名组，仅更新模板声明的 `spec-dev-guard`（若既有 `cur[groupName]?.enabled === false` 则保留用户关闭开关），写入 `.agents/hooks.json` 并输出安装摘要。
  - 在 `guardrail/session-context.mjs` 将 `.agents/hooks.json` 加入 `referencesGuard` 列表。
  - 更新 `scripts/doctor.mjs`：`report.platform.antigravity = [".gemini/antigravity-cli", ".gemini/antigravity", ".gemini/antigravity-ide", ".gemini/config/plugins"].some((rel) => existsSync(path.join(HOME, rel)))`；复用 `scripts/lib/agy-hooks-manifest.mjs` 的 `inspectAntigravityHooksManifest(pluginRoot).status` 写入 `report.hooks.agyDeclarative`（与 `check-plugin.mjs` 完全同口径；非 `"ok"` 置 `needsFix = true`，更新 `hooks.hint` 提及 Antigravity）；`duplicates` 扫描列表增补 `.gemini/config/skills`、`.gemini/antigravity-cli/skills`、`.gemini/skills`。同步更新 `commands/doctor.md`。

- [x] **步骤 4：确认绿并跑快检**

  运行：`node --test scripts/tests/agy-hook-protocol.test.mjs scripts/tests/guard-install.test.mjs scripts/tests/doctor.test.mjs scripts/tests/session-explain.test.mjs scripts/tests/plugin-root.test.mjs && node scripts/check-plugin.mjs && node scripts/validate-skills.mjs --size-only && node scripts/check-openai-sync.mjs`
  预期：全部通过。

- [x] **步骤 5：提交**

  `git commit -m "feat(guardrail): 守卫安装器支持 .agents/hooks.json 并扩展 doctor Antigravity 诊断"`

红转绿记录：先行红绿。红：`node --test scripts/tests/agy-hook-protocol.test.mjs scripts/tests/doctor.test.mjs` 4 项新增/更新用例到达目标断言失败（`.agents/hooks.json` 未写入 `spec-dev-guard`、健康自检未检出 `1 health issue`、`doctor` `agyDeclarative` 为 `undefined`）。绿：补齐实现后 48/48 全部通过，三项静态校验全部通过。

---

### 任务 4：Windows 打包兼容、`--agy-validate` 三形态校验与权限收敛的 6 组合 CI 矩阵

**交付与验证**：补齐 `scripts/build-distribution.mjs` 的环境注入与 Windows 原生打包兼容（支持 `{ format, env, tempDir, spawnImpl }`，按 `env` 的 `PATH` 严格定位 `npm.cmd`——不接受 `npm.exe`、亦不回退 `env.npm_execpath`——并优先以 `process.execPath` 直接运行同源 `npm-cli.js`，无同源入口时按大小写无关 `ComSpec` 回退 `cmd.exe /d /s /c` 并通过单次展开环境变量传参 + `windowsVerbatimArguments: true` 保真 `%NAME%`/`&`/空格/中文；`tar` 在 Windows 下同样严格按 `env` 的 `PATH` 解析绝对路径 `tar.exe` 并在 `temporary` 目录以相对文件名解压）；新增 `scripts/lib/agy-plugin-check.mjs` 封装带独立临时 HOME 隔离的官方 `agy --version` 探测、每形态先于校验创建的独立隔离环境（贯穿 `validate → install → list → SessionStart`，绝不触碰真实用户 `$HOME/.gemini`）、`agy plugin validate --json` 路径规范化解析与多工具警告过滤、`agy plugin install` + `agy plugin list --json`（严格断言完整列表长度 `=== 1`）+ 安装后 `SessionStart` 实跑验证，以及可注入测试的 `runOfficialAgyValidateCheck`（对源码仓、`portable`、`git` 三形态对称执行官方校验与报告断言，仅在全部通过且 `try/finally` 清理正常结束后打印通过摘要，校验失败或清理异常时绝不输出）；`scripts/check-plugin.mjs` 接入 `--agy-validate` 与强制校验选项 `--require-agy`（与 `--codex-validate` 并用时顺序执行互不互斥，CI 必须启用，同步更新 `printUsage()`）；`scripts/release.mjs` 发版预检传入 `--codex-validate --agy-validate`；`.github/workflows/test.yml` 与 `.github/workflows/distribution.yml` 接入独立 step 的 6 组合跨 OS × 跨版本矩阵（两份工作流均含全部三项独立静态检查），且 `distribution.yml` 将全部前置校验收敛为只读 job（`prepare` 在 `push` 检出并校验 `github.sha`、`workflow_dispatch` 冻结显式 tag SHA；并行只读 `validate-codex` 与 6 组 `validate-matrix`），单独持写权限的单次 `distribute`（同样 `persist-credentials: false`，仅构建与发布、禁止 job 级凭据且仅在必要的远端读/写步骤经步骤级临时认证按需供凭据）在构建后/`Publish filtered Git branch` 前及 `upload-artifact` 后/`Publish GitHub Release` 前两次独立复核远端附注/轻量 tag。覆盖 spec Requirement「`check-plugin.mjs --agy-validate` 诊断支持」与 Requirement「跨操作系统与跨版本 CI 矩阵、权限收敛、提交绑定」。

**文件**：

- 创建：`scripts/lib/agy-plugin-check.mjs`
- 创建：`scripts/tests/agy-plugin-check.test.mjs`
- 修改：`scripts/build-distribution.mjs`（扩展 `buildDistribution(output, { format, env, tempDir, spawnImpl })` 贯通 `env`/`tempDir`/`spawnImpl`；导出 `resolveWindowsNpm(env, npmArgs)` 与 `resolveWindowsTar(env)` 供单测；Windows 严格按注入 `env` 的 `PATH` 定位 `npm.cmd`（不接受 `npm.exe` 或 `env.npm_execpath`）并优先直接 `process.execPath` 调用同源 `npm-cli.js`，无同源入口时按大小写无关 `ComSpec` 回退 `cmd.exe /d /s /c` + 单次展开 `envOverrides` + `windowsVerbatimArguments: true`；`tar` 在 Windows 下同样严格按注入 `PATH` 解析绝对路径 `tar.exe` 并以相对文件名在 `temporary` 解压）
- 修改：`scripts/check-plugin.mjs`（支持 `--agy-validate` 与 `--require-agy`、与 `--codex-validate` 顺序组合执行、更新 `printUsage()`、源码仓执行三形态对称校验与隔离安装验证）
- 修改：`scripts/release.mjs`（发版预检传 `["--codex-validate", "--agy-validate"]`）
- 修改：`.github/workflows/test.yml`（6 组 OS × OS 版本矩阵 + Windows LF 检出 + Unix `shell: bash`/`pipefail` + Windows `$env:LOCALAPPDATA\agy\bin` + 所有原生命令拆独立 step + `--agy-validate --require-agy` + Linux/macOS 全量 `npm test` / Windows 原生跨平台测试集）
- 修改：`.github/workflows/distribution.yml`（顶层 `permissions: { contents: read }`、全部 checkout 均带 `persist-credentials: false`；只读 `prepare` job 区分 `push`（检出 `github.sha` 并校验远端 tag 等于 `github.sha`）与 `workflow_dispatch`（检出 `refs/tags/<inputs.tag>` 并冻结 SHA）且校验 `RELEASE_TAG` 与 `package.json` 版本；只读 `validate-codex` job（`needs: [prepare]`）运行 Codex 安装、`--codex-validate` 与发版/分发单测；只读 `validate-matrix` job（`needs: [prepare]`，6 组矩阵）独立 step 运行 `--agy-validate --require-agy`、`validate-skills --size-only`、`check-openai-sync` 与 Antigravity 专项单测；`distribute` 设 `needs: [prepare, validate-codex, validate-matrix]` 与 job 级 `permissions: { contents: write }`，检出同一 SHA 且 `persist-credentials: false`，仅保留构建与发布步骤、禁止 job 级凭据并仅在必要的远端读/写步骤通过步骤级临时认证按需提供凭据，并在构建后/`Publish filtered Git branch` 前与 `upload-artifact` 后/`Publish GitHub Release` 前两次独立复核远端 peeled/轻量 tag，保持单次发布）
- 测试：`scripts/tests/agy-plugin-check.test.mjs`、`scripts/tests/distribution.test.mjs`、`scripts/tests/release-hooks.test.mjs`、`scripts/tests/release-publish.test.mjs`

**接口**：

- 消费：T01 与 T02 产出的 `.antigravity-plugin/plugin.json`、`assets/logo.svg`、根级 `hooks.json`、`scripts/check-plugin.mjs`
- 产出：
  - `scripts/build-distribution.mjs`：`buildDistribution(output, { format = "portable", env = process.env, tempDir = os.tmpdir(), spawnImpl = spawnSync } = {}) -> string`、`resolveWindowsNpm(env, npmArgs = []) -> { command, args, mode, windowsVerbatimArguments, envOverrides }`、`resolveWindowsTar(env) -> string`
  - `scripts/lib/agy-plugin-check.mjs`：`isStrictSubdir(parent, target, pathImpl = path) -> boolean`、`probeAgyCli({ agyCommand?, env?, timeoutMs? }) -> { available, version? }`、`assertAgyValidationReport(report, { expectedSkills, expectedHooks, format }) -> { skills, hooks, ignoredWarnings }`、`runAgyValidate(targetDir, { agyCommand?, env?, timeoutMs? }) -> object`、`installAndVerifyAgyPlugin(targetDir, { expectedVersion, expectedSkills, expectedHookGroups, forbidLeakedPaths?, isolatedHome?, isolatedStateDir?, agyCommand?, env?, timeoutMs? }) -> { installDir, skills, hooks }`、`runOfficialAgyValidateCheck({ repoRoot, requireAgy?, agyCommand?, buildDistributionFn?, env?, log?, cleanupFn? }) -> { skipped, summary? }`
  - CLI：`node scripts/check-plugin.mjs --agy-validate [--require-agy]`（源码仓运行，覆盖源码仓、`portable` 与 `git` 三形态，可与 `--codex-validate` 顺序并用）

- [x] **步骤 1：写失败测试**

  1. 为满足有效红（禁止 `ERR_MODULE_NOT_FOUND` 或缺失导出 `SyntaxError`），先创建最小空桩 `scripts/lib/agy-plugin-check.mjs`（导出返回空占位对象或 `false` 的同名函数，含 `isStrictSubdir() { return false; }`）并在 `scripts/build-distribution.mjs` 添加最小空桩 `export function resolveWindowsNpm() { return null; }` 与 `export function resolveWindowsTar() { return null; }`，再新建 `scripts/tests/agy-plugin-check.test.mjs`（封装跨平台 `withEnvPath(baseEnv, newPath)` 清理所有 `/^path$/i` 键并在 Windows 保留 `SystemRoot`/大小写无关 `ComSpec`；**将下列各分支拆为独立 `test(...)` 用例**，防止首个断言或异常截断后续验证）：
     - 单元测试 `assertAgyValidationReport`：
       - 允许 `source` 与 `portable` 下的 `commands`、`hooks/hooks.json`、`plugin.json`（当 `manifest === ".antigravity-plugin/plugin.json"`）及 `AGENTS.md` 多工具警告并返回计数；`git` 仅允许 `commands`、`hooks/hooks.json`、`AGENTS.md`（若 `git` 出现根 `plugin.json` warning 必须抛错）；
       - 分别使用 POSIX（`/`）与 Windows（`\`，如 `.antigravity-plugin\plugin.json`、`hooks\hooks.json`）路径测试报告规范化匹配；
       - 任何 `severity === "error"`、未在白名单的 `warning`、`no logo` note、错误 `manifest`、`skills !== 13`、或 `hooks !== 1`（**分别测 `hooks: 0` 与 `hooks: 2` 均必须抛错**）均抛错拒绝。
     - 跨平台分发构建与 Windows `npm`/`tar` 解析独立单测（拆为各自独立 `test(...)`）：
       - **`isStrictSubdir(parent, target, pathImpl)` 跨平台严格子目录单测**：显式分别传入 `path.posix` 与 `path.win32`（同实现的 `relative`/`sep`/`isAbsolute`），验证：① POSIX：`("/tmp/包 & 甲", "/tmp/包 & 甲/spec-dev-pack-1", path.posix) === true`，而同目录自身、兄弟目录 `"/tmp/包 & 乙/spec-dev-pack-1"`、同名前缀 `"/tmp/home-evil/spec-dev"` 均为 `false`；② Windows：`("C:\\tmp\\包 & 甲", "C:\\tmp\\包 & 甲\\spec-dev-pack-1", path.win32) === true`，而同目录自身、兄弟目录 `"C:\\tmp\\包 & 乙\\spec-dev-pack-1"`、同名前缀 `"C:\\tmp\\home-evil\\spec-dev"` 与跨盘符 `"D:\\tmp\\包 & 甲\\spec-dev-pack-1"` 均为 `false`；
       - **特殊字符 `tempDir` 与 `output` 可观察参数断言（防假绿）**：传入含空格、`&` 与中文字符的 `tempDir` 和 `output`，并注入透传 spy `spawnImpl`（调用真实 `spawnSync` 同时记录 `{ cmd, args, cwd, env, windowsVerbatimArguments, status }`），分别构建 `portable` 与 `git`（**先用 `try/catch` 捕获构建异常并断言 `buildErr === null` 再断言 spy 记录**，保证步骤 2 在 Windows 下也能稳定抵达目标断言而非未捕获崩溃）：
         - 断言产物完整且 `git` 无根 `plugin.json`；
         - 按调用模式提取逻辑 `--pack-destination` 参数（POSIX 与 Windows `node-cli` 从 `npmCall.args` 读取，Windows `cmd-fallback` 从 `npmCall.env.__SPEC_DEV_NPM_ARG_*` 重建逻辑参数并断言 `npmCall.windowsVerbatimArguments === true`），调用 `isStrictSubdir(tempDir, packDest)` 断言 `--pack-destination` 严格位于注入 `tempDir` 之内且完整保留空格、`&` 与中文字符（移除 `tempDir` 传递必失败）；
         - 断言观察到的 `tar` 调用中 `path.resolve(tarCall.cwd) === path.resolve(packDest)`、`-xzf` 后为相对文件名 `pack.filename`、`-C` 后为完整保留空格/`&`/中文的 `path.resolve(output)`、传入子进程的 `env` 不含 `GIT_*` 键，**且在 Windows（`process.platform === "win32"`）下额外断言 `path.isAbsolute(tarCall.cmd)` 及 `path.resolve(tarCall.cmd) === path.resolve(expectedTarExe)`**（证明确实调用从注入 `PATH` 解析出的绝对 `tar.exe` 而非裸 `"tar"`）；
         - **独立 `cmd-fallback` 构建参数传递验证**（在 Windows 下注入仅含 `npm.cmd` 无同源 `npm-cli.js` 与无 `tar.exe` 的 `PATH`，传入记录型 `spawnImpl` 桩并模拟返回合法 pack JSON）：捕获预期的 `ENOENT: tar` 后，先断言捕获到的 `npmCall` 非空，再验证 `buildDistribution` 经 `cmd-fallback` 透传 `windowsVerbatimArguments: true` 与承载特殊字符 `--pack-destination` 的 `envOverrides`；
       - **`resolveWindowsNpm(env, npmArgs)` 三分支独立单测**（所有分支均先断言 `assert.ok(resolved && typeof resolved === "object")` 再访问字段，避免空桩 `null` 抛 `TypeError`）：
         - 同源 `node-cli` 分支：在带空格、`&` 与中文字符的临时 `PATH` 目录中模拟 `npm.cmd` + 同源 `node_modules/npm/bin/npm-cli.js`，断言返回 `{ command: process.execPath, args: [npmCliJs, ...npmArgs], mode: "node-cli", windowsVerbatimArguments: false, envOverrides: {} }`，并实际用 `{ command, args }` 启动该 stub `npm-cli.js` 验证含空格/`&`/中文/`%NAME%` 的参数逐项原样抵达；
         - `cmd-fallback` 分支、`ComSpec` 大小写统一与 `npm_execpath` 隔离反例：注入仅含 `npm.cmd`（无同源 `node_modules/npm/bin/npm-cli.js`）的临时 `PATH` 并**刻意设置指向其他目录的 `env.npm_execpath`**，分别覆盖仅含 `ComSpec`、仅含 `COMSPEC` 与两者均缺失三种 `env` 对象，断言 `resolveWindowsNpm` 忽略 `env.npm_execpath`、按统一大小写无关规则解析 `command`（`getEnvCaseInsensitive(env, "ComSpec") || "cmd.exe"`）、返回 `mode === "cmd-fallback"`、`windowsVerbatimArguments === true`、`args.slice(0, 3)` 等于 `["/d", "/s", "/c"]` 且通过 `envOverrides` 承载 `npm.cmd` 与各参数；**在 Windows（`process.platform === "win32"`）下额外实跑该 `cmd-fallback`**（放置转发 `%*` 到 Node argv 记录脚本的真实 `npm.cmd`，设置 `env.NAME = "SHOULD_NOT_EXPAND"`，传入含空格、`&`、中文与字面 `"%NAME%"` 的参数），断言最终收到的 `argv` 逐项无损一致且 `windowsVerbatimArguments: true` 传入启动选项；
         - 缺失 `npm.cmd` 分支：注入不含 `npm.cmd` 的临时 `PATH`（含仅放 `npm.exe` 且带继承 `env.npm_execpath` 的反例），断言抛出 `Error` 且 `error.code === "ENOENT"`、`error.path === "npm"`；
       - **`resolveWindowsTar(env)` 独立单测**：先断言 `typeof tarPath === "string"` 再比较结果；验证大小写无关 `PATH`/`Path` 命中 `tar.exe` 返回绝对路径，缺失 `tar.exe` 时抛出 `Error` 且 `error.code === "ENOENT"`、`error.path === "tar"`。
     - `installAndVerifyAgyPlugin` 负例单测（使用跨平台 `[process.execPath, stubScript]` 注入 `agyCommand`）：分别断言 `install` 返回非 `0`、`list --json` 缺少 skill/hook、**`list --json` 含额外无关插件条目（如 `[{"name":"spec-dev",...}, {"name":"unrelated-plugin",...}]` 总长度不为 `1`）**、**返回 `path` 等于真实存在的 `isolatedHome` 自身**、**返回 `path` 位于真实创建的同名前缀兄弟目录（如 `${isolatedHome}-evil/spec-dev`，避免 `realpathSync` 提前抛 `ENOENT` 造成假绿）**并断言异常消息明确来自安装路径越界检查而非 `ENOENT`（跨盘符归属已由 `isStrictSubdir(..., path.win32)` 纯函数单测覆盖；`installAndVerifyAgyPlugin` 亦支持可选 `realpathImpl` 注入以在不依赖双卷的环境下直接验证跨盘符拒绝）、以及 `hooks.json` `SessionStart` 输出畸形 JSON 时均抛错并附明确诊断。
     - **编排层三形态对称校验、全 5 阶段 HOME/USERPROFILE 隔离与失败/清理异常无摘要测试**：使用同一可配置记录桩 `[process.execPath, agyStub]`（记录每次 `--version` / `validate` / `install` / `list` 调用的 `argv`、`HOME`、`USERPROFILE`、`SPEC_DEV_SESSION_STATE_DIR`、`AGY_CLI_DISABLE_AUTO_UPDATE`，在 `--version` 阶段于 `SPEC_DEV_SESSION_STATE_DIR` 内写入可观察标记文件 `probe-marker.txt`，并在其模拟安装的 `hooks.json` `SessionStart` 命令中也记录实际收到的上述四个环境变量后输出合法 `systemMessage`）与捕获数组 `log`：
       - **正例对照**（正常模式）：`runOfficialAgyValidateCheck` 返回 `{ skipped: false, summary }`，断言全部 **5 个阶段**（`--version`、`validate`、`install`、`list`、`SessionStart`）均记录到有效隔离环境：① 全部 5 阶段逐次断言 `HOME === expectedHome`、`USERPROFILE === expectedHome`、`AGY_CLI_DISABLE_AUTO_UPDATE === "true"`、`typeof SPEC_DEV_SESSION_STATE_DIR === "string" && SPEC_DEV_SESSION_STATE_DIR.length > 0`，且 `HOME` 与 `USERPROFILE` 均严格异于真实用户目录（`os.homedir()`、`process.env.HOME`、`process.env.USERPROFILE`）；② `--version` 收到的 `probeStateDir` 满足 `isStrictSubdir(probeHome, probeStateDir)`，且在首次 `buildDistributionFn` 回调时即验证 `probeHome` 与 `probe-marker.txt` 均已清理消失（`!existsSync(probeHome)`）；③ 同一形态内 `validate`/`install`/`list`/`SessionStart` 四阶段复用**完全相同的** `HOME`、`USERPROFILE` 与 `SPEC_DEV_SESSION_STATE_DIR`；④ 跨 `{ probe, source, portable, git }` 四个隔离域，`HOME` 两两互不相同（4 个唯一值）、**`USERPROFILE` 两两互不相同（4 个唯一值）**、`SPEC_DEV_SESSION_STATE_DIR` 两两互不相同（4 个唯一值）；⑤ `log` 恰好输出一次含三形态的通过摘要；
       - **`source` 未知 warning 负例**（仅对 `source` 校验注入唯一标识 warning `UNEXPECTED_SOURCE_SENTINEL_R04`，`portable`/`git` 保持合法）：① 断言抛出的异常消息同时包含 `"source"`、报告校验阶段标识（`validate report`）与 `"UNEXPECTED_SOURCE_SENTINEL_R04"`；② 断言桩记录中 **`plugin install` 调用次数为 `0`**（证明在 `source` 报告校验阶段即拒绝，未进入源码安装）；③ 断言捕获的 `log` 长度为 `0`（失败时绝不输出通过摘要）；
       - **清理异常无摘要负例**：所有三形态校验/安装均正常完成后，注入捕获 `capturedWorkDir` 并抛模拟 `EBUSY` 异常的 `cleanupFn`（同时通过 `t.after(() => { if (capturedWorkDir) rmSync(capturedWorkDir, { recursive: true, force: true }); })` 保证测试自身收尾不遗留临时源码副本），断言：① `runOfficialAgyValidateCheck` 抛出该 `EBUSY` 错误；② 桩记录证明全部三形态均已完整跑完 `validate → install → list → SessionStart` 后才触发清理异常（避免前序校验失败被 `finally` 覆盖）；③ 捕获的 `log` 长度为 `0`（证明 `log(summary)` 位于整个 `try/finally` 正常结束之后，清理失败绝不提前输出成功摘要）。
     - `Scenario: --agy-validate 校验三种形态、完成隔离安装与组件发现并在缺 CLI 时按模式处理`：
       - **缺 `agy` 场景（空 `PATH` + 空 `cwd` 双重隔离，证明 `agy` 分支构建前跳过且空桩不能假绿）**：新建完全空的临时 `emptyBin`（严禁复用 `path.dirname(process.execPath)`）与完全空的临时 `emptyCwd`（防 Windows `libuv` 优先搜索当前工作目录命中 `agy.exe`），通过绝对路径启动 `path.join(repoRoot, "scripts", "check-plugin.mjs")`：① 子进程以 `cwd: emptyCwd`、`PATH = emptyBin` 运行 `--agy-validate`，断言退出码 `0`、stderr 含软跳过提示且 stdout 不含三形态通过摘要；② 直接调用 `runOfficialAgyValidateCheck` 时传入确定不存在的可执行入口 `agyCommand: [path.join(emptyBin, "nonexistent-agy")]`（绝不误命中宿主 `agy`）、带调用计数器的 `buildDistributionFn` 与捕获 `log`，在非强制模式（`requireAgy: false`）**同时断言 `result?.skipped === true`、`buildCalls === 0` 与 `log.length === 0`**（空桩 `return {}` 必失败），并在强制模式（`requireAgy: true`）断言抛出含缺 `agy` 诊断的 Error 且 `buildCalls === 0`、`log.length === 0`；③ 同 `cwd: emptyCwd`、`PATH = emptyBin` 运行子进程 `--agy-validate --require-agy`，断言退出码 `1`、stderr 含缺 `agy` 诊断且 stdout 不含三形态通过摘要；
       - **缺 `npm` 独立夹具（验证 `env` 贯通且未进入 `tar`）**：构造仅含 `tar`、不含 `npm`/`npm.cmd` 的隔离目录 `tarOnlyBin`，调用 `runOfficialAgyValidateCheck`（传真实 `buildDistribution` + 透传记录 `spawnImpl` spy + 记录型 `agyCommand: [process.execPath, okStub]` + 捕获 `log`），断言 `okStub` 记录到 `["--version"]`、异常明确指明 `npm`（`ENOENT` / `npm`）、spy 记录到 `tar` 调用次数为 `0` 且 `log` 长度为 `0`；
       - **缺 `tar` 独立夹具（保留可启动 `npm` 的 `node` 入口，证明 `npm` 先成功再在 `tar` 阶段失败）**：构造不含 `tar`/`tar.exe` 的隔离目录 `npmOnlyBin`（POSIX 下放置指向 `process.execPath` 的 `node` 软链与从宿主 `PATH` 解析出的真实 `npm` 软链/转发脚本；Windows 下放置 `npm.cmd` 与转发至宿主真实 `npm-cli.js` 的同源 `node_modules/npm/bin/npm-cli.js`，无需 Windows 软链权限），调用 `runOfficialAgyValidateCheck`（传真实 `buildDistribution` + 透传记录 `spawnImpl` spy + 记录型 `agyCommand: [process.execPath, okStub]` + 捕获 `log`），断言：① `okStub` 记录到 `["--version"]`；② 透传 spy 记录到真实 `npm pack` 调用且**`status === 0` 成功完成**（排除 POSIX 缺 `node` 导致 `npm` 退出 `127` 的提前失败）；③ 异常明确指明 `tar`（`ENOENT` / `tar`），且 `log` 长度为 `0`；
       - **`agy` 存在但校验失败场景**：通过跨平台 `agyCommand: [process.execPath, failValidateStub]`（桩记录每次 `argv`，`--version` 退出 `0`、`plugin validate` 退出 `1`）与捕获 `log`，断言确实先完成了 `--version` 并抵达 `plugin validate` 阶段、抛出含 `agy plugin validate` 诊断的错误，且 `log` 长度为 `0`（失败时不打印通过摘要）；
       - **真实 `check-plugin.mjs --codex-validate --agy-validate` 双标志组合执行测试**：
         - 全平台（`Linux`/`macOS`/`Windows` 均适用，构造**含真实 `node`/`npm`/`tar` 但严格不含 `codex` 与 `agy`** 的隔离 `buildOnlyPath`：POSIX 为仅含宿主 `node`/`npm`/`tar` 软链的临时目录，Windows 为含 `npm.cmd` + 同源转发 `npm-cli.js` 的临时目录并拼接 `%SystemRoot%\System32`，同时校验 `System32` 与 `repoRoot` 均不含 `codex.exe`/`codex.com`/`agy.exe`/`agy.com`，外层由绝对路径 `process.execPath` 启动）：以 `cwd: emptyCwd`、`PATH = buildOnlyPath` 启动真实 `check-plugin.mjs --codex-validate --agy-validate --require-agy`（使前序既有 `runOfficialCodexInstallCheck` 正常完成 Git 包构建并在缺失 `codex` 时软跳过，绝不在 `npm` 阶段提前报错），断言 stderr **同时包含 Codex 软跳过提示与缺 `agy` 诊断**、退出码 `1` 且 stdout 不含 `agy` 通过摘要（证明两分支顺序执行、互不互斥）；
         - POSIX（Linux/macOS）：在隔离 `shimBin` 中放入记录型 fake `codex`（处理 `plugin marketplace add`、`plugin add` 并在 `$CODEX_HOME/plugins/cache/...` 写入 `skills/exploring/SKILL.md`，以及响应 `initialize`/`hooks/list`/`plugin/read` 的 `app-server` 使其真实通过）+ 记录型 fake `agy`（`--version` 退出 `0`、`plugin validate` 退出 `1`）+ 指向宿主 `node`/`npm`/`tar` 的软链，分别覆盖① **Codex 真实成功 + `agy` 失败**（断言 stdout 含 Codex 通过摘要、trace 记录到 `agy --version` 与 `agy plugin validate`、退出码 `1` 且无 `agy` 通过摘要）与② **Codex 软跳过（移除 `codex`）+ `agy` 失败**（断言 stderr 含 Codex 软跳过提示、trace 仍记录到 `agy` 执行、退出码 `1`）；
       - **帮助文本与参数组合边界**：断言 `node scripts/check-plugin.mjs --help` 输出包含六处清单描述、`--agy-validate` 与 `--require-agy`；验证 `check-plugin.mjs --root <tmp> --agy-validate` 返回退出码 `2` **且 stderr 匹配 `/--agy-validate cannot be combined with a non-default --root/`**；验证 `--require-agy` 单独使用返回退出码 `2` 且报明确依赖错误；
       - 若本机存在 `agy`，真实运行 `node scripts/check-plugin.mjs --agy-validate --require-agy` 并断言退出码 `0`，stdout 摘要明确覆盖 `source`、`portable`、`git` 三种形态的校验、各自隔离安装（13 skills、1 hook 组 `spec-dev-session`）与安装后 `SessionStart` 实跑通过。
  2. `scripts/tests/distribution.test.mjs`：
     - 断言 `scripts/lib/agy-plugin-check.mjs` 随 `npm`/`portable`/`git` 分发保留；
     - 扩展既有 job 级 `runner.` 检查：覆盖工作流中**所有 job**（不只第一个 `split('    steps:')[0]`）；
     - `Scenario: 发布流水线权限收敛、提交绑定、矩阵前置与单次发布解耦`：
       - 断言 `.github/workflows/test.yml` 与 `.github/workflows/distribution.yml` 均使用合法块式 YAML 映射（禁止在流式 `{ ... }` 中写未加引号的 `${{ ... }}` 表达式，并通过 YAML 解析校验确保两份工作流均可正常加载）；
       - 断言 `.github/workflows/test.yml` 与 `.github/workflows/distribution.yml`（限定检查 `validate-matrix` job）均包含 `ubuntu-22.04`、`ubuntu-24.04`、`macos-15`、`macos-26`、`windows-2022`、`windows-2025` 六个 Runner、Unix 安装步显式 `shell: bash` + `set -euo pipefail` 调 `install.sh`（`$HOME/.local/bin`）、Windows 调 `install.ps1`（`LOCALAPPDATA` + `agy\bin`，不得出现 `$env:USERPROFILE\.local\bin`）、Windows 检出前设 `core.autocrlf false`、且均将 `Get-Command agy`、`--agy-validate --require-agy`、`validate-skills.mjs --size-only`、`check-openai-sync.mjs` 与单测拆分为独立 step；
       - 断言 `distribution.yml` 顶层与 `prepare` / `validate-codex` / `validate-matrix` 全部前置 job 均无 `contents: write`（收敛为 `contents: read`），**全部 4 个 job（含 `distribute`）的 `actions/checkout@v4` 均带 `persist-credentials: false`**，且无 job 级凭据 env（凭据仅限必要的远端读/写步骤经步骤级临时认证按需传入）；`prepare` 声明块式 `outputs:` 映射 `tag` 与 `sha`（步骤 `id: resolve` 写入 `$GITHUB_OUTPUT`），区分 `push`（检出 `github.sha`）与 `workflow_dispatch`（检出 `refs/tags/<inputs.tag>`）；`validate-codex`（运行 `@openai/codex` 安装、`--codex-validate` 与发版单测）、`validate-matrix` 与 `distribute` 均检出并做非空校验 `needs.prepare.outputs.sha`；仅 `distribute` job 声明 `permissions:` 含 `contents: write`、`needs: [prepare, validate-codex, validate-matrix]`、不挂 matrix、**且 `distribute` 内不含 Codex 安装或 `node --test` 校验步骤**；断言 `distribute` 步骤严格满足顺序：`Build filtered plugin and archives` → `Verify remote tag before publishing dist` → `Publish filtered Git branch`（紧接 `- uses: actions/upload-artifact@v4`，不在二者之间插入新命名 step！）→ `Verify remote tag before publishing GitHub Release` → `Publish GitHub Release`；
       - **`prepare` 事件绑定与 `distribute` 双点远端 tag 复核真实行为测试**（裸仓测试专用 env 显式删除 `GITHUB_TOKEN` 与 `GH_TOKEN`，并在执行后校验 `.git/config` 未持久化任何认证 header）：分别提取 `prepare`（步骤 `id: resolve`）、`Verify remote tag before publishing dist` 与 `Verify remote tag before publishing GitHub Release` 三段脚本，对隔离 bare remote 实跑并断言退出码、`$GITHUB_OUTPUT` 与错误诊断：① `prepare` 在 `push` 下附注 tag（peeled `^{}`）与轻量 tag 均等于 `GITHUB_SHA` 时通过并向 `$GITHUB_OUTPUT` 写入 `tag=` 与 `sha=<GITHUB_SHA>`；② **`prepare` 在 `push` 排队期 tag 改指另一同版本号提交 B（`remote_tag_sha !== GITHUB_SHA`）时拒绝（退出码 `1`）**；③ **`prepare` 在 `workflow_dispatch` 下使用触发 `GITHUB_SHA`（分支提交 A）异于目标 tag 提交 B 的场景**，断言通过并向 `$GITHUB_OUTPUT` 写入 `sha=<提交 B>`（严禁误写 `GITHUB_SHA`）；④ **`prepare` 在 `workflow_dispatch` checkout 后远端 tag 由提交 B 改指同版本号提交 C（`remote_tag_sha !== HEAD`）的反例**，断言退出码 `1`、输出 SHA 不一致诊断且 `$GITHUB_OUTPUT` 无有效输出；⑤ 对 `Verify remote tag before publishing dist` 与 `Verify remote tag before publishing GitHub Release` **两个复核步骤分别**验证五场景——附注 tag 匹配（优先 peeled `^{}`）、轻量 tag 匹配（回退直接 ref）、tag 改指另一提交拒绝、远端缺失 tag 拒绝、远端查询失败拒绝。
  3. `scripts/tests/release-hooks.test.mjs`：
     - 更新 `explicit release` 断言预期 `check-plugin` 参数为 `['--codex-validate', '--agy-validate']`；
     - 在校验桩新增独立 `FAIL_AGY` 触发条件（仅当 `process.env.FAIL_AGY === '1' && process.argv.includes('--agy-validate')` 时退出 `1`），新增 `--agy-validate` 单独失败（`--codex-validate` 成功场景下）时发版完整回滚版本文件与提交的测试（旧版未传 `--agy-validate` 时必失败）。

- [x] **步骤 2：确认有效红**

  运行：`node --test scripts/tests/agy-plugin-check.test.mjs scripts/tests/distribution.test.mjs scripts/tests/release-hooks.test.mjs`
  预期（逐 Scenario，无 `ERR_MODULE_NOT_FOUND`、缺失导出 `SyntaxError` 或空桩 `TypeError`）：
  - `isStrictSubdir`、`assertAgyValidationReport`、`installAndVerifyAgyPlugin` 与编排层 `source`/缺 `agy`（`result?.skipped === true` 与 `requireAgy: true` 抛错）/清理异常负例单测：空桩返回 `false`/`{}` 且未抛错，全部目标断言稳定失败（无空桩假绿）；
  - `resolveWindowsNpm`、`resolveWindowsTar` 与 `buildDistribution` 注入 `env`/`tempDir`/`spawnImpl` 独立单测：空桩返回 `null` 在前置对象/字符串断言处有效红（不抛 `TypeError`），`buildDistribution` 捕获异常或未触发 spy 均稳定抵达目标断言并失败（Linux/macOS/Windows 均无假绿或提前未捕获崩溃）；
  - `Scenario: --agy-validate 校验三种形态...`（含双标志组合测试）：`check-plugin.mjs --help` 缺新选项，`--agy-validate` 报 `Unknown option: --agy-validate`（退出码 `2`），不匹配软跳过/参数组合错误文案/`0` 退出断言；
  - `Scenario: 发布流水线权限收敛、提交绑定...`：`test.yml`/`distribution.yml` 缺矩阵、`prepare` `push` SHA 绑定、`validate-codex` 只读拆分、双点远端 tag 复核、凭据收敛、独立 step 与 Windows 安装路径，断言失败；
  - `release-hooks.test.mjs`：`release.mjs` 仅传 `['--codex-validate']`，未传 `--agy-validate`，导致参数断言与 `FAIL_AGY` 独立回滚用例均有效红。

- [x] **步骤 3：最小实现**

  - 更新 `scripts/build-distribution.mjs`：
    - 扩展接口为 `buildDistribution(output, { format = "portable", env = process.env, tempDir = os.tmpdir(), spawnImpl = spawnSync } = {})`，内部临时打包目录经 `mkdtempSync(path.join(tempDir, "spec-dev-pack-"))` 创建，子进程统一经 `spawnImpl` 调用且环境变量从传入的 `env` 剥离 `GIT_*` 后构造（不再硬编码读取 `process.env`）；
    - 新增大小写无关 env 读取 helper `getEnvCaseInsensitive(env, name)`；导出并实现 `resolveWindowsNpm(env, npmArgs = [])`：按 `env` 大小写无关的 `PATH`/`Path`（按 `path.delimiter` 分割，Windows 下去除条目首尾可选引号）逐目录严格查找 `npm.cmd`（**不接受 `npm.exe`，亦不读取或回退继承的 `env.npm_execpath`**）；未找到则抛出 `ENOENT`（`code: "ENOENT"`, `path: "npm"`）；找到 `npm.cmd` 时若同源 `node_modules/npm/bin/npm-cli.js` 存在则返回 `{ command: process.execPath, args: [npmCliJs, ...npmArgs], mode: "node-cli", windowsVerbatimArguments: false, envOverrides: {} }`（`shell: false`，零 `cmd.exe` 元字符展开、零 `DEP0190`）；无同源 `npm-cli.js` 时通过 `getEnvCaseInsensitive(env, "ComSpec") || "cmd.exe"` 返回 `{ command: comspec, args: ["/d", "/s", "/c", "\"\"%__SPEC_DEV_NPM_CMD%\" \"%__SPEC_DEV_NPM_ARG_0%\" ...\""], mode: "cmd-fallback", windowsVerbatimArguments: true, envOverrides: { __SPEC_DEV_NPM_CMD: npmCmd, __SPEC_DEV_NPM_ARG_0: ..., ... } }`（拒绝含 `"`/`\r`/`\n`/`\0` 的非法参数，借助 `cmd.exe` 单次环境变量展开保证空格/`&`/中文/字面 `%NAME%` 无损传递）；`buildDistribution` 调用 `spawnImpl` 时透传 `windowsVerbatimArguments: resolved.windowsVerbatimArguments` 并合并 `resolved.envOverrides`；
    - 导出并实现 `resolveWindowsTar(env)`：按 `env` 大小写无关的 `PATH`/`Path` 严格查找 `tar.exe` 返回绝对路径（未找到抛出 `ENOENT` 且 `path: "tar"`，防止 `CreateProcessW` 隐式回退 `C:\Windows\System32\tar.exe` 绕过隔离 `PATH`）；`tar` 解压时在 Windows 下使用 `resolveWindowsTar(cleanEnv)` 返回的绝对路径，全平台统一以 `cwd: temporary`、相对文件名 `pack.filename`（避免 Windows 盘符 `C:\...` 被 GNU tar 误判为远程主机）、剥离 `GIT_*` 后的注入 `env` 经 `spawnImpl` 调用。
  - 完善 `scripts/lib/agy-plugin-check.mjs`：
    - 导出并实现 `isStrictSubdir(parent, target, pathImpl = path)`：`const rel = pathImpl.relative(pathImpl.resolve(parent), pathImpl.resolve(target)); return rel !== "" && rel !== ".." && !rel.startsWith(".." + pathImpl.sep) && !pathImpl.isAbsolute(rel);`；
    - 统一环境变量清理与形态隔离 helper：剥离继承的 `GIT_*` 与 `SPEC_DEV_*`，显式注入 `AGY_CLI_DISABLE_AUTO_UPDATE: "true"`，支持 `agyCommand`（默认 `["agy"]`）以便跨平台单测；提供 `createIsolatedAgyEnv(baseEnv, isolatedHome, isolatedStateDir)` 写入独立 `HOME`、`USERPROFILE`（Windows 同步设置 `HOMEDRIVE`/`HOMEPATH`）与 `SPEC_DEV_SESSION_STATE_DIR`；
    - 实现 `probeAgyCli({ agyCommand, env, timeoutMs })`：**探测前先创建独立临时 `probeHome`，并将 `probeStateDir = path.join(probeHome, ".spec-dev-state")` 置于 `probeHome` 之内**，经 `createIsolatedAgyEnv` 构造隔离环境运行 `agy --version`，并在内部 `finally` 中原子清理整个 `probeHome`（同时清理 `probeStateDir`，绝不触碰真实用户 `$HOME/.gemini`）；`ENOENT && path === agyBin` 返回 `{ available: false }`，其余错误抛出含阶段信息的 Error；
    - 实现 `assertAgyValidationReport`（先将 `report.manifest` 与每条 `finding.file` 的 `\` 规范化为 `/`；严格校验 `manifest === ".antigravity-plugin/plugin.json"`、`components.skills === expectedSkills`、`components.hooks === expectedHooks`（恰好 1 个）、0 `error`、0 `no logo` note、按 `format` 精确过滤多工具警告：`source`/`portable` 允许 `AGENTS.md`/`commands`/`hooks/hooks.json`/`plugin.json`，`git` 仅允许 `AGENTS.md`/`commands`/`hooks/hooks.json`；任何失败抛出包含 `[${format}] agy plugin validate report` 阶段标识与具体违规 finding/字段信息的 Error）；
    - 实现 `runAgyValidate(targetDir, { agyCommand, env, timeoutMs })`（在传入的隔离 `env` 下运行 `agy plugin validate <targetDir> --json`，正确处理 `ENOENT`、`ETIMEDOUT` 与非 `0` 退出，错误消息包含 `agy plugin validate` 阶段信息）；
    - 实现 `installAndVerifyAgyPlugin(targetDir, { expectedVersion, expectedSkills, expectedHookGroups, forbidLeakedPaths, isolatedHome, isolatedStateDir, agyCommand, env, timeoutMs, realpathImpl = realpathSync })`：若调用方已传入 `isolatedHome`/`isolatedStateDir`（如由 `runOfficialAgyValidateCheck` 在 `validate` 之前统一创建）则直接复用，单独调用时则自行创建并在内部 `finally` 清理；构造独立测试 Git 仓库与唯一 `conversationId`，依次运行 `agy plugin install <dir>` 与 `agy plugin list --json`，**先严格断言 `Array.isArray(list) && list.length === 1`**（整份安装列表仅含唯一条目，拒绝任何额外无关插件），再断言 `list[0].name === "spec-dev"`、`version === expectedVersion`、`enabled === true`、`isStrictSubdir(realpathImpl(isolatedHome), realpathImpl(list[0].path)) === true`（越界时抛含 `outside isolated HOME` 专属诊断的 Error，拒绝 `isolatedHome` 自身、同名前缀兄弟目录与跨盘符路径）、`skills` 集合与期望 13 个 skill 精确一致、`hooks` 精确等于 `["spec-dev-session"]`、检查 `forbidLeakedPaths`（`portable`/`git` 安装目录不含 `.spec-dev` 与 `scripts/tests`）；随后从 `list[0].path` 读取 `hooks.json` 并以 `cwd: list[0].path` 与同一隔离 `formEnv` 实跑 `SessionStart` 命令（传入隔离测试 Git 仓库的官方事件 JSON），断言退出码 `0` 且输出合法 `{"injectSteps":[{"systemMessage":{"systemMessage":"..."}}]}`（含 `1 spec(s): 1 active`）；
    - 实现 `runOfficialAgyValidateCheck({ repoRoot, requireAgy, agyCommand, buildDistributionFn, env, log = console.log, cleanupFn })`：
      1. 先调用 `probeAgyCli({ agyCommand, env })`（内部自带临时 HOME 并在探测结束立即清理）：若 `{ available: false }`，当 `requireAgy` 为真时抛错退出 `1`，否则打印软跳过告警并立即返回 `{ skipped: true }`（零次调用 `buildDistributionFn`，不打印通过摘要）；
      2. 在 `let summary; try { ... } finally { (cleanupFn ?? defaultCleanup)(workDir); }` 中准备临时工作目录与三形态待测物：① `source` 安装用源码副本（复制 `repoRoot` 保留 `.spec-dev`/`scripts/tests`，仅排除 `.git`/`.worktrees`/`node_modules`/`.DS_Store`）；② `buildDistributionFn(..., { format: "portable", env })`；③ `buildDistributionFn(..., { format: "git", env })`；
      3. **三形态对称校验与全流程隔离**：对 `[ { format: "source", validateDir: repoRoot, installDir: sourceCopy, forbidLeakedPaths: [] }, { format: "portable", validateDir: portableDir, installDir: portableDir, forbidLeakedPaths: [".spec-dev", "scripts/tests"] }, { format: "git", validateDir: gitDir, installDir: gitDir, forbidLeakedPaths: [".spec-dev", "scripts/tests"] } ]` 统一循环——**在调用 `runAgyValidate` 之前先为当前形态创建独立的 `formHome`、`formStateDir` 与 `formEnv`**（确保 `agy plugin validate` 同样只初始化该形态临时 `.gemini`，绝不触碰真实用户 `$HOME`），依次执行 `const report = runAgyValidate(target.validateDir, { agyCommand, env: formEnv })` → `assertAgyValidationReport(report, { expectedSkills: 13, expectedHooks: 1, format: target.format })` → `installAndVerifyAgyPlugin(target.installDir, { ..., isolatedHome: formHome, isolatedStateDir: formStateDir, agyCommand, env: formEnv })`，全部通过后在 `try` 内计算 `summary`；
      4. **`finally` 仅负责清理临时目录**；**在整个 `try / finally` 正常结束之后**再调用 `log(summary)` 输出三形态通过摘要并返回 `{ skipped: false, summary }`（任何校验失败或清理异常均在 `log(summary)` 之前抛出，绝不打印矛盾的成功摘要）。
  - 在 `scripts/check-plugin.mjs` 新增 `--agy-validate` 与 `--require-agy` 选项（`--require-agy` 为强制校验选项，仅可配合 `--agy-validate`，单独传入返回退出码 `2`；拒绝 `--agy-validate` 与非默认 `--root` 混用并输出专属错误退出码 `2`；更新 `printUsage()` 覆盖六处清单与两个新选项），与 `if (codexValidate)` 独立并列顺序接入 `if (agyValidate) { runOfficialAgyValidateCheck(...); }`（绝不写成 `else if`）。
  - 更新 `scripts/release.mjs`：发版校验传入 `["--codex-validate", "--agy-validate"]`。
  - 更新 `.github/workflows/test.yml`：
    - `matrix.os: [ubuntu-22.04, ubuntu-24.04, macos-15, macos-26, windows-2022, windows-2025]`（`fail-fast: false`）；
    - Windows Runner 在 `actions/checkout@v4` 之前执行 `git config --global core.autocrlf false`；
    - 按 `runner.os` 分支安装 `agy`：
      - Unix（显式 `shell: bash` + `set -euo pipefail`）：`curl -fsSL https://antigravity.google/cli/install.sh | bash` + `echo "$HOME/.local/bin" >> "$GITHUB_PATH"`；
      - Windows（`shell: pwsh`）：`irm https://antigravity.google/cli/install.ps1 | iex` + `Join-Path $env:LOCALAPPDATA "agy\bin" | Out-File -FilePath $env:GITHUB_PATH -Encoding utf8 -Append`；
    - 所有后续校验拆分为独立 step（彻底杜绝 Windows PowerShell 多行 `run` 掩盖错误）：
      1. `Verify agy CLI`（Unix：`command -v agy && agy --version`；Windows：`Get-Command agy; agy --version`）；
      2. `Validate Antigravity plugin`：`node scripts/check-plugin.mjs --agy-validate --require-agy`；
      3. `Validate skill sizes`：`node scripts/validate-skills.mjs --size-only`；
      4. `Check openai.yaml sync`：`node scripts/check-openai-sync.mjs`；
      5. `Run tests`（Linux/macOS 跑 `npm test`；Windows 跑原生跨平台单测集：`agy-hook-protocol`、`agy-plugin-check`、`manifests`、`validate-keywords`、`codex-hook-check`、`host-compat`、`search-clause`、`workflow-simplify`、`workflow-consistency`、`ui-prototype-fidelity`、`acceptance-env`、`status-entry`、`status-parse`、`status-plan`、`numbering-docs`、`policy-documents`）。
  - 更新 `.github/workflows/distribution.yml`：
    - 顶层权限收敛为 `permissions: { contents: read }`（工作流内全部含 `${{ ... }}` 表达式的 `outputs:` 与 `env:` 均采用标准块式 YAML 映射，严禁流式 `{ ... }` 映射），**全部 4 个 job 的 `actions/checkout@v4` 均显式设 `persist-credentials: false`**，禁止 job 级凭据 env 与持久化 `.git/config`，仅允许必要的远端读/写步骤通过步骤级临时认证按需传入（同时保留无 token 的本地裸仓路径）；
    - 新增只读 `prepare` job（`runs-on: ubuntu-24.04`，使用块式 `outputs:` 分别映射 `tag` 到 `${{ steps.resolve.outputs.tag }}`、`sha` 到 `${{ steps.resolve.outputs.sha }}`）：统一计算 `RELEASE_TAG = inputs.tag || github.ref_name`，**先于 `actions/checkout@v4` 以独立步骤校验 `^v[0-9]+\.[0-9]+\.[0-9]+$`**（拦截恶意或畸形 `inputs.tag` 注入 ref）；随后 `actions/checkout@v4` 按事件源区分检出 `ref: ${{ github.event_name == 'push' && github.sha || format('refs/tags/{0}', inputs.tag) }}`（`persist-credentials: false`）；再由独立步骤 `Verify release tag and resolve immutable commit SHA`（`id: resolve`，步骤级块式 `env:` 传入 `GITHUB_TOKEN: ${{ github.token }}`，仅在 `[ -n "${GITHUB_TOKEN:-}" ]` 时注入进程级 `GIT_CONFIG_COUNT=1` 只读 `http.https://github.com/.extraheader` 执行 `git ls-remote --tags origin "refs/tags/${RELEASE_TAG}" "refs/tags/${RELEASE_TAG}^{}"`，兼容公私仓与本地裸仓测试）优先取 peeled `^{}` SHA（轻量 tag 回退直接 ref SHA），校验 `v<package.json.version> === RELEASE_TAG`，且**在 `push` 事件下严格校验 `remote_tag_sha === GITHUB_SHA` 且 `$(git rev-parse HEAD) === GITHUB_SHA`**（彻底消除 `prepare` 之前的标签改指窗口），在 `workflow_dispatch` 事件下校验 `remote_tag_sha === $(git rev-parse HEAD)`，最后向 `"$GITHUB_OUTPUT"` 写入 `tag=${RELEASE_TAG}` 与 `sha=${remote_tag_sha}`；
    - 新增只读 `validate-codex` job（`runs-on: ubuntu-24.04`，`needs: [prepare]`，继承 `contents: read`，`persist-credentials: false`，检出 `ref: ${{ needs.prepare.outputs.sha }}` 并首先核验 `EXPECTED_SHA="${{ needs.prepare.outputs.sha }}"` 非空且等于 `$(git rev-parse HEAD)`）：承接原 `distribute` 内的 `Install Codex for hook discovery validation`（`@openai/codex@0.164.0`）、`node scripts/check-plugin.mjs --codex-validate` 与发版/分发单测（`distribution` / `codex-hook-check` / `hook-protocol` / `release-hooks` / `release-publish`），彻底将前置校验与第三方包安装迁出写权限环境；
    - 新增只读 `validate-matrix` job（`needs: [prepare]`，继承 `contents: read`，`persist-credentials: false`，6 组 OS × OS 版本矩阵，统一检出 `ref: ${{ needs.prepare.outputs.sha }}` 并核验非空且等于 `HEAD`，Windows 检出前设 `core.autocrlf false`，按上述正确路径安装 `agy` 并拆分为独立 step 依次执行：① `Verify agy CLI`、② `Validate Antigravity plugin`（`node scripts/check-plugin.mjs --agy-validate --require-agy`）、③ `Validate skill sizes`（`node scripts/validate-skills.mjs --size-only`）、④ `Check openai.yaml sync`（`node scripts/check-openai-sync.mjs`）、⑤ `Run release validation tests`（`agy-hook-protocol.test.mjs` / `agy-plugin-check.test.mjs` / `manifests.test.mjs`）；注释说明 `agy` 官方安装脚本仅分发最新 SHA512 校验版，CI 打印版本号留痕、矩阵只读隔离写权限）；
    - 精简保留 `distribute` job（`runs-on: ubuntu-24.04`，`needs: [prepare, validate-codex, validate-matrix]`，job 级单独声明 `permissions: { contents: write }`，检出 `ref: ${{ needs.prepare.outputs.sha }}` 且 **`persist-credentials: false`**，首先核验 `EXPECTED_SHA` 非空且等于 `$(git rev-parse HEAD)`，不再运行 Codex 安装或任何测试）：
      - 保留 `Set package directory` 与 `Build filtered plugin and archives`（不传任何凭据 env，无持久化写凭据）；
      - 在 `Build filtered plugin and archives` 之后、紧邻 `Publish filtered Git branch` 之前新增独立 step `Verify remote tag before publishing dist`（步骤级块式 `env:` 传入 `GITHUB_TOKEN: ${{ github.token }}` 与 `EXPECTED_SHA: ${{ needs.prepare.outputs.sha }}`，仅在 `[ -n "${GITHUB_TOKEN:-}" ]` 时注入进程级 `GIT_CONFIG_COUNT=1` header 执行 `git ls-remote --tags origin "refs/tags/${RELEASE_TAG}" "refs/tags/${RELEASE_TAG}^{}"`，优先取 peeled `^{}` SHA，轻量 tag 回退直接 ref SHA，校验非空且等于 `$EXPECTED_SHA` 否则退出 `1`）；
      - 保留 `Publish filtered Git branch` 紧接 `- uses: actions/upload-artifact@v4`（不破坏既有 `distribution.test.mjs` 的 `split('      - uses:')` 切片契约）：在步骤 `env` 补充 `GITHUB_TOKEN: ${{ github.token }}`，并在脚本内仅当 `[ -n "${GITHUB_TOKEN:-}" ]` 时通过进程级 `GIT_CONFIG_COUNT=1` 临时注入 `http.https://github.com/.extraheader`（不写 `.git/config`，且在 `distribution.test.mjs` 无 `GITHUB_TOKEN` 的本地 bare remote 测试中零侵入跳过）；
      - 在 `actions/upload-artifact@v4` 之后、紧邻 `Publish GitHub Release` 之前新增独立 step `Verify remote tag before publishing GitHub Release` 执行同一远端 tag 复核（同样步骤级 `GITHUB_TOKEN` 与 `EXPECTED_SHA`）；
      - 保留原样 `Publish GitHub Release`（已有步骤级 `GH_TOKEN: ${{ github.token }}`）。

- [x] **步骤 4：确认绿并跑快检**

  运行：`node --test scripts/tests/agy-plugin-check.test.mjs scripts/tests/distribution.test.mjs scripts/tests/release-hooks.test.mjs scripts/tests/release-publish.test.mjs && node scripts/check-plugin.mjs --agy-validate --require-agy && node scripts/validate-skills.mjs --size-only && node scripts/check-openai-sync.mjs`
  预期：全部通过，本机 `agy` 对源码仓、`portable` 与 `git` 三种形态均实测通过原生校验、各自独立隔离安装、组件发现（13 skills、1 hook 组 `spec-dev-session`、0 logo note、0 非预期 warning）与安装后 `SessionStart` 实跑。

- [x] **步骤 5：提交**

  `git commit -m "feat(ci): 新增 --agy-validate 校验器与多系统跨版本 CI 矩阵"`

红转绿记录：先行红绿。红：`node --test scripts/tests/agy-plugin-check.test.mjs scripts/tests/distribution.test.mjs scripts/tests/release-hooks.test.mjs` 20 项新增/更新用例到达目标断言失败（空桩断言失败、Unknown option `--agy-validate`、工作流缺 `prepare` 与矩阵、`release.mjs` 未传 `--agy-validate`）。绿：补齐实现后 37/37 通过（1 项 Windows 专属跳过）、真实 `agy 1.5.30` 三形态 `--agy-validate --require-agy` 全链路通过，三项静态校验全部通过。

---

### 任务 5：多宿主与用户文档全量同步

**交付与验证**：将 Antigravity（`agy`）同步登记到宿主映射表、插件根解析、守卫文档与模板、双语 README（平台支持表、安装命令、目录结构）及 `AGENTS.md`（六处版本号与静态校验说明）。覆盖 spec Requirement「文档同步」。

**文件**：

- 修改：`skills/requirement-analysis/references/host-compat.md`（各宿主工具表增加 Antigravity 列/说明：`ask_question`、`invoke_subagent`、进度工具 `update_steps`（注明可用时用、不可用按落盘文件降级）、现行文件工具 `write_file`/`edit_file`/`read_file`、`.agents/hooks.json`、`~/.gemini/config/plugins/`）
- 修改：`skills/requirement-analysis/references/plugin-root.md`（第 1 步绝对路径描述补齐 Windows 盘符 `C:\...` 与 UNC `\\...`；第 3 步已安装插件目录补入 Antigravity `~/.gemini/config/plugins/<plugin>/`，并说明 Antigravity 不加载 `commands/` 时如何通过已安装插件目录直接运行 `scripts/doctor.mjs` 与 `scripts/status.mjs`）
- 修改：`guardrail/README.md`、`guardrail/README.zh-CN.md`（防线分层表与说明补入 Antigravity `.agents/hooks.json` 的 `PreToolUse` / `SessionStart`、执行目录为 `.agents/`、`node ../scripts/spec-dev/...` 相对路径及 `run_command` shell 写入由 Git hooks/CI 兜底的边界说明）
- 修改：`guardrail/templates/AGENTS.md.snippet`、`guardrail/templates/CLAUDE.md.snippet`（守卫覆盖宿主说明补入 Antigravity `.agents/hooks.json`）
- 修改：`README.md`、`README.zh-CN.md`（安装方式补 `agy plugin install`；平台支持表补 Antigravity 行；**同步运行时依赖表 L212–222**：`soft` 行补入 `agy` CLI，说明本地开发/发版检查软跳过、CI 经 `--require-agy` 强制校验并保持双语行数与分级对称；目录结构补 `.antigravity-plugin/`、`hooks.json`、`assets/logo.svg`；明确 Antigravity 下运行 `doctor`/`status` 的方式；**同步维护者参考节 L265–294**：五处版本号 → 六处版本号、`--codex-validate --agy-validate`、缺 CLI 跳过说明与 `--require-agy`、L288 `distribution.yml` 只读 `prepare` + `validate-codex` + 6 组 `validate-matrix` 门禁说明、**L290 `test.yml` 区分 Linux/macOS 全量 `npm test` 与 Windows 原生跨平台单测集**并注明 Antigravity 与 Codex 均不加载 `commands/`、L294 成熟度分区补入 `.antigravity-plugin/plugin.json`）
- 修改：`AGENTS.md`（五处版本号 → 六处版本号，补充 `--agy-validate` / `--require-agy` 说明，保持现行 ADR-0013 口径）
- 测试：`scripts/tests/plugin-root.test.mjs`、`scripts/tests/host-compat.test.mjs`

**接口**：

- 消费：T03 与 T04 落地的 Antigravity 清单、hooks、安装器、诊断与校验器
- 产出：全仓一致的 Antigravity 多宿主文档与回归断言

- [x] **步骤 1：写失败测试**

  - 在 `scripts/tests/host-compat.test.mjs` 新增按文档职责拆分的断言（不要求七份文档重复抄写同一组路径）：
    - `skills/requirement-analysis/references/host-compat.md`：包含 `Antigravity`、`write_file` / `edit_file` / `read_file`、`ask_question`、`invoke_subagent`、`update_steps`（带降级说明）；
    - `skills/requirement-analysis/references/plugin-root.md`：包含 `~/.gemini/config/plugins`、Windows 绝对路径说明及 Antigravity 下调用 `doctor.mjs`/`status.mjs` 方式；
    - `README.md` 与 `README.zh-CN.md`：包含 `agy plugin install`、`.antigravity-plugin/`、`assets/logo.svg`、`hooks.json`、六处版本同步（不含过期的“五处版本号”/“five versions”）、运行时依赖表 `soft` 行含 `agy` CLI、`--agy-validate`、`--require-agy`、本地缺少 `agy` CLI 软跳过与 CI 强制校验说明，以及 `test.yml` 在 Linux/macOS 跑全量 `npm test`、Windows 跑精选跨平台测试集的明确区分（不再笼统宣称全平台均跑全量 `npm test`）；
    - `guardrail/README.md`、`guardrail/README.zh-CN.md`、`guardrail/templates/AGENTS.md.snippet`、`guardrail/templates/CLAUDE.md.snippet`：包含 `Antigravity` 与 `.agents/hooks.json`（README 另含 `run_command` 由 Git hooks/CI 兜底说明）；
    - `AGENTS.md`：包含六处版本号、`--agy-validate` 与 `--require-agy` 强制模式说明；
    - 断言除 `host-compat.md` 外，全部非 vendored `skills/**` 不泄漏 Antigravity 专有工具名（现行与已退役名均覆盖：`invoke_subagent|define_subagent|ask_question|update_steps|write_file|edit_file|read_file|replace_file_content|multi_replace_file_content|write_to_file`）。

- [x] **步骤 2：确认有效红**

  运行：`node --test scripts/tests/host-compat.test.mjs`
  预期：新增的各职责文档断言均到达目标断言并失败（各文档尚未登记 Antigravity 条目、README 仍写五处版本）。

- [x] **步骤 3：最小实现**

  - 按文件清单同步更新上述 9 份文档，保持 `README.md` 与 `README.zh-CN.md` 结构及运行时依赖表行数完全对称、保留 `plugin-root.test.mjs` 与 `status-entry.test.mjs` 依赖的全部既有短语与结构。
  - 注意：`host-compat.md` 中写入 Antigravity 专有工具名，其余 skill 文档不写任何 Antigravity 专有工具名；不写裸路径脚本命令以免触犯 `plugin-root.test.mjs`。

- [x] **步骤 4：确认绿并跑快检**

  运行：`node --test scripts/tests/host-compat.test.mjs scripts/tests/plugin-root.test.mjs scripts/tests/status-entry.test.mjs && node scripts/check-plugin.mjs --agy-validate --require-agy && node scripts/validate-skills.mjs --size-only && node scripts/check-openai-sync.mjs`
  预期：全部通过。

- [x] **步骤 5：提交**

  `git commit -m "docs(antigravity): 同步 Antigravity 宿主映射、安装文档与双语 README"`

红转绿记录：先行红绿。红：`node --test scripts/tests/host-compat.test.mjs` 新增用例 `Antigravity 多宿主文档按职责同步登记` 在 `host-compat.md` 缺少 `Antigravity` 处失败。绿：同步更新 9 份文档后 23/23 通过，`--agy-validate --require-agy` 与三项静态校验全部通过。

---

## 执行记录

- **隔离工作区**：`/Users/maverick/feature-dev/.worktrees/plan/2026-12-12-01-antigravity-plugin-support`
- **分支**：`plan/2026-12-12-01-antigravity-plugin-support`（基线提交 `cefeed06`；同步了主工作区中尚未提交的最新 spec 与 plan 修订）
- **环境**：Node.js `v26.8.2`、npm `11.19.1`、`agy 1.5.30`（零外部 npm 依赖，无需安装）
- **收尾预先决定**：做完再问
- **小偏差记录**：
  - 主工作区在开工前有未提交的最新 spec/plan 修订，已在隔离 worktree 首提交（`b966c934`）同步，保持 `main` 工作区未触碰。
- **独立双视角审查及处置**（`Spec Compliance Reviewer` + `Quality & Conventions Reviewer`，均只读审查 `b966c934...HEAD`，0 高严重性）：
  1. `[中]` `scripts/build-distribution.mjs` `findInPath` 改用 `statSync` 兼容软链化 `npm.cmd`/`tar.exe`，并在 `resolveWindowsNpm` 额外检查 `realpathSync(npmCmd)` 同源 `npm-cli.js`（已补复现测试并修复）。
  2. `[中]` `scripts/lib/agy-plugin-check.mjs` `createIsolatedAgyEnv` 大小写无关剥离 `HOME`/`USERPROFILE`/`HOMEDRIVE`/`HOMEPATH`/`AGY_CLI_DISABLE_AUTO_UPDATE`，消除 Windows 混写键/UNC 隔离残留（已补复现测试并修复）。
  3. `[中]` `scripts/tests/agy-plugin-check.test.mjs` 收紧缺 `npm`/`tar` 负例断言去除过宽 `|| err.code === "ENOENT"`，并为临时 ESM `npm-cli.js` 补 `package.json`（已修复）。
  4. `[中]` `plugin-root.md` 与双语 `README` 中 `node "~/.gemini/..."` 双引号阻止 POSIX `~` 展开，改为 `node "$HOME/.gemini/..."`；并移除原生插件安装自动把 `commands/` 转为 skill 的误导描述（已补复现测试并修复）。
  5. `[实测修正]` 响应审查疑点，在隔离 HOME 实测 `agy 1.5.30`：`agy plugin install https://github.com/FlameMida/spec-dev.git#dist` 忽略 `#dist` 克隆默认分支，而 `https://github.com/FlameMida/spec-dev/tree/dist` 才真正检出 `dist` 分支；双语 `README` 已同步修正并纳入测试锁定。
  6. `[低]` 收紧 `scripts/check-plugin.mjs` 与 `manifests.test.mjs` 的 `<svg>` 根标签 `viewBox` 全四值合法性校验（已补复现测试并修复）；统一双语 `README` 平台表子代理列能力描述、目录注释与 `guardrail/README*.md`、`AGENTS.md.snippet` 提及 Antigravity。
- **任务外发现 / 待 CI 实机关注**：
  - Windows Runner（`windows-2022`/`windows-2025`）在默认英文代码页（CP1252）下系统自带 `bsdtar`（`tar.exe`）处理含中文字符的 `-C <destination>` 参数与 6 组合远程 CI 矩阵的端到端运行，当前 macOS 环境无法直接实测，待推送或 CI 运行时关注验证。
- **收尾验证与交付选择**（用户询问门确认）：
  - 回归：全量 `npm test` 通过（`node --test` 264 pass / 0 fail / 1 Windows-only skip + `visual-path.test.sh` PASS）；三项静态校验全部通过（含真实 `agy 1.5.30` `--agy-validate --require-agy`）。
  - 验收：核心项 S1–S8 代验全部通过。
  - 交付：本地快进合并到 `main` 并清理隔离 worktree（不推送、不发版）。
