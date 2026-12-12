# Antigravity（agy）插件完整支持 实施计划

> **执行方式**：用 executing-plans skill 逐任务执行；没有该 skill 的环境从任务 1 起按序执行。进度只看本文件的复选框，完成一步勾一步。
>
> **偏差处理**：小偏差（路径笔误、意图明确的遗漏）就地修正并记入执行记录；接口、数据结构等契约级偏差停下问计划作者，不猜着改。
>
> **计划格式**：9.3

**目标**：为 `spec-dev` 补齐 Google Antigravity（`agy` CLI / App / IDE）完整原生插件支持，覆盖 `.antigravity-plugin/plugin.json`、1:1 图标 `assets/logo.svg`、插件根 `hooks.json`、工作区 `.agents/hooks.json` 守卫安装、hooks 协议适配、`doctor` 与 `check-plugin --agy-validate` 校验、6 组合跨操作系统 × 跨系统版本 CI 矩阵以及全套多宿主文档。

**Spec**：`.spec-dev/2026-12-12-01-antigravity-plugin-support/spec/antigravity-plugin-support-design.md`

**非目标与全局约束**：

- 不引入任何外部 MCP 服务器（`mcp_config.json`），保持 ADR-0003（skill 仅依赖 `skills/`、零外部 MCP 依赖）。
- 不把 `commands/` 复制改写成重复的 `skills/`；不在目标仓库 `.agents/hooks.json` 安装阻断型 `Stop` hook（与 Codex 对齐）。
- 不修改五处现有清单版本号数值本身（保持 `9.4.0`，新增 `.antigravity-plugin/plugin.json` 同为 `9.4.0`），不手改 `CHANGELOG.md`、不发版、不打 tag、不推送远端。
- 保持 Claude Code、Codex、Grok Build、Pi、Agent Plugins 1.0.0 既有协议与分发行为零回归（`git` 分发包仍删除根 `plugin.json` 兼容 Codex 0.164.0 hooks，但保留 `.antigravity-plugin/plugin.json`）。
- 不改写与 Antigravity 无关的历史 POSIX-only 测试（如 `visual-path.test.sh`）以迁就 Windows cmd；Windows CI 矩阵跑原生跨平台单测集。
- **获批更新的既有测试夹具与断言**（随 6 处版本同步、根级 `hooks.json` 校验与 `release.mjs` 传入 `--agy-validate` 同步更新）：
  1. `scripts/tests/manifests.test.mjs`：`五处版本号一致` 扩展为 6 处（加入 `.antigravity-plugin/plugin.json`）。
  2. `scripts/tests/release-hooks.test.mjs`：`versionFiles` 列表补入 `.antigravity-plugin/plugin.json`；`check-plugin --root` 夹具补入 `.antigravity-plugin/plugin.json`、`hooks.json`、`assets/logo.svg`；发版断言 `args: ['--codex-validate']` 更新为 `['--codex-validate', '--agy-validate']`。
  3. `scripts/tests/validate-keywords.test.mjs`：`check-plugin.mjs --root` 夹具补入 `.antigravity-plugin/plugin.json`、`hooks.json`、`assets/logo.svg`。
  4. `scripts/tests/doctor.test.mjs`：隔离插件根夹具补充验证 `hooks.agyDeclarative`。
  5. `scripts/tests/distribution.test.mjs`：分发包文件列表补入 `.antigravity-plugin/plugin.json`、`hooks.json`、`assets/logo.svg`；验证 `distribution.yml` 矩阵拆分后保留发布单 job 约束。

**架构与关键取舍**：

- 清单置于 `.antigravity-plugin/plugin.json`、组件与 `hooks.json` 置于插件根（官方多工具仓库规范，spec「关键决策」），保证源码仓、`portable` 与 `git` 三形态共存且互不冲突。
- 复用单一 `guardrail/session-context.mjs` 与 `guardrail/check-spec-drift.mjs`，仅通过 `--host antigravity` 适配输入/输出 JSON 与退出码 `0` 契约，不复制脚本副本。
- `distribution.yml` 拆为前置 6 组合 OS × OS 版本 `validate-matrix` job + `needs: [validate-matrix]` 单次 `distribute` job，避免多 OS 并发推送 `dist` 分支冲突。

**界面定稿**：无

**测试命令**：

- 单个测试：`node --test scripts/tests/<名称>.test.mjs`
- 快检：`node scripts/check-plugin.mjs && node scripts/validate-skills.mjs --size-only && node scripts/check-openai-sync.mjs`
- 受影响范围：`node --test scripts/tests/validate-keywords.test.mjs scripts/tests/manifests.test.mjs scripts/tests/distribution.test.mjs scripts/tests/release-hooks.test.mjs scripts/tests/release-publish.test.mjs scripts/tests/hook-protocol.test.mjs scripts/tests/agy-hook-protocol.test.mjs scripts/tests/agy-plugin-check.test.mjs scripts/tests/drift-guard.test.mjs scripts/tests/session-explain.test.mjs scripts/tests/guard-install.test.mjs scripts/tests/doctor.test.mjs scripts/tests/plugin-root.test.mjs scripts/tests/host-compat.test.mjs`
- 全量：`npm test`

**收尾预先决定**：做完再问

---

## 任务导航

| 任务 | 依赖 | 消费接口 | 产出接口 |
|---|---|---|---|
| T01 Antigravity 清单、图标、Schema 校验与六处版本同步 | — | — | `.antigravity-plugin/plugin.json`、`assets/logo.svg`、`scripts/schemas/antigravity-plugin-1.0.0.json`、`validate-output.mjs`（支持 `anyOf`/`oneOf`）、6 处版本同步的 `check-plugin.mjs`/`release.mjs` |
| T02 Antigravity Hooks 协议适配与插件根 `hooks.json` | T01 | `.antigravity-plugin/plugin.json`、`scripts/check-plugin.mjs` | 根级 `hooks.json`、`session-context.mjs --host antigravity`、`check-spec-drift.mjs --hook --host antigravity`、`check-plugin.mjs` 根 `hooks.json` 校验 |
| T03 守卫安装器接入 `.agents/hooks.json` 与 `doctor.mjs` 诊断扩展 | T02 | `session-context.mjs --host antigravity`、`check-spec-drift.mjs --hook --host antigravity`、根级 `hooks.json` | `guardrail/templates/antigravity-hooks.json`、幂等合并 `.agents/hooks.json` 的 `guardrail/install.mjs`、带 `platform.antigravity` 与 `hooks.agyDeclarative` 的 `scripts/doctor.mjs` |
| T04 `--agy-validate` 校验器与 6 组合多 OS 跨版本 CI 矩阵 | T01, T02 | `.antigravity-plugin/plugin.json`、`assets/logo.svg`、根级 `hooks.json`、`scripts/check-plugin.mjs` | `scripts/lib/agy-plugin-check.mjs`（`assertAgyValidationReport` / `runAgyValidate`）、`check-plugin.mjs --agy-validate`、`release.mjs` 双校验、6 组矩阵的 `test.yml` 与 `distribution.yml` |
| T05 多宿主与用户文档全量同步 | T03, T04 | T01–T04 全部清单、hooks、安装器、诊断与 CI 行为 | 更新后的 `host-compat.md`、`plugin-root.md`、`commands/doctor.md`、`guardrail/README*.md`、`guardrail/templates/*.snippet`、`README*.md`、`AGENTS.md` |

---

### 任务 1：Antigravity 清单、图标、Schema 校验与六处版本同步

**交付与验证**：打通 Antigravity 原生插件的第一条端到端闭环——提供符合官方 v1 schema 的 `.antigravity-plugin/plugin.json` 与 1:1 图标 `assets/logo.svg`，在 `validate-output.mjs` 补齐 `anyOf`/`oneOf` 支持并引入 vendored `antigravity-plugin-1.0.0.json`，将 6 处版本号同步、schema 校验与 logo 文件存在性接入 `check-plugin.mjs`、`release.mjs` 与 `package.json` 分发白名单。覆盖 spec Requirement「Antigravity 原生清单、图标与六处版本同步」的 2 个 Scenario。

**文件**：

- 创建：`.antigravity-plugin/plugin.json`
- 创建：`assets/logo.svg`
- 创建：`scripts/schemas/antigravity-plugin-1.0.0.json`
- 修改：`scripts/validate-output.mjs`（`validate` 新增 `anyOf` 与 `oneOf` 关键字支持）
- 修改：`scripts/schemas/README.md`（更新关键字表与 `## 契约清单` 登记 `antigravity-plugin-1.0.0`）
- 修改：`package.json`（`"files"` 补入 `.antigravity-plugin/`、`assets/logo.svg`）
- 修改：`scripts/check-plugin.mjs`（`assertManifestVersionsInSync` 扩展为 6 处，新增 `assertAntigravityPluginSchema` 校验 schema 与 `logo` 文件存在性）
- 修改：`scripts/release.mjs`（`versionedFiles` 加入 `.antigravity-plugin/plugin.json` 并在 `main()` 中调用 `writeVersionField` 同步版本）
- 测试：`scripts/tests/validate-keywords.test.mjs`、`scripts/tests/manifests.test.mjs`、`scripts/tests/distribution.test.mjs`、`scripts/tests/release-hooks.test.mjs`

**接口**：

- 消费：无
- 产出：
  - `validate(value, schema, pathLabel, errors)` 支持 `anyOf`、`oneOf`
  - `validateFileAgainstSchema("antigravity-plugin-1.0.0", filePath) -> Array<{path, expected, actual}>`
  - `.antigravity-plugin/plugin.json`（含 `name`/`displayName`/`version`/`description`/`logo`/`suggestedPrompts`/`author`/`homepage`/`repository`/`license`/`keywords`）与 `assets/logo.svg`

- [ ] **步骤 1：写失败测试**

  1. `scripts/tests/validate-keywords.test.mjs`：
     - 新增 `validate 支持 anyOf 与 oneOf 组合关键字`：测 `author` 接受字符串或合法 `{name, url}` 对象、拒绝非法类型或带未知键对象；测 `skills` 的 `oneOf` 接受非空字符串或非空字符串数组、拒绝数字和空串；
     - 新增 `Scenario: 六处清单版本同步与离线 schema 校验`：对真实 `.antigravity-plugin/plugin.json` 调用 `validateFileAgainstSchema("antigravity-plugin-1.0.0", ...)` 返回 `[]`；在临时夹具中将 `.antigravity-plugin/plugin.json` 的 `suggestedPrompts` 设为 4 条（超过 `maxItems: 3`）、将 `name` 改为非法 `"Spec_Dev"` 或将 `logo` 指向不存在文件，运行 `check-plugin.mjs --root <tmp>` 均断言非 `0` 退出；同步更新原有 `check-plugin.mjs --root` 夹具补上合法 `.antigravity-plugin/plugin.json` 与 `assets/logo.svg`。
  2. `scripts/tests/manifests.test.mjs`：
     - 将 `五处版本号一致` 更新为 `六处版本号一致`（加入 `.antigravity-plugin/plugin.json`）；
     - 新增 `Antigravity 清单具备 Marketplace 必需展示字段与本地 1:1 图标`：断言 `.antigravity-plugin/plugin.json` 含 `$schema`、`name === "spec-dev"`、`displayName`、`description`、`logo === "assets/logo.svg"`（且 `assets/logo.svg` 存在）、`suggestedPrompts` 为 1–3 条非空串、`author.name`、`license`、`keywords`。
  3. `scripts/tests/distribution.test.mjs`：
     - 在 `Scenario: portable 与 git 分发包均原生保留 Antigravity 清单与图标`（扩展既有 `npm pack` 与 `built plugin` 测试）中断言 `.antigravity-plugin/plugin.json` 与 `assets/logo.svg` 均存在于 `npm pack`、`portable`、`git` 及克隆后的 `dist` 分支中，而 `git` 仍省略根 `plugin.json`。
  4. `scripts/tests/release-hooks.test.mjs`：
     - 将 `versionFiles` 补入 `.antigravity-plugin/plugin.json`，并在 `explicit release` 中断言 `.antigravity-plugin/plugin.json` 版本同步升至 `1.0.1`，在 `check-plugin --root` 夹具补入 `.antigravity-plugin/plugin.json` 与 `assets/logo.svg`。

- [ ] **步骤 2：确认有效红**

  运行：`node --test scripts/tests/validate-keywords.test.mjs scripts/tests/manifests.test.mjs scripts/tests/distribution.test.mjs scripts/tests/release-hooks.test.mjs`
  预期：4 个测试文件均在目标断言处失败（`anyOf`/`oneOf` 不生效、`.antigravity-plugin/plugin.json` 与 `assets/logo.svg` 不存在、`release.mjs` 未同步第 6 处版本）。

- [ ] **步骤 3：最小实现**

  - 在 `scripts/validate-output.mjs` 的 `validate()` 中新增 `anyOf`（至少 1 个子 schema 零错误）与 `oneOf`（恰有 1 个子 schema 零错误）支持；在 `scripts/schemas/antigravity-plugin-1.0.0.json` 落盘官方 `https://antigravity.google/schemas/v1/plugin.json` schema，并在 `scripts/schemas/README.md` 同步关键字表与 `## 契约清单`。
  - 创建 1:1 简洁双主题可读矢量图标 `assets/logo.svg`（`viewBox="0 0 128 128"`，带约 10% 透明留白，深浅背景清晰可辨）。
  - 创建 `.antigravity-plugin/plugin.json`（version `9.4.0`、`$schema: "https://antigravity.google/schemas/v1/plugin.json"`、`name: "spec-dev"`、`displayName: "Spec Dev"`、`logo: "assets/logo.svg"`、3 条中英双语 `suggestedPrompts`、`author`/`homepage`/`repository`/`license`/`keywords` 覆盖全部 13 个 skill）。
  - 更新 `package.json` `"files"` 加入 `.antigravity-plugin/`、`assets/logo.svg`。
  - 更新 `scripts/check-plugin.mjs`：6 处版本号同步 + `assertAntigravityPluginSchema()`（无条件调用 `validateFileAgainstSchema("antigravity-plugin-1.0.0", ...)`，若声明了 `logo` 则校验该相对路径在 `repoRoot` 内真实存在且非越界）。
  - 更新 `scripts/release.mjs`：将 `.antigravity-plugin/plugin.json` 加入 `versionedFiles` 并调用 `writeVersionField(agyPluginJsonPath, ["version"], current, next)`。

- [ ] **步骤 4：确认绿并跑快检**

  运行：`node --test scripts/tests/validate-keywords.test.mjs scripts/tests/manifests.test.mjs scripts/tests/distribution.test.mjs scripts/tests/release-hooks.test.mjs scripts/tests/plugin-root.test.mjs && node scripts/check-plugin.mjs && node scripts/validate-skills.mjs --size-only && node scripts/check-openai-sync.mjs`
  预期：全部通过。

- [ ] **步骤 5：提交**

  `git commit -m "feat(antigravity): 新增 Antigravity 清单、图标、schema 校验与六处版本同步"`

红转绿记录：

---

### 任务 2：Antigravity Hooks 协议适配与插件根 `hooks.json`

**交付与验证**：在插件根提供 Antigravity 原生 `hooks.json`（`SessionStart`），扩展 `guardrail/session-context.mjs` 与 `guardrail/check-spec-drift.mjs` 支持 `--host antigravity` 退出码 `0` + JSON stdout 契约，在 `check-plugin.mjs` 中无条件校验根级 `hooks.json` 结构，并将 `hooks.json` 纳入 `package.json` 分发白名单。覆盖 spec Requirement「插件级与工作区级 Antigravity Hooks 协议适配」的 2 个 Scenario。

**文件**：

- 创建：`hooks.json`（插件根）
- 修改：`package.json`（`"files"` 补入 `hooks.json`）
- 修改：`guardrail/session-context.mjs`（支持 `--host antigravity`：`conversationId`/`workspacePaths[0]`、注入输出 `{"injectSteps":[{"ephemeralMessage":"..."}]}`、跳过输出 `{}` 且退出码 `0`）
- 修改：`guardrail/check-spec-drift.mjs`（支持 `--hook --host antigravity`：`toolCall.name`/`toolCall.args`/`workspacePaths[0]`、拦截输出 `{"decision":"deny","reason":"..."}` 且退出码 `0`、放行/只读/冲突期只读输出 `{"decision":"allow"}` 且退出码 `0`）
- 修改：`scripts/check-plugin.mjs`（新增 `assertAntigravityHooksManifest()` 校验根级 `hooks.json` 结构）
- 创建：`scripts/tests/agy-hook-protocol.test.mjs`
- 测试：`scripts/tests/agy-hook-protocol.test.mjs`、`scripts/tests/hook-protocol.test.mjs`、`scripts/tests/distribution.test.mjs`、`scripts/tests/validate-keywords.test.mjs`、`scripts/tests/release-hooks.test.mjs`

**接口**：

- 消费：T01 的 `.antigravity-plugin/plugin.json`、`scripts/check-plugin.mjs`
- 产出：
  - `hooks.json`（`spec-dev-session.SessionStart` 扁平 handler 数组指向 `node ./guardrail/session-context.mjs --host antigravity`）
  - CLI：`node guardrail/session-context.mjs --host antigravity [--explain]`（stdin `{conversationId?, workspacePaths?, cwd?}` → exit `0`, stdout `{"injectSteps":[{"ephemeralMessage":string}]}` | `{}`）
  - CLI：`node guardrail/check-spec-drift.mjs --hook --host antigravity`（stdin `{toolCall:{name,args}, workspacePaths?, cwd?}` → exit `0`, stdout `{"decision":"allow"}` | `{"decision":"deny","reason":string}`）

- [ ] **步骤 1：写失败测试**

  1. 新建 `scripts/tests/agy-hook-protocol.test.mjs`：
     - `Scenario: session-context 的 Antigravity 注入、静默跳过与同会话去重`：在进程 cwd 位于仓库外时，传入 `{ conversationId: "conv-1", workspacePaths: [repo] }` 调用插件根 `hooks.json` 中的命令，断言首次退出码 `0` 且 `JSON.parse(stdout).injectSteps[0].ephemeralMessage` 含 `1 spec(s): 1 active`；60 秒内同 `conversationId` 第二次调用退出码 `0` 且 stdout 为 `{}`；`--explain` 仍返回诊断文本且只读不写盘；非 Git 目录与无 tracked spec 仓库均退出码 `0` 且 stdout 为 `{}`；`0 active` 仓库同样按 ADR-0013 冻结口径输出。
     - `Scenario: check-spec-drift 的 Antigravity 编辑拦截与只读/冲突放行`：对 `active` spec（`covers: [src/**]`）分别传入：
       - `write_to_file` / `replace_file_content` / `multi_replace_file_content` / `edit_file` / `write_file` 命中 `TargetFile: "src/app.mjs"`（spec 未改）→ 退出码 `0`、`decision === "deny"`、`reason` 含 `src/app.mjs` 与 spec 路径且不含 ANSI 转义码；
       - 工作区同步修改 spec 后同一写调用 → 退出码 `0`、`decision === "allow"`；
       - 仓库外 `TargetFile` → 退出码 `0`、`decision === "allow"`；
       - 只读工具 `view_file` / `grep_search` / `run_command`（正常态与 Git 合并冲突未合并索引态）→ 退出码 `0`、`decision === "allow"`；
       - 合并冲突态下的写工具命中覆盖路径 → 退出码 `0`、`decision === "deny"`（含 `unmerged index entry`）。
     - 校验 `check-plugin.mjs --root <tmp>` 在根级 `hooks.json` 缺失或 `SessionStart` 为嵌套组而非扁平 handler 数组时退出码 `1`。
  2. 更新 `scripts/tests/distribution.test.mjs`、`validate-keywords.test.mjs`、`release-hooks.test.mjs`：断言 `hooks.json` 进入 `npm pack`/`portable`/`git`/`dist`，且 `check-plugin --root` 临时夹具包含合法 `hooks.json`。

- [ ] **步骤 2：确认有效红**

  运行：`node --test scripts/tests/agy-hook-protocol.test.mjs scripts/tests/distribution.test.mjs`
  预期：`hooks.json` 不存在、`session-context.mjs` 与 `check-spec-drift.mjs` 未实现 `--host antigravity` 协议，全部目标断言失败。

- [ ] **步骤 3：最小实现**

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
  - 更新 `package.json` `"files"` 加入 `"hooks.json"`。
  - 更新 `guardrail/session-context.mjs`：解析 `--host <val>`（校验无值报错或默认 `"default"`），`IS_AGY = host === "antigravity"`；从 `event.cwd` / `event.workspacePaths?.[0]` 取 `startCwd`，从 `event.session_id` / `event.conversationId` 取去重 ID；`IS_AGY` 下 `skip` 输出 `{}`（exit `0`），`inject` 输出 `{"injectSteps":[{"ephemeralMessage": context}]}`（exit `0`）。
  - 更新 `guardrail/check-spec-drift.mjs`：解析 `--host <val>`（`IS_AGY = host === "antigravity"`，仅 `--hook` 支持）；在 `extractHookPayload` 中按 `IS_AGY` 提取 `workspacePaths?.[0]` 与写工具白名单 `write_to_file|replace_file_content|multi_replace_file_content|edit_file|write_file` 的 `TargetFile`/`file_path`/`filePath`/`path`/`target_file`；只读或仓库外短路输出 `{"decision":"allow"}` 并 exit `0`；违例或 `GuardFailure` 在 `IS_AGY` 下输出 `{"decision":"deny","reason": stripAnsi(...)}` 并 exit `0`；内部非预期异常输出告警到 stderr 并 stdout `{"decision":"allow"}` exit `0`。
  - 更新 `scripts/check-plugin.mjs`：新增 `assertAntigravityHooksManifest()` 校验根级 `hooks.json` 为对象、存在命名组且其 `SessionStart` 为非空扁平 command handler 数组（每个元素含字符串 `command`，非嵌套 `hooks` 组）。

- [ ] **步骤 4：确认绿并跑快检**

  运行：`node --test scripts/tests/agy-hook-protocol.test.mjs scripts/tests/hook-protocol.test.mjs scripts/tests/drift-guard.test.mjs scripts/tests/session-explain.test.mjs scripts/tests/distribution.test.mjs scripts/tests/validate-keywords.test.mjs scripts/tests/release-hooks.test.mjs && node scripts/check-plugin.mjs`
  预期：全部通过。

- [ ] **步骤 5：提交**

  `git commit -m "feat(guardrail): 适配 Antigravity hooks JSON 协议并新增插件根 hooks.json"`

红转绿记录：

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

- 消费：T02 的 `session-context.mjs --host antigravity`、`check-spec-drift.mjs --hook --host antigravity`、根级 `hooks.json`
- 产出：
  - `guardrail/templates/antigravity-hooks.json`（`spec-dev-guard` 命名组：跨平台相对命令 `node ./scripts/spec-dev/{check-spec-drift,session-context}.mjs ... --host antigravity`）
  - `doctor.mjs --json` 报告扩展：`report.platform.antigravity`（boolean）、`report.hooks.agyDeclarative`（`"ok" | "declared-empty" | "missing"`）

- [ ] **步骤 1：写失败测试**

  1. `scripts/tests/agy-hook-protocol.test.mjs`：
     - `Scenario: 重装 .agents/hooks.json 幂等且保留用户自定义 hook 组`：目标仓库预置 `.agents/hooks.json` 含用户自定义组 `my-lint`（以及一次测试用户把 `spec-dev-guard.enabled` 设为 `false`），连续运行两次 `guardrail/install.mjs --repo <dir> --no-git-hook --no-ci`，断言：
       - `.agents/hooks.json` 含 `spec-dev-guard`（带 `PreToolUse` + `SessionStart`，命令不含 `$(` 子替换）与完整的 `my-lint`；
       - 两次运行内容逐字节一致；
       - 实跑 `.agents/hooks.json` 中安装的 `PreToolUse` 与 `SessionStart` 命令，对未同步写操作返回 `decision: "deny"`（exit `0`），对 `SessionStart` 返回 `injectSteps`（exit `0`）；
       - 删除 `scripts/spec-dev/check-spec-drift.mjs` 后 `session-context.mjs --explain` 能检出 `.agents/hooks.json` 引用缺失脚本的健康告警。
  2. `scripts/tests/doctor.test.mjs`：
     - `Scenario: doctor 报告 Antigravity 平台、hooks 声明与副本`：在真实仓库断言 `typeof r.platform.antigravity === "boolean"` 且 `r.hooks.agyDeclarative === "ok"`；在隔离插件根夹具中测试缺根级 `hooks.json` 时 `r.hooks.agyDeclarative === "missing"` 且退出码 `1`，补齐合法 `hooks.json` 后为 `"ok"`；在 `DOCTOR_HOME` 下预置 `~/.gemini/config/skills/anysearch` 与 `~/.gemini/antigravity-cli/skills/anysearch-copy`，断言均被 `r.anysearch.duplicates` 检出。

- [ ] **步骤 2：确认有效红**

  运行：`node --test scripts/tests/agy-hook-protocol.test.mjs scripts/tests/doctor.test.mjs`
  预期：`.agents/hooks.json` 未生成、`report.hooks.agyDeclarative` 为 `undefined`、`~/.gemini/` 副本未检出。

- [ ] **步骤 3：最小实现**

  - 创建 `guardrail/templates/antigravity-hooks.json`（命名组 `spec-dev-guard`，`PreToolUse` matcher 为 `write_to_file|replace_file_content|multi_replace_file_content|edit_file|write_file`，命令为 `node ./scripts/spec-dev/check-spec-drift.mjs --hook --host antigravity`；`SessionStart` 扁平数组命令为 `node ./scripts/spec-dev/session-context.mjs --host antigravity`）。
  - 在 `guardrail/install.mjs` 新增 `mergeAntigravityHooks(file, tplGroups)`：读取既有 JSON（容错空文件），保留所有其他命名组，仅更新模板声明的 `spec-dev-guard`（若既有 `cur[groupName]?.enabled === false` 则保留用户关闭开关），写入 `.agents/hooks.json` 并输出安装摘要。
  - 在 `guardrail/session-context.mjs` 将 `.agents/hooks.json` 加入 `referencesGuard` 列表。
  - 更新 `scripts/doctor.mjs`：`report.platform.antigravity = existsSync(path.join(HOME, ".gemini/antigravity-cli")) || existsSync(path.join(HOME, ".gemini/config/plugins"))`；新增 `inspectAgyHooksManifest("hooks.json")` 写入 `report.hooks.agyDeclarative`（非 `"ok"` 置 `needsFix = true`，更新 `hooks.hint` 提及 Antigravity）；`duplicates` 扫描列表增补 `.gemini/config/skills`、`.gemini/antigravity-cli/skills`、`.gemini/skills`。同步更新 `commands/doctor.md`。

- [ ] **步骤 4：确认绿并跑快检**

  运行：`node --test scripts/tests/agy-hook-protocol.test.mjs scripts/tests/guard-install.test.mjs scripts/tests/doctor.test.mjs scripts/tests/session-explain.test.mjs scripts/tests/plugin-root.test.mjs && node scripts/check-plugin.mjs`
  预期：全部通过。

- [ ] **步骤 5：提交**

  `git commit -m "feat(guardrail): 守卫安装器支持 .agents/hooks.json 并扩展 doctor Antigravity 诊断"`

红转绿记录：

---

### 任务 4：`--agy-validate` 校验器与 6 组合多 OS 跨版本 CI 矩阵

**交付与验证**：新增 `scripts/lib/agy-plugin-check.mjs` 封装官方 `agy plugin validate --json` 解析与多工具仓库警告过滤；`scripts/check-plugin.mjs` 接入 `--agy-validate`（校验 `portable` 与 `git` 双包、缺 `agy` 软跳过、拒绝与非默认 `--root` 混用）；`scripts/release.mjs` 发版预检传入 `--codex-validate --agy-validate`；`.github/workflows/test.yml` 与 `.github/workflows/distribution.yml` 接入 6 组合跨 OS × 跨版本矩阵（`ubuntu-22.04`、`ubuntu-24.04`、`macos-15`、`macos-26`、`windows-2022`、`windows-2025`）并保持 `distribute` 单次发布。覆盖 spec Requirement「`check-plugin.mjs --agy-validate` 诊断支持」与 Requirement「跨操作系统与跨版本 CI 矩阵」。

**文件**：

- 创建：`scripts/lib/agy-plugin-check.mjs`
- 创建：`scripts/tests/agy-plugin-check.test.mjs`
- 修改：`scripts/check-plugin.mjs`（支持 `--agy-validate`）
- 修改：`scripts/release.mjs`（发版预检传 `["--codex-validate", "--agy-validate"]`）
- 修改：`.github/workflows/test.yml`（6 组 OS × OS 版本矩阵 + 安装 `agy` + `--agy-validate` + Linux/macOS 全量 `npm test` / Windows 原生跨平台测试集）
- 修改：`.github/workflows/distribution.yml`（前置 6 组 OS × OS 版本 `validate-matrix` job 安装 `agy` 并校验，`distribute` 设 `needs: [validate-matrix]` 在 `ubuntu-24.04` 跑 `--codex-validate` 与单次发布）
- 测试：`scripts/tests/agy-plugin-check.test.mjs`、`scripts/tests/distribution.test.mjs`、`scripts/tests/release-hooks.test.mjs`、`scripts/tests/release-publish.test.mjs`

**接口**：

- 消费：T01 与 T02 产出的 `.antigravity-plugin/plugin.json`、`assets/logo.svg`、根级 `hooks.json`、`scripts/check-plugin.mjs`
- 产出：
  - `scripts/lib/agy-plugin-check.mjs`：`assertAgyValidationReport(report, { expectedSkills, expectedHooks, format }) -> { skills, hooks, ignoredWarnings }`、`runAgyValidate(targetDir, { timeoutMs }) -> object`
  - CLI：`node scripts/check-plugin.mjs --agy-validate`

- [ ] **步骤 1：写失败测试**

  1. 新建 `scripts/tests/agy-plugin-check.test.mjs`：
     - 单元测试 `assertAgyValidationReport`：
       - 允许 `portable` 下的 `commands`、`hooks/hooks.json`、`plugin.json`（当 `manifest === ".antigravity-plugin/plugin.json"`）及 `AGENTS.md` 多工具警告并返回计数；
       - 任何 `severity === "error"`、未在白名单的 `warning`（如 `hooks.json` 或 `.antigravity-plugin/plugin.json` 警告）、`no logo` note、错误 `manifest`（非 `.antigravity-plugin/plugin.json`）、或 `skills !== 13` / `hooks < 1` 均抛错拒绝。
     - `Scenario: --agy-validate 识别真实错误、过滤他端预期警告并在缺 CLI 时软跳过`：
       - 以 `PATH` 仅指向含 `node` 不含 `agy` 的隔离目录运行 `check-plugin.mjs --agy-validate`，断言退出码 `0` 且 stderr 含软跳过提示；
       - 验证 `check-plugin.mjs --root <tmp> --agy-validate` 返回退出码 `2`；
       - 若本机存在 `agy`，真实运行 `node scripts/check-plugin.mjs --agy-validate` 并断言退出码 `0` 与通过摘要输出。
  2. `scripts/tests/distribution.test.mjs`：
     - `Scenario: 发布流水线矩阵前置与单次发布解耦`：断言 `.github/workflows/test.yml` 与 `.github/workflows/distribution.yml` 均包含 `ubuntu-22.04`、`ubuntu-24.04`、`macos-15`、`macos-26`、`windows-2022`、`windows-2025` 六个 Runner、均包含 `antigravity.google/cli/install.sh` 与 `antigravity.google/cli/install.ps1`、均运行 `check-plugin.mjs --agy-validate`；断言 `distribution.yml` 的 `distribute` job 声明 `needs: validate-matrix`（或 `[validate-matrix]`）且不挂 matrix，保留既有的 `Set package directory` / `Publish filtered Git branch` / `Publish GitHub Release` 结构。
  3. `scripts/tests/release-hooks.test.mjs`：
     - 更新 `explicit release` 断言预期 `check-plugin` 参数为 `['--codex-validate', '--agy-validate']`，同步调整 stub 脚本触发失败条件。

- [ ] **步骤 2：确认有效红**

  运行：`node --test scripts/tests/agy-plugin-check.test.mjs scripts/tests/distribution.test.mjs scripts/tests/release-hooks.test.mjs`
  预期：`agy-plugin-check.mjs` 不存在、`--agy-validate` 未知选项、`test.yml`/`distribution.yml` 缺矩阵与 `agy` 安装、`release.mjs` 未传 `--agy-validate`。

- [ ] **步骤 3：最小实现**

  - 创建 `scripts/lib/agy-plugin-check.mjs`，实现 `assertAgyValidationReport` 与 `runAgyValidate`（剥离 `GIT_*` 环境变量，正确处理 `ENOENT` 与 `ETIMEDOUT`）。
  - 在 `scripts/check-plugin.mjs` 新增 `--agy-validate` 选项（支持与 `--codex-validate` 同时传入；拒绝与非默认 `--root` 混用并退出码 `2`），实现 `runOfficialAgyValidateCheck()`：在临时目录构建 `portable` 与 `git` 两个分发包，逐个执行 `runAgyValidate` + `assertAgyValidationReport`，`finally` 清理临时目录；`ENOENT` 且 `path === "agy"` 时告警软跳过。
  - 更新 `scripts/release.mjs`：发版校验传入 `["--codex-validate", "--agy-validate"]`。
  - 更新 `.github/workflows/test.yml`：
    - `matrix.os: [ubuntu-22.04, ubuntu-24.04, macos-15, macos-26, windows-2022, windows-2025]`（`fail-fast: false`）；
    - 按 `runner.os` 分支安装 `agy`（Unix：`curl -fsSL https://antigravity.google/cli/install.sh | bash` + `$HOME/.local/bin >> $GITHUB_PATH`；Windows PowerShell：`irm https://antigravity.google/cli/install.ps1 | iex` + `$env:USERPROFILE\.local\bin >> $env:GITHUB_PATH`）；
    - 全矩阵运行 `agy --version`、`node scripts/check-plugin.mjs --agy-validate`、`node scripts/validate-skills.mjs --size-only`、`node scripts/check-openai-sync.mjs`；
    - Linux/macOS 运行 `npm test`；Windows 运行原生跨平台单测集（`agy-hook-protocol`、`agy-plugin-check`、`manifests`、`validate-keywords`、`validate-skills`、`codex-hook-check`、`host-compat`、`search-clause`、`workflow-simplify`、`workflow-consistency`、`ui-prototype-fidelity`、`acceptance-env`、`status-entry`、`status-parse`、`status-plan`、`numbering-docs`、`policy-documents`）。
  - 更新 `.github/workflows/distribution.yml`：
    - 在 `distribute` 之前新增 `validate-matrix` job（同样的 6 组 OS × OS 版本矩阵，验证 `RELEASE_TAG` 与 `package.json` 版本一致、安装 `agy`、运行 `node scripts/check-plugin.mjs --agy-validate`、跑 `agy-hook-protocol.test.mjs` / `agy-plugin-check.test.mjs` / `manifests.test.mjs`）；
    - 保留 `distribute` job（`runs-on: ubuntu-24.04`，`needs: [validate-matrix]`，保留 `Set package directory`、`--codex-validate`、`Publish filtered Git branch`、`Publish GitHub Release` 原结构与测试契约）。

- [ ] **步骤 4：确认绿并跑快检**

  运行：`node --test scripts/tests/agy-plugin-check.test.mjs scripts/tests/distribution.test.mjs scripts/tests/release-hooks.test.mjs scripts/tests/release-publish.test.mjs && node scripts/check-plugin.mjs --agy-validate`
  预期：全部通过，本机 `agy 1.5.29` 对 `portable` 与 `git` 两个分发包均实测通过（13 skills、1 hook 组、0 logo note、0 非预期 warning）。

- [ ] **步骤 5：提交**

  `git commit -m "feat(ci): 新增 --agy-validate 校验器与多系统跨版本 CI 矩阵"`

红转绿记录：

---

### 任务 5：多宿主与用户文档全量同步

**交付与验证**：将 Antigravity（`agy`）同步登记到宿主映射表、插件根解析、守卫文档与模板、双语 README（平台支持表、安装命令、目录结构）及 `AGENTS.md`（六处版本号与静态校验说明）。覆盖 spec Requirement「文档同步」。

**文件**：

- 修改：`skills/requirement-analysis/references/host-compat.md`（各宿主工具表增加 Antigravity 列/说明：`ask_question`、`invoke_subagent`、`write_to_file`/`replace_file_content`、`.agents/hooks.json`、`~/.gemini/config/plugins/`）
- 修改：`skills/requirement-analysis/references/plugin-root.md`（第 3 步已安装插件目录补入 Antigravity `~/.gemini/config/plugins/<plugin>/`）
- 修改：`guardrail/README.md`、`guardrail/README.zh-CN.md`（防线分层表与说明补入 Antigravity `.agents/hooks.json` 的 `PreToolUse` / `SessionStart`）
- 修改：`guardrail/templates/AGENTS.md.snippet`、`guardrail/templates/CLAUDE.md.snippet`（守卫覆盖宿主说明补入 Antigravity `.agents/hooks.json`）
- 修改：`README.md`、`README.zh-CN.md`（安装方式补 `agy plugin install`、平台支持表补 Antigravity 行、目录结构补 `.antigravity-plugin/`、`hooks.json`、`assets/logo.svg`、校验脚本说明同步）
- 修改：`AGENTS.md`（五处版本号 → 六处版本号，补充 `--agy-validate` 说明）
- 测试：`scripts/tests/plugin-root.test.mjs`、`scripts/tests/host-compat.test.mjs`

**接口**：

- 消费：T03 与 T04 落地的 Antigravity 清单、hooks、安装器、诊断与校验器
- 产出：全仓一致的 Antigravity 多宿主文档与回归断言

- [ ] **步骤 1：写失败测试**

  - 在 `scripts/tests/host-compat.test.mjs` 新增测试：
    - 断言 `skills/requirement-analysis/references/host-compat.md`、`skills/requirement-analysis/references/plugin-root.md`、`README.md`、`README.zh-CN.md`、`guardrail/README.md`、`guardrail/README.zh-CN.md`、`AGENTS.md` 均包含 `Antigravity` / `agy`（及 `.antigravity-plugin`、`~/.gemini/config/plugins`、`.agents/hooks.json`）；
    - 断言除 `host-compat.md` 外，全部非 vendored `skills/**` 不泄漏 Antigravity 专有工具名（`invoke_subagent|define_subagent|replace_file_content|multi_replace_file_content|write_to_file`）。

- [ ] **步骤 2：确认有效红**

  运行：`node --test scripts/tests/host-compat.test.mjs`
  预期：文档中尚无 Antigravity 条目导致断言失败。

- [ ] **步骤 3：最小实现**

  - 按文件清单同步更新上述 9 份文档，保持 `README.md` 与 `README.zh-CN.md` 结构及运行时依赖表行数完全对称、保留 `plugin-root.test.mjs` 与 `status-entry.test.mjs` 依赖的全部既有短语与结构。
  - 注意：`host-compat.md` 中写入 Antigravity 专有工具名，其余 skill 文档不写任何 Antigravity 专有工具名；不写裸路径脚本命令以免触犯 `plugin-root.test.mjs`。

- [ ] **步骤 4：确认绿并跑快检**

  运行：`node --test scripts/tests/host-compat.test.mjs scripts/tests/plugin-root.test.mjs scripts/tests/status-entry.test.mjs && node scripts/check-plugin.mjs --agy-validate && node scripts/validate-skills.mjs --size-only && node scripts/check-openai-sync.mjs`
  预期：全部通过。

- [ ] **步骤 5：提交**

  `git commit -m "docs(antigravity): 同步 Antigravity 宿主映射、安装文档与双语 README"`

红转绿记录：

---

## 执行记录
