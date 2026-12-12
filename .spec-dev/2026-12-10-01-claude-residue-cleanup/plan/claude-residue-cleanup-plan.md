# Claude 历史异化与跨宿主残留全量清理 实施计划（修订版）

> **执行方式**：用 executing-plans skill 逐任务执行；没有该 skill 的环境从任务 1 起按序执行。进度只看本文件的复选框，完成一步勾一步。
>
> **偏差处理**：小偏差（路径笔误、意图明确的遗漏）就地修正并记入执行记录；接口、数据结构等契约级偏差停下问计划作者，不猜着改。
>
> **计划格式**：9.3

**目标**：一次性彻底清除仓库从早期 Claude Code 单宿主时代、中期官僚化膨胀期到 `v9.1` 模型隔离补丁遗留的全部缺陷、双标机制、跨宿主泄漏、守卫漏洞、幽灵黑话、空转测试及本地 `sdlc` 废弃分支与未入库临时原件。

**Spec**：无（由用户逐项裁决的审计清单与审查结论直接驱动；下方「已裁决取舍」「获批更新的既有测试断言」及「验收标准」承担 Requirement 与 Scenario 角色）

**已裁决取舍**：

- **D1（全面删除不合入）**：彻底删除 `guardrail/model-context.mjs`、`guardrail/model-policy.md`、`skills/requirement-analysis/references/model-collaboration.md`、`scripts/tests/model-collaboration.test.mjs` 及全部关联 hooks、安装拷贝、CI 测试条目、4 条 `model-*` 评测用例与文档引用；**不将 `model-collaboration.md` 的任何文本合入主流程 skill**；守卫安装器重装时先对既有 `cur.hooks` 做独立 pre-pass，自动摘除旧版留下的 `model-context.mjs` hook 与脚本副本。
- **D2（按 ADR-0013 统一一页 spec 口径）**：无 frontmatter 的一页 spec 交付后即冻结为历史记录，改代码无需回改同步；仅显式带 frontmatter 且 `status: active` 的 spec 才要求同提交同步并受漂移守卫保护。统一 `guardrail/session-context.mjs`、`guardrail/templates/{AGENTS,CLAUDE}.md.snippet`、`skills/quick-fix/references/spec-discovery.md`、`AGENTS.md` 与双语 `README`。
- **D3（清理空转测试并接入真实校验）**：删除 100% 空转自测静态夹具的 `skill-streamlining-T12.test.mjs` 与 `fixtures/skill-instruction-streamlining-cases.json`；移除 `workflow-slimming-T01.test.mjs` 中已废除的 `progress.yaml` 断言与 `.gitignore` 的 `**/.think_state.json`；修复并导出 `scripts/validate-output.mjs`，在 `scripts/check-plugin.mjs` 中无条件校验根级 `plugin.json`；`package.json` 分发白名单剔除 `scripts/tests/`。
- **审查裁决 1（保留坏 Git blob 既有契约）**：保留 `scripts/tests/drift-guard.test.mjs:106` 既有契约（历史遍历 `history()` 失败仍 fail-closed，底层单 Git blob 损坏仍告警放行），仅通过 `guardrail/lib/git-view.mjs` 过滤非 `100644/100755`（跳过软链 `120000` 与目录/gitlink `160000`）并处理 worktree `ENOTDIR` 修复 P0-3。
- **审查裁决 2 / P3-4（完全不要本地 `sdlc` 与临时原件，合回 `main` 后直接删除，不做备份）**：在任务 1～8 代码与文档提交合并回主工作区 `main` 后，直接在主工作区执行不可逆清理：删除本地 `sdlc`（含其上的 `sdlc-playbook-absorption` 规划、对比报告与 `evals-harness` 提交链）与 `simplify-workflow` 分支、本地 tag `v0.0.1`、隐藏引用 `refs/spec-dev/archive/*`、主工作区 `.spec-dev/` 下 8 个空特性目录与全部未入库（被 `.gitignore` 遮蔽的 385 个非 `.DS_Store` 文件 + `.DS_Store`）临时产物及 `.worktrees/status-overview-qa`，**严禁影响任何 `git ls-files` 已跟踪文件**。

**获批更新的既有测试断言（按 `AGENTS.md` 显式登记）**：

1. `scripts/tests/codex-hook-check.test.mjs:6,17`：随 D1 移除模型 hooks，`expectedEvents` 从 4 项改为 `['sessionStart']`（数量 `4` → `1`）。
2. `scripts/tests/hook-protocol.test.mjs:53-62,134`：随 D1 移除 `UserPromptSubmit`/`SubagentStart`、`SPEC_DEV_COLLABORATION_STATE_DIR` 与 `/collaboration: enabled/`；随 T02 旧裸路径命令升级为仓库根路径，第 134 行断言更新为升级后的 `Stop` 命令（`commands.length === 2` 与自定义 hook 保留不变）。
3. `scripts/tests/distribution.test.mjs:27,92-99`：随 D1 移除 `guardrail/model-context.mjs` 与 `model-collaboration.md` 的存在性断言及第 92–99 行 `spawnSync` 调用。
4. `scripts/tests/guard-install.test.mjs`：随 D1 移除已退役的 `model-context.mjs` / `model-collaboration.md` 安装产物断言。
5. `scripts/tests/session-explain.test.mjs:101-116`（`S9.3`）：随 T03 令 `--explain` 只读不写盘且状态迁入 `<uid>` `0700` 目录，改用正常注入模式 + `SPEC_DEV_SESSION_STATE_DIR` 验证同源 60s 去重与 `--explain` 只读回放。
6. `scripts/tests/update-vendored.test.mjs:26`：随 P1-3 移除 `WebSearch/WebFetch`，降级断言更新为宿主中性搜索表述。
7. `scripts/tests/workflow-slimming-T01.test.mjs:16`：随 D3 将已废除的 `plan/progress.yaml` 跟踪断言更新为现行单文件计划 `plan/x-plan.md`。

**验收标准**：

1. **D1 模型隔离清零**：仓库、CI 工作流与分发包中不再存在 `model-context.mjs`、`model-policy.md`、`model-collaboration.md`、`model-collaboration.test.mjs`、4 条 `model-*` eval 及 `SPEC_DEV_COLLABORATION*` / `SPEC_DEV_MODEL_ALIASES`；双端插件 hooks 仅保留 `SessionStart: session-context.mjs`；重跑 `guardrail/install.mjs` 自动移除目标仓库全部事件下的 `model-context.mjs` hook 与副本且保留用户自定义 hook。
2. **守卫不误拦只读且无静默失守**：`check-spec-drift.mjs --hook` 对带非空只读 `tool_name` 的调用放行（退出码 0），对无 `tool_name`（向后兼容）、写工具（`Edit|Write|MultiEdit|NotebookEdit`）及含 `*** Begin Patch` 的补丁调用仍拦截（退出码 2）；CRLF 换行的 `active` spec 正常拦截；`commit`/`index`/`worktree` 视图遇到软链、目录、gitlink 或 `ENOTDIR` 时跳过非普通文件且不放行其他 `active` spec（同时保持 `drift-guard.test.mjs:106` 坏 blob 告警契约不变）；子目录启动会话仍能定位仓库根脚本并按 `event.cwd`（含 `realpathSync` 规范化）解析路径。
3. **`/tmp` 安全隔离与 `session-context` 准确注入**：`validate-skills.mjs`（仅校验叶目录 `venvDir`）与 `session-context.mjs`（先 `lstatSync` 再按需 `0700` 创建，带 `session-` 前缀防 `.`/`..` 穿越，POSIX 属主/权限检查按非 `win32` 门控）均有单元测试覆盖；`--explain` 只读不写盘；同 `source` 60 秒内双注册去重、跨 `source`（`compact`/`clear`/`resume`）立即重注；`0 active` 仓库注入文案、守卫 snippet、`spec-discovery.md`、`AGENTS.md`、双语 `README` 口径与 `ADR-0013` 一致。
4. **宿主中性化与文档一致性**：`requirement-analysis/SKILL.md:7` 修复 `/m>` 笔误；`commands/status.md` 无 `rtk proxy`；除 `host-compat.md` 外无 `run_in_background`、`CODEX_CI`、`WebSearch`、`WebFetch` 等宿主专有名称；`${CLAUDE_SKILL_DIR}` 说明保留 `未替换时` / `没有替换时` 并警示勿作空环境变量求值；12 个非 vendored skill 文首均带逐字一致的 `> **宿主适配**：...` 行；9 个应带搜索条款的非 vendored skill 逐字一致；`frame-template.html` 横幅无宿主硬编码；双端 `plugin.json`（含 `interface.longDescription`）覆盖全部 13 个 skill；全部 `trigger-evals.json` 的 `description_under_test` 与 `SKILL.md` 逐字同步并由 `check-openai-sync.mjs` 无条件校验。
5. **提示词、脚本与 `evals` 无幽灵黑话**：`exploring` 旧调回表、`requirement-analysis` 第 1 步零设计空间直转 `quick-fix` 出口、`acceptance-qa` 旧 `D/A/X` 代号与 `detect-env.mjs` 旧 MCP 注释及 4 条安装/建目录建议的“经用户同意后”前提、各 `evals.json` 中的 `M01`/`A04`/`认知性升级`/`seam`（含 12 个 `tdd-seam-*` ID）/`出口 1`/`每票`/`一票`/`拆票`/`写者门` 全部清理（保留 `ddd-lifecycle` 英文正规术语 `test seams` 与 `performance.md` 测量路径 A/B）；`doctor`、`migrate`、`install`、`check-plugin`、`release` 边界缺陷全部修复并可隔离单测。
6. **校验脚本与分发包干净**：`skill-streamlining-T12.test.mjs` 及其静态夹具已删除；`validate-output.mjs` 导出校验函数，正确处理 `integer`、运行期值类型子约束、`Object.hasOwn` 与键序无关的 `const`/`enum`，并由 `check-plugin.mjs` 无条件校验根级 `plugin.json`；`npm pack` 与 `build-distribution.mjs` 产物不含 `scripts/tests/`。
7. **本仓状态归零与本地 `sdlc` / 临时原件净空**：4 个 `status-*.test.mjs` 均在 `realpathSync(os.tmpdir())` 隔离运行、支持任意 `cwd` 且不触碰 `.worktrees/`；`2026-09-03-01-skill-ecosystem-absorption.md` 表头、第 29 行范围列与第 125 行胶囊一致收口为 `done`；合回主工作区 `main` 后，主工作区 8 个空目录、全部未入库临时原件、`.worktrees/status-overview-qa`、本地 `sdlc`/`simplify-workflow` 分支、`v0.0.1` tag、`refs/spec-dev/archive/*` 全部清零，主工作区 `node scripts/status.mjs` 退出码为 `0` 且无 `missing` 诊断。

**非目标与全局约束**：

- **Worktree 启动前置**：本计划文件当前为未跟踪文件；开工建 worktree 前须先在 `main` 提交本计划文件（`docs(plan): 新增 Claude 历史残留清理实施计划`），再由 `using-git-worktrees` 创建隔离 worktree，防止主工作区未跟踪文件阻塞最终合并。
- **Pre-commit 钩子纪律**：本仓库 `.githooks/pre-commit` 已全局启用；T01、T04、T05 修改非 vendored `SKILL.md` 正文且未改 `description` 时，提交命令必须带 `SKIP_OPENAI_SYNC_CHECK=1`（T04 修改 `skills/anysearch/SKILL.md` 时须先通过 `update-vendored-skill.mjs --normalize` 生成并与 `skills/anysearch/agents/openai.yaml` 一并暂存）。
- 不手改 `skills/anysearch/` 除 `update-vendored-skill.mjs --normalize` 生成的 `SKILL.md` frontmatter 与手工维护的 `agents/openai.yaml` 以外的上游文件；不动 `skills/visual-preview/scripts/vendor/`；不手改五处版本号与 `CHANGELOG.md` 历史记录；不发版、不打新 tag、不推送远端。

**架构与关键取舍**：

- 任务 1～8 为可提交的代码、提示词、模板、测试与 roadmap 收口（可在隔离 worktree 内完整跑通）；P3-4 本地未入库原件与未合并分支/tag 清理固定在代码合回主工作区 `main` 后对主工作区直接执行，避免 linked worktree 错位。
- `check-openai-sync.mjs`、`doctor.mjs`、`check-plugin.mjs`、`validate-skills.mjs`、`validate-output.mjs` 通过主模块入口守卫导出核心函数（或支持 `--root`），确保所有异常分支均可在临时夹具中取得真实有效红，无需污染真实仓库。

**界面定稿**：无

**测试命令**：

- 单个测试：`node --test scripts/tests/<名称>.test.mjs`
- 快检：`node scripts/check-plugin.mjs && node scripts/validate-skills.mjs --size-only && node scripts/check-openai-sync.mjs`
- 受影响范围：本计划新增或修改的测试文件，加上 `bash scripts/tests/visual-path.test.sh`
- 全量：`npm test`

**收尾预先决定**：做完再问（P3-4 本地 `sdlc` 分支、`v0.0.1` tag、隐藏归档引用与主工作区未入库原件删除已由用户预先确认“完全不要、直接删”，在合回 `main` 时一并执行）

---

## 全量问题 → 任务映射总表（逐项核对）

| 清单项 | 摘要 | 落入任务 |
|---|---|---|
| **D1 / P0-4** | 删除 `model-context.mjs` / `model-policy.md` / `model-collaboration.md` / 测试 / CI 引用 / 4 条 `model-*` eval 及 hooks，不合入主流程，重装 pre-pass 自动摘除旧副本 | T01 |
| **P0-2** | 修复 Codex `PreToolUse` + `check-spec-drift.mjs` 误拦只读工具调用（保留无 `tool_name` 向后兼容，解耦 `*** Begin Patch` 解析） | T02 |
| **P0-3** | 修复漂移守卫静默失守（CRLF frontmatter、`commit`/`index`/`worktree` 非普通文件与 `ENOTDIR` 跳过、提前解析 `event.cwd` + `realpathSync`、模板与重装升级仓库根路径） | T02 |
| **P0-5** | 修复 `validate-skills.mjs`（叶目录 `lstatSync` + 单测）与 `session-context.mjs`（先 `lstatSync` 后 `0700`、防 `.`/`..`、非 `win32` 门控、`--explain` 只读不写盘、`source` 感知去重、`event.cwd`、复用 `spec-data.mjs`） | T03 |
| **D2 / P1-6** | 按 `ADR-0013` 统一无 frontmatter 一页 spec 与 `active` 守卫 spec 在 `session-context`、守卫 snippet、`spec-discovery.md`、`AGENTS.md`、`README*` 的口径 | T03 |
| **P0-1** | 修复 `skills/requirement-analysis/SKILL.md:7` 行首 `/m>` 语法损坏 | T04 |
| **P1-1** | 删除 `commands/status.md:7` 中作者私有 `rtk proxy` 指令 | T04 |
| **P1-2** | 迁移 `visual-preview/SKILL.md` 的 `Bash`/`run_in_background`/`CODEX_CI` 至 `host-compat.md`，修复 Codex 前台挂死说明，收紧禁词测试 | T04 |
| **P1-3** | 清除 `update-vendored-skill.mjs:34`（重放 `--normalize`）、`anysearch/agents/openai.yaml:3`、`README*`、守卫 snippet 中的 `WebSearch/WebFetch` | T04 |
| **P1-4** | 保留 `未替换时`/`没有替换时` 并补强 `${CLAUDE_SKILL_DIR}` 防空展开说明；`frame-template.html:433` 横幅去宿主硬编码 | T04 |
| **P1-5** | 补齐 4 个 skill 文首统一 `> **宿主适配**` 行，`host-compat.test.mjs` 动态遍历 12 个 skill，`search-clause.test.mjs` 按 3 项豁免集严格校验 9 个 skill | T04 |
| **P2-1** | 清理 `exploring/SKILL.md:66-75` 旧单向调回表与“走对应阶段”措辞 | T05 |
| **P2-2** | `requirement-analysis/SKILL.md`（`:21`、`:40` 与第 1 步 `:53-62`）补齐零设计空间单点明确改动直转 `quick-fix` 出口，同步 `evals.json` | T05 |
| **P2-3** | 清理 `acceptance-qa`（不含 `performance.md` 测量路径）残留 `D/A/X` 代号、`detect-env.mjs:4,167,169,175,179` 旧 MCP 注释与授权前提，写入 `acceptance-env.test.mjs` | T05 |
| **P2-4** | 清理 `evals.json` 中的 `M01`/`A04`/`认知性升级`/`seam`（含重命名 12 个 `tdd-seam-*` ID）/`出口 1`/`每票`/`一票`/`拆票`/`写者门`（保留 `ddd-lifecycle` 英文 `test seams`） | T05 |
| **P1-7** | 修复 `doctor.mjs`（新增 `hooks.codexDeclarative`、修 Grok 文案、扫 `.agents/skills` 与 `.pi/agent/skills`、区分用户与维护者提示）与 `commands/doctor.md` | T06 |
| **P2-5** | 双端 `plugin.json`（含 `interface.longDescription`）补齐 13 个 skill；6 份 `trigger-evals.json` 同步真实 `description_under_test` 并无条件接入 `check-openai-sync.mjs` | T06 |
| **P2-6** | 修复 `migrate-to-spec-dev.mjs`（全链路 `lstatSync` + 二阶段转义重写）、`install.mjs:204`（单行 shebang）、`check-plugin.mjs:15`（忽略 `.worktrees`/`.spec-dev`/`.pi`）、`release.mjs:38,93-102`（`--match` 与先 `reset --soft` 后 `restore` 回滚） | T06 |
| **D3 / P3-3** | 删除 `skill-streamlining-T12` 空转测试与夹具，更新 `workflow-slimming-T01` 与 `.gitignore`，导出并修复 `validate-output.mjs` 无条件接入 `check-plugin.mjs`，分发包剔除 `scripts/tests/` | T07 |
| **P3-1 / P3-2** | 4 个 `status-*.test.mjs` 迁 `realpathSync(os.tmpdir())` + `fileURLToPath`；`2026-09-03-01-skill-ecosystem-absorption.md` 表头、`:29` 与 `:125` 一致收口为 `done` | T08 |
| **P3-4** | 合回主工作区 `main` 后直接清理主工作区 8 个空目录、404 个被忽略临时文件、`.worktrees/status-overview-qa`、`sdlc`/`simplify-workflow` 分支、`v0.0.1` tag 与 `refs/spec-dev/archive/*`，核验主仓 `status.mjs` 退 `0` | 收尾交付 |

---

## 任务导航

| 任务 | 依赖 | 消费接口 | 产出接口 |
|---|---|---|---|
| T01 全面移除按模型隔离 Claude 的协作增强机制 | — | — | 仅含 `SessionStart` / 守卫的双端 hooks、CI 工作流与带 pre-pass 旧副本清理的 `guardrail/install.mjs` |
| T02 修复漂移守卫误拦只读工具与静默失守漏洞 | T01 | `guardrail/install.mjs`、`guardrail/templates/{claude-settings,codex-hooks}.json` | 兼容无 `tool_name`/CRLF/子目录/非普通文件的 `check-spec-drift.mjs` 与旧裸路径升级器 |
| T03 `/tmp` 安全隔离与一页 spec 口径统一 | T01 | `guardrail/install.mjs`、`guardrail/lib/spec-data.mjs` | `<uid>` 安全隔离的 `session-context.mjs` / `validate-skills.mjs` 及统一口径的 snippet、`spec-discovery.md`、`AGENTS.md`、`README*` |
| T04 清除宿主专有名称泄漏与统一文首适配段 | T03 | 更新后的 `README*` 与守卫 snippet | 无 `/m>`、`rtk`、`run_in_background`、`CODEX_CI`、`WebSearch/WebFetch` 泄漏的 `skills/` 与 `commands/` |
| T05 清理提示词与 `evals` 中的幽灵协议和旧黑话 | T04 | 更新后的 `SKILL.md` | 无旧黑话与单向幽灵章节的 `exploring`、`requirement-analysis`、`acceptance-qa` 与 `evals.json` |
| T06 补齐清单同步、诊断与工具脚本边界防护 | T02, T04 | 更新后的 hooks、skills 与 `install.mjs` | 覆盖 13 个 skill 的 `plugin.json`、无条件校验 `trigger-evals` 的 `check-openai-sync.mjs` 及可单测的 `doctor`/`migrate`/`check-plugin`/`release` |
| T07 清理空转测试、修复接入 `validate-output` 并瘦身分发包 | T01, T06 | `scripts/check-plugin.mjs`、`package.json` | 导出校验函数并无条件接入 `check-plugin.mjs` 的 `validate-output.mjs` 与不含 `scripts/tests/` 的分发包 |
| T08 隔离 `status` 测试夹具并收口历史 roadmap | T07 | 全部代码与测试改动 | 基于 `realpathSync(os.tmpdir())` 的 `status-*.test.mjs` 与一致收口为 `done` 的 `2026-09-03-01` roadmap |

---

### 任务 1：全面移除按模型隔离 Claude 的协作增强机制（D1 / P0-4）

**交付与验证**：彻底删除模型隔离脚本、策略文档、规则文件、专属测试、CI 调用及 4 条 `model-*` eval，不合入主流程；插件与守卫模板只保留 `session-context.mjs` 与漂移守卫 hooks；旧仓库重跑 `guardrail/install.mjs` 通过独立 pre-pass 自动摘除全部事件下遗留的 `model-context.mjs` hook 条目与脚本副本（验收标准 1）。

**文件**：

- 删除：`guardrail/model-context.mjs`
- 删除：`guardrail/model-policy.md`
- 删除：`skills/requirement-analysis/references/model-collaboration.md`
- 删除：`scripts/tests/model-collaboration.test.mjs`
- 修改：`.github/workflows/distribution.yml`（第 46 行移除 `scripts/tests/model-collaboration.test.mjs`）
- 修改：`hooks/hooks.json`、`hooks/codex-hooks.json`
- 修改：`guardrail/templates/claude-settings.json`、`guardrail/templates/codex-hooks.json`
- 修改：`guardrail/install.mjs`（注释 `:9-13`、`stale` 列表、`:54-57` 拷贝与日志、`mergeJsonHooks` pre-pass）
- 修改：`skills/clarifying/SKILL.md`（`:28`）、`skills/exploring/SKILL.md`（`:37`）、`skills/quick-fix/SKILL.md`（`:45`）
- 修改：`skills/clarifying/evals/evals.json`（`:94-103` 删 `model-reversible-choice` 与 `model-claude-excluded`，保留 `:104` 起的 `cl-ui-progressive-question`）、`skills/requirement-analysis/evals/evals.json`（`:234-243` 删 `model-goal-necessary-work` 与 `model-analysis-only`）、`skills/quick-fix/evals/evals.json`（`:204-208` 删 `model-action-evidence`）
- 修改：`guardrail/README.md`、`guardrail/README.zh-CN.md`、`README.md`（`:205,239`）、`README.zh-CN.md`（`:205,239`）
- 测试：`scripts/tests/codex-hook-check.test.mjs`、`scripts/tests/hook-protocol.test.mjs`、`scripts/tests/guard-install.test.mjs`、`scripts/tests/distribution.test.mjs`

**接口**：

- 消费：无
- 产出：`hooks/{hooks,codex-hooks}.json`（仅 `SessionStart` 调用 `session-context.mjs`）；`guardrail/install.mjs`（`mergeJsonHooks` 先对 `Object.entries(cur.hooks)` 做独立 pre-pass，自动移除 `model-context.mjs` 条目及因此变空的 group/事件键）

- [x] **步骤 1：写失败测试**

  - 在 `scripts/tests/hook-protocol.test.mjs`：更新第 53–62 行生命周期循环断言（仅保留 `SessionStart` / `session-context.mjs`，移除 `SPEC_DEV_COLLABORATION_STATE_DIR` 与 `/collaboration: enabled/`）；新增 `reinstallation removes legacy model-context hooks and scripts while preserving custom hooks` 用例——预置含 `SessionStart`、`UserPromptSubmit`、`SubagentStart`、`PostModelSwitch` 的 `model-context.mjs` 命令、用户自定义命令及无 `.command` 非命令型 hook，且 `scripts/spec-dev/{model-context.mjs,model-collaboration.md}` 存在，运行 `guardrail/install.mjs` 后断言两份旧文件已删除、所有 `model-context.mjs` hook 及因此变空的 `UserPromptSubmit`/`SubagentStart`/`PostModelSwitch` 键已移除、用户自定义与非命令型 hook 完好保留。
  - 更新 `scripts/tests/codex-hook-check.test.mjs:6,17` 的 `expectedEvents` 为 `['sessionStart']`（数量为 `1`）。
  - 更新 `scripts/tests/distribution.test.mjs`：从第 27 行移除 `guardrail/model-context.mjs` 与 `model-collaboration.md` 并改为断言分发包**不含**这几个已删文件及 `.github/workflows/distribution.yml` 不引用 `model-collaboration.test.mjs`，删除第 92–99 行对 `guardrail/model-context.mjs` 的 `spawnSync` 调用。

- [x] **步骤 2：确认有效红**

  运行：`node --test scripts/tests/hook-protocol.test.mjs scripts/tests/codex-hook-check.test.mjs scripts/tests/distribution.test.mjs`
  预期：因 `model-context.mjs` 仍存在于 hooks、安装器、CI 工作流与分发包中而断言失败。

- [x] **步骤 3：最小实现**

  - 删除 `guardrail/model-context.mjs`、`guardrail/model-policy.md`、`skills/requirement-analysis/references/model-collaboration.md`、`scripts/tests/model-collaboration.test.mjs`；从 `.github/workflows/distribution.yml:46` 移除 `scripts/tests/model-collaboration.test.mjs`。
  - 从 `hooks/hooks.json`、`hooks/codex-hooks.json`、`guardrail/templates/claude-settings.json`、`guardrail/templates/codex-hooks.json` 移除全部 `model-context.mjs` 命令与 `UserPromptSubmit`/`SubagentStart`/`PostModelSwitch` 段，更新 `description`。
  - 在 `guardrail/install.mjs`：清理顶部注释与第 54–57 行拷贝/日志，将 `'model-context.mjs'`、`'model-collaboration.md'` 加入 `stale` 列表；在 `mergeJsonHooks` 遍历 `newHooks` **之前**独立遍历 `Object.entries(cur.hooks)`：仅过滤 `hook?.type === 'command' && typeof hook.command === 'string' && hook.command.includes('scripts/spec-dev/model-context.mjs')` 的条目，仅在确实因移除该条目使某 group 或事件数组变空时才删除该空 group/事件键。
  - 删除 `skills/{clarifying,exploring,quick-fix}/SKILL.md` 中引用 `model-collaboration.md` 的整段（不合入任何替代句子），精确删除上述 3 份 `evals.json` 中的 4 个 `model-*` 对象（核对 JSON 合法性）；同步更新 `README.md:205,239`、`README.zh-CN.md:205,239`（Grok 行仅保留 `SessionStart 不向模型注入上下文`）、`guardrail/README*.md` 与 `scripts/tests/guard-install.test.mjs`。

- [x] **步骤 4：确认绿并跑快检**

  运行：`node --test scripts/tests/hook-protocol.test.mjs scripts/tests/codex-hook-check.test.mjs scripts/tests/guard-install.test.mjs scripts/tests/distribution.test.mjs && node scripts/check-plugin.mjs && node scripts/validate-skills.mjs --size-only && SKIP_OPENAI_SYNC_CHECK=1 node scripts/check-openai-sync.mjs`
  预期：全部通过；除 `CHANGELOG.md`、`.spec-dev/`、`guardrail/install.mjs` 迁移清理字面量与 `hook-protocol.test.mjs`/`distribution.test.mjs` 防回归断言外，全仓无 `model-context|model-policy|model-collaboration|SPEC_DEV_COLLABORATION` 残留。

- [x] **步骤 5：提交**

  `SKIP_OPENAI_SYNC_CHECK=1 git commit -m "refactor(guardrail): 移除按模型隔离 Claude 的协作增强机制及生命周期 hooks"`

红转绿记录：先行红绿。红：`hook-protocol.test.mjs` / `distribution.test.mjs` 6 条断言失败（`model-context.mjs` 仍在 hooks、安装器、CI 与分发包中）。绿：28/28 通过，静态快检通过，全仓无非法残留（3 份 `evals.json` 实际含 5 条 `model-*` 均已删除）。

---

### 任务 2：修复漂移守卫误拦只读工具与静默失守漏洞（P0-2 / P0-3）

**交付与验证**：带非空只读 `tool_name` 的调用不再触发漂移守卫阻断，同时保留无 `tool_name` 输入的向后兼容与含 `*** Begin Patch` 的补丁检测；CRLF 换行的 `active` spec 正常守护；`commit`/`index`/`worktree` 视图跳过软链、目录、gitlink 与 `ENOTDIR` 且不破坏 `drift-guard.test.mjs:106` 坏 blob 告警契约；子目录启动会话时按 `event.cwd`（含 `realpathSync` 规范化）定位仓库根与相对路径，重装自动将 4 条旧裸路径命令升级为仓库根路径（验收标准 2）。

**文件**：

- 修改：`guardrail/check-spec-drift.mjs`
- 修改：`guardrail/lib/spec-data.mjs`
- 修改：`guardrail/lib/git-view.mjs`
- 修改：`guardrail/templates/claude-settings.json`（`PreToolUse` `matcher` 补齐 `MultiEdit`，3 条命令改仓库根路径）、`guardrail/templates/codex-hooks.json`（2 条命令改仓库根路径）
- 修改：`guardrail/install.mjs`（`mergeJsonHooks` pre-pass 精确升级 4 条旧裸路径命令）
- 测试：`scripts/tests/drift-guard.test.mjs`、`scripts/tests/hook-protocol.test.mjs`、`scripts/tests/guard-install.test.mjs`

**接口**：

- 消费：任务 1 更新后的 `guardrail/install.mjs` 与 `guardrail/templates/{claude-settings,codex-hooks}.json`
- 产出：`parseFrontmatter(text)`（兼容 `\r\n`）；`createGitView(repo, kind, ref)`（`entries()` 仅暴露或准确标注 `100644`/`100755` 普通文件，优雅处理 `index` gitlink 与 `worktree` `ENOTDIR`）；`check-spec-drift.mjs --hook`（提前解析 `event.cwd`，按写工具白名单/补丁头提取路径）

- [x] **步骤 1：写失败测试**

  在 `scripts/tests/drift-guard.test.mjs` 与 `scripts/tests/hook-protocol.test.mjs`（同步更新 `:134` 预期的升级后 `Stop` 命令）新增测试：
  1. `PreToolUse ignores read-only tool_name while blocking write tools, patches, and nameless legacy inputs`：传 `{ tool_name: "Read" / "mcp__codegraph__explore", tool_input: { path: "src/app.mjs" } }` 及 `{ tool_name: "Bash", tool_input: { command: "rg '*** Update File: src/app.mjs'" } }`（无 `*** Begin Patch`）均返回 `0`；传 `{ tool_name: "MultiEdit" | "Write" | "Edit" | "NotebookEdit", ... }`、传带 `*** Begin Patch` 的 `apply_patch`/shell 补丁、以及不带 `tool_name` 的 `{ tool_input: { file_path: ... } }` 均返回 `2`。
  2. `CRLF active spec still guards covered files`：`active` spec 使用 `\r\n` 换行时，`--staged` / `--hook` / `--range` 均正常拦截（退出码 `1` / `2`）。
  3. `non-regular entries (dangling symlink, gitlink, ENOTDIR) do not bypass active specs`：在 `.specs/broken-design.md` 放悬空软链、索引含 `160000` 子模块或工作区文件变目录下目录路径失效时，改动另一份 `active` spec 覆盖的代码仍被拦截，且原 `drift-guard.test.mjs:106` 坏 blob 用例保持通过。
  4. `subdirectory session and macOS symlinked tmpdir resolve hook commands and relative event.cwd paths`：从子目录 `packages/sub/`（或进程 `cwd` 在仓库外而 `event.cwd` 指向未 `realpath` 的 `/var/...` 仓库子目录）执行安装后的 `PreToolUse` / `Stop` / `SessionStart` 命令，修改或新建受保护路径均准确命中根仓库 `active` spec；重装旧裸路径 `.claude/settings.json` 时 4 条本插件旧命令原地升级且 `legacy + ' && echo custom'` 自定义命令不被误改。

- [x] **步骤 2：确认有效红**

  运行：`node --test scripts/tests/drift-guard.test.mjs scripts/tests/hook-protocol.test.mjs scripts/tests/guard-install.test.mjs`
  预期：4 组新增测试均在目标断言处失败。

- [x] **步骤 3：最小实现**

  - `guardrail/lib/spec-data.mjs`：`parseFrontmatter` 入口先将 `text` 规范化 `.replace(/\r\n/g, "\n")` 并以 `/\n---(?:\n|$)/` 匹配闭合线。
  - `guardrail/lib/git-view.mjs` 与 `guardrail/check-spec-drift.mjs:activeSpecs`：
    - `entries()` 先保留 `kind !== 'commit' && fields[2] !== '0'` 的未合并索引报错；`worktree` 模式下对所有候选路径运行 `lstatSync` 刷新真实 `mode`（使索引里原为软链、工作区改为普通文件的 spec 能被正确识别），捕获 `ENOENT` 与 `ENOTDIR` 删除不存在条目；
    - `activeSpecs(view)` 通过 `for (const [file, info] of view.entries())` 检查 `['100644', '100755'].includes(info.mode)` 后才调用 `view.readText(file)`，使 `commit`/`index`/`worktree` 下的软链（`120000`）与目录/gitlink（`160000`）全被安全跳过，不动 `commitChecks` 的异常契约。
  - `guardrail/check-spec-drift.mjs`：
    - `--hook` 模式下先解析 stdin JSON 提取 `{ cwd: hookCwd, files }`，以 `hookCwd || process.cwd()` 运行 `git rev-parse --show-toplevel`；
    - `canonicalPath(p)` 对 `p` 向上找最近存在祖先执行 `realpathSync` 再拼回剩余段，`repoRelative(repo, file, baseCwd)` 基于 `canonicalPath(path.resolve(baseCwd, file))` 与 `repo` 计算相对路径；
    - `extractHookPayload(raw)`：① 若 `typeof json?.tool_input?.command === "string"` 且含 `/^\*\*\* Begin Patch\b/m`，提取 `*** (Add File|Update File|Delete File|Move to): ` 路径；② 若 `typeof json?.tool_name === "string" && json.tool_name.trim()`：仅当 `^(Edit|Write|MultiEdit|NotebookEdit)$/.test(json.tool_name)` 时递归扫描 `json.tool_input` 提取 `KEYS`；③ 若 `tool_name` 缺失或空串，递归扫描 `json?.tool_input ?? json` 保持兼容。
  - `guardrail/templates/{claude-settings,codex-hooks}.json` 与 `guardrail/install.mjs`：`claude-settings.json` `PreToolUse` `matcher` 设为 `"Edit|Write|MultiEdit|NotebookEdit"`；所有模板命令统一为 `"node \"$(git rev-parse --show-toplevel 2>/dev/null || pwd)/scripts/spec-dev/...\""`；`install.mjs` pre-pass 用 `===` 精确匹配 4 条历史裸路径命令原地替换为新命令（保留 `timeout`/`statusMessage`）。

- [x] **步骤 4：确认绿并跑快检**

  运行：`node --test scripts/tests/drift-guard.test.mjs scripts/tests/hook-protocol.test.mjs scripts/tests/guard-install.test.mjs && node scripts/check-plugin.mjs`
  预期：全部通过。

- [x] **步骤 5：提交**

  `git commit -m "fix(guardrail): 修复守卫误拦只读工具与 CRLF、非普通文件、子目录三处失守"`

红转绿记录：先行红绿。红：5 条断言失败（Read 误拦 `2!==0`、CRLF 失守 `0!==2`、悬空软链绕过 `0!==2`、旧裸路径命令未升级）。绿：38/38 通过，`check-plugin.mjs` 通过。

---

### 任务 3：`/tmp` 安全隔离与一页 spec 口径统一（P0-5 / D2 / P1-6）

**交付与验证**：`validate-skills.mjs` 与 `session-context.mjs` 临时目录均置于 `<uid>` 专属 `0700` 目录、防软链跟随与路径穿越、兼容 Windows 并有独立单测覆盖；`session-context.mjs` 读取 `event.cwd`、复用 `./lib/spec-data.mjs`、`--explain` 只读不写盘、同 `source` 60s 去重而跨 `source`（`compact`/`clear`/`resume`）立即重注；`0 active` 仓库注入文案、守卫 snippet、`spec-discovery.md`、`AGENTS.md`、双语 `README` 对无 frontmatter 一页 spec 的口径与 `ADR-0013` 一致（验收标准 3）。

**文件**：

- 修改：`guardrail/session-context.mjs`
- 修改：`scripts/validate-skills.mjs`
- 修改：`guardrail/templates/AGENTS.md.snippet`、`guardrail/templates/CLAUDE.md.snippet`
- 修改：`skills/quick-fix/references/spec-discovery.md`
- 修改：`AGENTS.md`、`README.md`、`README.zh-CN.md`
- 创建：`scripts/tests/validate-skills.test.mjs`
- 测试：`scripts/tests/session-explain.test.mjs`、`scripts/tests/validate-skills.test.mjs`

**接口**：

- 消费：任务 1 更新后的 `guardrail/install.mjs`、`guardrail/lib/spec-data.mjs`
- 产出：支持 `SPEC_DEV_SESSION_STATE_DIR` 的 `guardrail/session-context.mjs`；导出 `ensureSafeVenvDir` 与 `findQuickValidate`（带主模块入口守卫）的 `scripts/validate-skills.mjs`

- [x] **步骤 1：写失败测试**

  1. 更新 `scripts/tests/session-explain.test.mjs`（含显式改写 `S9.3`）：
     - `S9.3` 改用正常模式（非 `--explain`）+ `SPEC_DEV_SESSION_STATE_DIR` 验证同一 `session_id` + 同一 `source: "startup"` 第二次注入为空、过期/损坏后重注，且 `--explain` 对已有未过期标记如实报告 `decision: skip`（同输入同决策），但连续跑两次 `--explain` 自身绝不写盘、不压制紧随其后的真实 `startup` 注入；
     - `compact, clear and resume within 60s re-inject once while deduplicating dual hooks of the same source`：`startup` 后 60s 内发两次 `source: "compact"`，第一次重注完整 JSON，第二次同源双注册被去重为空；
     - `zero active specs notice distinguishes frozen one-page specs from active guarded specs`：仓库仅有无 frontmatter 一页 `*-design.md` 与 `superseded` spec（`0 active`）时，注入全文（含末行）如实说明当前 `0 active`、无 frontmatter 一页 spec 交付后冻结为历史背景无需同提交回改，不出现“漂移守卫会拦截”；有 `active` spec 时保留同提交同步与守卫拦截说明；
     - `symlinked state directory, dot/dotdot session_id, and event.cwd are handled safely`：`SPEC_DEV_SESSION_STATE_DIR` 为指向已有目录的软链时不穿透写入，`session_id` 为 `"."` 或 `".."` 时不越界，进程 `cwd` 在外部而 stdin `cwd` 指向仓库时正常发现 spec。
  2. 新建 `scripts/tests/validate-skills.test.mjs`：
     - 验证 `ensureSafeVenvDir(venvDir)` 仅对叶目录 `venvDir` 做 `lstatSync`（父目录如 macOS `/tmp` 或内部 `bin/python` 为软链均正常通过，但 `venvDir` 自身为软链或在非 `win32` 下非当前 `uid`/`0700` 时在触碰 `venvPython` 或 `rmSync` 前立即抛错拒绝）；
     - 验证 `findQuickValidate` 覆盖 `.agents/skills` 与 `.claude/skills` 候选路径。

- [x] **步骤 2：确认有效红**

  运行：`node --test scripts/tests/session-explain.test.mjs scripts/tests/validate-skills.test.mjs`
  预期：新增断言与模块导出均失败。

- [x] **步骤 3：最小实现**

  - `guardrail/session-context.mjs`：
    - 一次性解析非 TTY stdin JSON 取 `{ session_id, source, cwd }`，以 `cwd || process.cwd()` 定位 Git 根；改用 `import { parseFrontmatter } from "./lib/spec-data.mjs"` 统计 `statusCount` 与 `unknownStatus`；
    - 校验 `/^[\w.-]{1,128}$/.test(sessionId) && sessionId !== "." && sessionId !== ".."`，标记文件命名为 `path.join(stateDir, "session-" + sessionId)`；
    - 安全状态目录：先 `lstatSync(stateDir)`，仅 `ENOENT` 时 `mkdirSync(stateDir, { mode: 0o700 })` 再复查 `lstatSync`（绝不用 `mkdirSync(..., { recursive: true })` 穿过既有目录软链）；当 `process.platform !== "win32" && typeof process.getuid === "function"` 时校验目录与标记文件 `uid === process.getuid()` 且 `(mode & 0o077) === 0` 且非软链；
    - 标记格式 `${Date.now()}:${source || "startup"}`（兼容旧纯数字时间戳按 `"startup"` 处理）：读取时若 `age < 60_000 && prevSource === curSource` 则 `decide("skip", ...)`；**仅当 `!EXPLAIN` 时才调用 `writeFileSync` 写入/刷新标记**；
    - 注入文案按 `statusCount.active > 0` 拆分：有 `active` spec 时提示同提交更新与守卫拦截；`0 active` 时提示“当前无 `active` 守卫 spec；无 frontmatter 的一页 spec 交付后冻结为历史参考，修改代码无需回改同步（启用了 `covers` 且 `status: active` 的 spec 才需同提交同步）”。
  - `scripts/validate-skills.mjs`：加主模块执行守卫并导出 `ensureSafeVenvDir`、`findQuickValidate`；`venvDir` 改为 `path.join(os.tmpdir(), "spec-dev-skill-validate-venv-" + (process.getuid?.() ?? "user"))`，在 `existsSync(venvPython)` 和任何 `rmSync(venvDir)` 之前先调 `ensureSafeVenvDir(venvDir)`（先 `lstatSync` 拒软链，非 `win32` 且有 `getuid` 时校验 `uid` 与 `mode & 0o077 === 0`）；`findQuickValidate` 补入 `.agents/skills/skill-creator/scripts/quick_validate.py` 与 `.claude/skills/skill-creator/scripts/quick_validate.py`。
  - `guardrail/templates/{AGENTS,CLAUDE}.md.snippet`（`:10,15,33,38`）、`skills/quick-fix/references/spec-discovery.md`、`AGENTS.md:24`、`README.md:372`、`README.zh-CN.md:372`：统一写明“默认一页 spec 无 frontmatter，交付后冻结为历史背景，无需回改；启用了漂移守卫（带 `spec_dev.covers` 且 `status: active`）的 spec 在行为变更时须同提交同步”。

- [x] **步骤 4：确认绿并跑快检**

  运行：`node --test scripts/tests/session-explain.test.mjs scripts/tests/validate-skills.test.mjs scripts/tests/hook-protocol.test.mjs && node scripts/validate-skills.mjs --size-only`
  预期：全部通过。

- [x] **步骤 5：提交**

  `git commit -m "fix(guardrail): 加固临时目录安全隔离并统一一页 spec 冻结口径"`

红转绿记录：先行红绿。红：`session-explain.test.mjs` 4 项新增/更新断言失败（`--explain` 写盘、`compact` 未重注、0 active 仍提示漂移拦截、`event.cwd` 未识别），`validate-skills.test.mjs` 缺导出失败。绿：23/23 通过，`validate-skills.mjs --size-only` 通过。

---

### 任务 4：清除宿主专有名称泄漏、修复语法笔误并统一文首适配段（P0-1 / P1-1..5）

**交付与验证**：`requirement-analysis/SKILL.md:7` 修复 `/m>`；`commands/status.md` 去除 `rtk proxy`；`visual-preview` 正文与浏览器横幅无 `run_in_background`/`CODEX_CI`/`Claude Code / Codex CLI` 且启动说明不会导致前台同步挂死；`WebSearch/WebFetch` 全仓清零；12 个非 vendored skill 文首均含逐字一致的宿主适配段，9 个应带搜索条款的非 vendored skill 逐字一致（验收标准 4）。

**文件**：

- 修改：`skills/requirement-analysis/SKILL.md`（`:7`）
- 修改：`commands/status.md`（`:7`）
- 修改：`skills/visual-preview/SKILL.md`、`skills/visual-preview/scripts/frame-template.html`（`:433`）、`skills/requirement-analysis/references/host-compat.md`
- 修改：`skills/acceptance-qa/SKILL.md`（`:48-52`）
- 修改：`skills/test-driven-development/SKILL.md`、`skills/ddd-lifecycle/SKILL.md`、`skills/wtf/SKILL.md`
- 修改：`scripts/update-vendored-skill.mjs`（`:34`）、`skills/anysearch/SKILL.md`（经 `--normalize` 生成）、`skills/anysearch/agents/openai.yaml`（`:3`）
- 修改：`README.md`（`:218,238`）、`README.zh-CN.md`（`:218,238`）、`guardrail/templates/AGENTS.md.snippet`（`:51`）、`guardrail/templates/CLAUDE.md.snippet`（`:51`）
- 测试：`scripts/tests/host-compat.test.mjs`、`scripts/tests/search-clause.test.mjs`、`scripts/tests/update-vendored.test.mjs`

**接口**：

- 消费：任务 3 更新后的 `README*` 与守卫 snippet
- 产出：12 个非 vendored skill 统一的文首适配段；收紧禁词与全集合校验后的 `host-compat.test.mjs`、`search-clause.test.mjs`

- [x] **步骤 1：写失败测试**

  1. `scripts/tests/host-compat.test.mjs`：
     - 断言全部非 vendored `skills/*/SKILL.md` 不匹配 `/^\/[A-Za-z]+>/m`（捕获 `/m>` 且不误伤 `<HARD-GATE>`），且**动态遍历全部 12 个非 vendored skill** 断言均含逐字一致的 `> **宿主适配**：...` 行；
     - 宿主专有工具/变量禁词正则扩充加入 `run_in_background|CODEX_CI|WebSearch|WebFetch`（仅 `host-compat.md` 允许）；
     - 断言 `commands/*.md`、`skills/anysearch/SKILL.md`、`skills/anysearch/agents/openai.yaml`、`README*.md`、`guardrail/templates/*.snippet` 不含 `rtk proxy`、`WebSearch`、`WebFetch`；断言 `skills/visual-preview/scripts/frame-template.html` 不含 `Claude Code / Codex CLI`。
  2. `scripts/tests/search-clause.test.mjs`：改为除显式豁免集 `['using-git-worktrees', 'ddd-lifecycle', 'wtf']` 外，其余全部 9 个非 vendored skill（含 `requirement-analysis`）必须包含逐字一致的 `> **外部搜索统一入口**：...` 行。
  3. `scripts/tests/update-vendored.test.mjs:26`：将 `/WebSearch\/WebFetch/` 断言更新为宿主中性降级表述（断言不含 `WebSearch` / `WebFetch` 且含 `宿主自带的搜索`）。

- [x] **步骤 2：确认有效红**

  运行：`node --test scripts/tests/host-compat.test.mjs scripts/tests/search-clause.test.mjs scripts/tests/update-vendored.test.mjs`
  预期：3 个测试文件均在目标断言处失败。

- [x] **步骤 3：最小实现**

  - `skills/requirement-analysis/SKILL.md:7`：`/m> 输出语言：` → `> 输出语言：`。
  - `commands/status.md:7`：删去 `工具 shell 受 RTK 规则约束时加 rtk proxy。`（保留 `scripts/status.mjs`、`未重新验收`、`未知不等于没有` 等既有短语）。
  - `skills/visual-preview/SKILL.md`、`skills/acceptance-qa/SKILL.md`、`skills/requirement-analysis/references/host-compat.md`：
    - 给 `visual-preview`、`test-driven-development`、`ddd-lifecycle`、`wtf` 四个 `SKILL.md` 文首补上逐字一致的 `> **宿主适配**：...` 行；
    - 将 `visual-preview/SKILL.md:63-70` 的 `Bash`/`run_in_background: true`/`CODEX_CI` 迁入 `host-compat.md`，正文改为宿主中性说明（脚本默认后台化；若宿主回收后台子进程或环境自动切为前台阻塞模式，须使用宿主的持久后台命令会话启动并从 `$STATE_DIR/server-info` 读取 URL，勿用同步命令阻塞等待，保留 `脚本自建`、`不要忽略整个 .spec-dev/`、`保留供日后查看` 短语）；
    - `${CLAUDE_SKILL_DIR}` 说明严格使用 `宿主没有替换时` / `未替换时` 措辞：“宿主没有替换时，把整个 `${CLAUDE_SKILL_DIR}` 换成该 skill 的真实目录路径后再执行，不要当作空 shell 环境变量求值”（同步 `host-compat.md:55`，满足 `/(未替换|没有替换)时/` 正则）；
    - `skills/visual-preview/scripts/frame-template.html:433` 改为 `请回到对话窗口回复任意消息`。
  - **严格按顺序更新 `anysearch` 描述**：先修改 `scripts/update-vendored-skill.mjs:34` 将 `降级 WebSearch/WebFetch` 改为 `降级宿主自带的搜索/网页获取工具` → 运行 `node scripts/update-vendored-skill.mjs --skill anysearch --normalize` 生成 `skills/anysearch/SKILL.md` → 再同步修改 `skills/anysearch/agents/openai.yaml:3`、`README.md:218,238`（保持 4 列依赖表结构不变）、`README.zh-CN.md:218,238`、`guardrail/templates/{AGENTS,CLAUDE}.md.snippet:51`。

- [x] **步骤 4：确认绿并跑快检**

  运行：`node --test scripts/tests/host-compat.test.mjs scripts/tests/search-clause.test.mjs scripts/tests/update-vendored.test.mjs scripts/tests/plugin-root.test.mjs scripts/tests/ui-prototype-fidelity.test.mjs scripts/tests/status-entry.test.mjs && node scripts/validate-skills.mjs --size-only`
  预期：全部通过。

- [x] **步骤 5：提交**

  暂存全部变更（含配对的 `skills/anysearch/SKILL.md` 与 `skills/anysearch/agents/openai.yaml`），对未改 description 的非 vendored `SKILL.md` 使用豁免提交：
  `SKIP_OPENAI_SYNC_CHECK=1 git commit -m "refactor(skills): 清除跨宿主私有名称泄漏并统一全部 skill 宿主适配段"`

红转绿记录：先行红绿。红：`host-compat.test.mjs` 与 `update-vendored.test.mjs` 4 条断言失败（`visual-preview` 含 `run_in_background`/`CODEX_CI`、4 skill 缺宿主适配段、`commands/status.md` 含 `rtk proxy`、`anysearch` 含 `WebSearch/WebFetch`）。绿：39/39 通过，`validate-skills.mjs --size-only` 通过。

---

### 任务 5：清理提示词与 `evals` 中的幽灵协议和旧黑话（P2-1..4）

**交付与验证**：`exploring` 去除旧阶段回退表；`requirement-analysis` 第 1 步补齐零设计空间单点明确改动直转 `quick-fix` 出口；`acceptance-qa` 去除已废除的 `D/A/X` 代号、`detect-env.mjs` 旧 MCP 注释并为全部 4 条安装/建目录建议加上“经用户同意后”前提；5 份 `evals/evals.json` 中不再含 `M01`/`A04`/`认知性升级`/`seam`（含重命名 12 个 `tdd-seam-*` ID）/`出口 1`/`每票`/`一票`/`拆票`/`写者门` 等旧黑话，同时保留 `ddd-lifecycle` 正规英文 `test seams` 与 `performance.md` 测量路径 A/B（验收标准 5）。

**文件**：

- 修改：`skills/exploring/SKILL.md`（`:66-75`）
- 修改：`skills/requirement-analysis/SKILL.md`（`:21,40,53-62`）、`skills/requirement-analysis/evals/evals.json`（`:24-28,60,96-97`）
- 修改：`skills/acceptance-qa/SKILL.md`（`:26-30`）、`skills/acceptance-qa/references/{ai-acceptance,diagnose,e2e-patterns,unit-integration,visual-a11y}.md`（不动 `performance.md`）、`skills/acceptance-qa/scripts/detect-env.mjs`（`:4,167,169,175,179`）、`skills/acceptance-qa/evals/evals.json`（`:7,45-48,70-73`）
- 修改：`skills/quick-fix/evals/evals.json`（`:40,45,50,55,72,82,92,97,126,176`）、`skills/clarifying/evals/evals.json`（`:22`）、`skills/test-driven-development/evals/evals.json`（`:20-50,66`）
- 测试：`scripts/tests/workflow-simplify.test.mjs`、`scripts/tests/acceptance-env.test.mjs`

**接口**：

- 消费：任务 4 更新后的 `SKILL.md`
- 产出：无旧架构幽灵术语的 `skills/**`、`detect-env.mjs` 与 `evals/evals.json`

- [x] **步骤 1：写失败测试**

  1. 在 `scripts/tests/workflow-simplify.test.mjs` 新增测试：
     - 遍历全部非 vendored `skills/**/{*.md,evals/evals.json}`，断言不匹配 `/M01|A04|认知性升级|写者门|出口 1|走对应阶段|每票|一票|拆票|\bseam\b|e2e\(D\)|D\/A\/X|[DAX] (确定性|实际操作|诊断)|D、A 两类|A 类/`（英文复数 `test seams` 不受 `\bseam\b` 影响）；
     - 断言 `skills/requirement-analysis/SKILL.md` 的 `## 第 1 步：理解与探索` 小节明确包含“完全没有设计空间的单点明确改动，建议改走 quick-fix”。
  2. 在 `scripts/tests/acceptance-env.test.mjs` 新增测试：
     - 断言 `skills/acceptance-qa/scripts/detect-env.mjs` 源码不含 `MCP 连接状态无法从脚本探测`；
     - 在缺 Playwright、缺 `@axe-core/playwright`、已声明未安装依赖及无测试目录的临时 Node 夹具上运行 `detect-env.mjs`，断言产出的安装/新建目录类 `suggestions` 均显式带有“经用户同意后”前提。

- [x] **步骤 2：确认有效红**

  运行：`node --test scripts/tests/workflow-simplify.test.mjs scripts/tests/acceptance-env.test.mjs`
  预期：两个测试文件均在真实残留处断言失败。

- [x] **步骤 3：最小实现**

  - `skills/exploring/SKILL.md:66-75`：将旧四行表格改为与 `executing-plans` 三档偏差一致的简短说明（执行计划遇到契约/意图级偏差转入探索时，想清楚后经用户确认把结论更新回 spec 或计划，不写“走对应阶段”）。
  - `skills/requirement-analysis/SKILL.md:21,40,53-62` 与 `evals/evals.json:24-28,60,96-97`：在第 1 步补上“若读完发现用户已逐字给定改法、完全没有设计空间（如单行明确文案/常量修改），当场建议改走 `quick-fix`；仍有设计空间（哪怕很小）的简单需求则留在本流程给几句话提案并获批准”，同步对齐 `:21`、`:40` 及 `evals.json:24-28` 预期；将 `tdd-seam-s01` 改为 `tdd-boundary-s01`，将 `:96-97` 的 `拆票`/`写者门` 改为“拆任务”/“单写者约束”。
  - `skills/acceptance-qa/SKILL.md:26-30`、5 份 `references/*.md`（不动 `performance.md`）、`evals/evals.json:7,45-48,70-73` 与 `scripts/detect-env.mjs:4,167,169,175,179`：
    - 将 `D 确定性 / A 实际操作 / X 诊断` 统一改为平实的“确定性断言 / 实际界面或接口操作 / 故障诊断”；
    - `evals.json:7` 去掉 `e2e(D)` 与 `MCP/`；`:45-48` 去掉旧台账专属登记话术；`:70-73` 重写为考察“验收清单中‘检查方式（确定性断言 vs 实际界面操作判读）’与‘谁来验（自己验/代验/不验）’是两回事，不得混为一谈”；
    - `detect-env.mjs:4` 删去旧 MCP 注释，第 167、169、175、179 行四处安装/建目录建议均加上“经用户同意后”。
  - `skills/quick-fix/evals/evals.json`、`skills/clarifying/evals/evals.json:22`、`skills/test-driven-development/evals/evals.json`：将 11 个 `tdd-seam-*` ID 统一重命名为 `tdd-boundary-*`，并将 `M01 认知性升级`/`M01`、`A04`、`seam`、`出口 1`、`每票`/`一票` 全部改为现行正文平实表述。

- [x] **步骤 4：确认绿并跑快检**

  运行：`node --test scripts/tests/workflow-simplify.test.mjs scripts/tests/acceptance-env.test.mjs scripts/tests/workflow-consistency.test.mjs && node scripts/validate-skills.mjs --size-only`
  预期：全部通过。

- [x] **步骤 5：提交**

  `SKIP_OPENAI_SYNC_CHECK=1 git commit -m "refactor(skills): 清理提示词与 evals 遗留的旧架构黑话和幽灵协议"`

红转绿记录：先行红绿。红：`workflow-simplify.test.mjs` 与 `acceptance-env.test.mjs` 3 项新增断言失败（旧 `D/A/X`、`tdd-seam-*`、`M01`/`A04`、缺零设计空间出口、`detect-env.mjs` 旧 MCP 注释与缺“经用户同意后”前提）。绿：26/26 通过，5 份 `evals.json` 合法，`validate-skills.mjs --size-only` 通过。

---

### 任务 6：补齐清单同步、诊断与工具脚本边界防护（P1-7 / P2-5 / P2-6）

**交付与验证**：双端 `plugin.json`（含 `interface.longDescription`）完整覆盖 13 个 skill，Codex `defaultPrompt` 保留 `spec-dev status` 并修正 `doctor` 指引；6 份 `trigger-evals.json` 同步真实 `description_under_test` 并由 `check-openai-sync.mjs` 无条件校验；`doctor.mjs`、`migrate-to-spec-dev.mjs`、`install.mjs`、`check-plugin.mjs`、`release.mjs` 的边界缺陷全部修复且支持隔离临时夹具单测（验收标准 4、5）。

**文件**：

- 修改：`.claude-plugin/plugin.json`、`.codex-plugin/plugin.json`
- 修改：`skills/{clarifying,executing-plans,exploring,quick-fix,requirement-analysis,acceptance-qa}/evals/trigger-evals.json`
- 修改：`scripts/check-openai-sync.mjs`（支持 `--root <dir>`，无条件校验 `trigger-evals.json`）
- 修改：`scripts/doctor.mjs`（支持 `--root <dir>`，新增 `hooks.codexDeclarative`）、`commands/doctor.md`
- 修改：`guardrail/migrate-to-spec-dev.mjs`、`guardrail/install.mjs`（`:204`）
- 修改：`scripts/check-plugin.mjs`（`:15` `ignoredNames` + 支持 `--root <dir>`）、`scripts/release.mjs`（`:38,93-102`）
- 测试：`scripts/tests/manifests.test.mjs`、`scripts/tests/doctor.test.mjs`、`scripts/tests/exploring-clarifying.test.mjs`、`scripts/tests/guard-install.test.mjs`、`scripts/tests/release-hooks.test.mjs`

**接口**：

- 消费：任务 2、任务 4 更新后的 hooks、skills 与 `install.mjs`
- 产出：支持 `--root <dir>` 的 `check-openai-sync.mjs`、`doctor.mjs`、`check-plugin.mjs`；二阶段安全迁移的 `migrate-to-spec-dev.mjs`；带 `committed` 先 `reset --soft` 后 `restore` 回滚的 `release.mjs`

- [x] **步骤 1：写失败测试**

  1. `scripts/tests/manifests.test.mjs`：
     - 断言 `.claude-plugin/plugin.json`（`description` 与 `keywords`）和 `.codex-plugin/plugin.json`（`description`、`keywords`、`interface.longDescription`）覆盖磁盘全部 13 个 skill（允许显式短名映射 `using-git-worktrees → git-worktrees`、`test-driven-development → tdd`）；
     - 在临时夹具上运行 `check-openai-sync.mjs --root <tmp>`：即使设置了 `SKIP_OPENAI_SYNC_CHECK=1`，只要 `trigger-evals.json` 的 `description_under_test` 与 `SKILL.md`（覆盖单行与 `>-` 多行格式）不一致，退出码必须非 `0`。
  2. `scripts/tests/doctor.test.mjs`：
     - 保持顶层 5 键与 `r.hooks.declarative` 字符串契约不变，断言 `r.hooks.codexDeclarative` 在真实仓库为 `"ok"`，在缺 `hooks/codex-hooks.json` 的 `--root <tmp>` 夹具下为 `"missing"` 并使退出码为 `1`；
     - 断言 `doctor.mjs` 源码与输出不再称 Grok Build 会自动注入会话上下文；断言 `~/.agents/skills/` 与 `~/.pi/agent/skills/` 下的 `anysearch` 独立副本被检出；`lagging` hint 保留 `滞后` / `update-vendored` 关键词并区分普通用户更新插件与维护者同步。
  3. `scripts/tests/exploring-clarifying.test.mjs`：
     - 在 `docs/` 下放置指向外部目录的软链、在待迁移目录内放置指向外部 `.md` 的软链、制造一个因 `.spec-dev/<同名>` 已存在而被跳过的特性目录，并在迁移 `.md` 中写入 `https://example.com/docs/adr/0001.md`、`mydocs/adr/x.md` 及指向被跳过目录的 `docs/2026-01-02-skipped/` 链接：运行 `migrate-to-spec-dev.mjs` 后断言外部软链未被读取/改写、URL/`mydocs`/被跳过目录的链接均未被误替换，仅实际迁走的目录引用被重写。
  4. `scripts/tests/guard-install.test.mjs`：目标 `.githooks/pre-commit` 为无尾部换行的单行 `#!/bin/sh` 时，运行 `install.mjs` 后首行仍为 `#!/bin/sh\n`。
  5. `scripts/tests/release-hooks.test.mjs`：
     - 在符合 `agent-plugin-1.0.0` schema 的临时插件夹具（含 `$schema` 与合法 `name`）中创建 `.worktrees/demo/broken-link` 悬空软链，运行 `check-plugin.mjs --root <tmp>` 通过不误报；
     - 在临时仓库 `v1.0.0` 之后提交功能并在 `HEAD` 打非版本 tag `test-tag`，`release.mjs --dry-run` 仍以 `v1.0.0..HEAD` 生成变更日志而非空区间；
     - 在临时仓库配置 `tag.gpgSign=true` 与 `gpg.program=/nonexistent-gpg` 使 `git commit` 成功而 `git tag` 失败，运行 `release.mjs patch` 失败退出后断言 `HEAD` 已回退到 `prevHead`、暂存区与工作区均干净（`git status --porcelain` 为空）。

- [x] **步骤 2：确认有效红**

  运行：`node --test scripts/tests/manifests.test.mjs scripts/tests/doctor.test.mjs scripts/tests/exploring-clarifying.test.mjs scripts/tests/guard-install.test.mjs scripts/tests/release-hooks.test.mjs`
  预期：5 组测试均在新增断言处失败。

- [x] **步骤 3：最小实现**

  - `.claude-plugin/plugin.json` 与 `.codex-plugin/plugin.json`：补齐 `ddd-lifecycle` 与 `anysearch`（含 `.codex-plugin/plugin.json:43` `interface.longDescription`）；`defaultPrompt` 保留 `spec-dev status` 条目，将 `doctor` 条目改为明确运行插件 `scripts/doctor.mjs` 或健康诊断。
  - 6 份 `skills/*/evals/trigger-evals.json` 与 `scripts/check-openai-sync.mjs`：支持 `--root <dir>`，编写支持单行引号/无引号与 `>-`/`|` 折叠多行的 frontmatter `description` 解析器，在 `SKIP_OPENAI_SYNC_CHECK` 判断之外**无条件校验** `trigger-evals.json` 的 `description_under_test` 与 `SKILL.md` 一致；同步全部 6 份 `trigger-evals.json` 并删去 `requirement-analysis/evals/trigger-evals.json:29` 过期注释。
  - `scripts/doctor.mjs` 与 `commands/doctor.md`：支持 `--root <dir>`；在 `hooks` 下新增 `codexDeclarative` 检查 `hooks/codex-hooks.json`（非 `ok` 置 `needsFix = true`）；去掉 Grok Build 自动注入误导文案；`duplicates` 扫描扩展为 `[".claude/skills", ".codex/skills", ".agents/skills", ".pi/agent/skills"]`；`lagging` hint 区分“普通用户请重装/更新插件；插件仓维护者在插件根运行 `node scripts/update-vendored-skill.mjs --skill anysearch`”；`commands/doctor.md` 保留 `未替换时按插件根解析序列推导`。
  - `guardrail/migrate-to-spec-dev.mjs`：`docsDir`、`docs/<子目录>`、`rewriteRefs` 全链路改用 `lstatSync`（遇软链直接跳过）；第一遍只执行移动并记录成功移动的 `movedNames = new Set()`，第二遍对实际迁走目录调用 `rewriteRefs(dst, movedNames)`——对 `movedNames` 中名称做正则转义，使用前置边界 `(?<![:\w/-])docs\/...` 仅替换实际被迁走路径，绝不触碰外部 URL、`mydocs/` 或未迁移目录。
  - `guardrail/install.mjs:204`：单行无 `\n` 的既有 hook 文件在拼接守卫段前先补 `\n`。
  - `scripts/check-plugin.mjs:15`：支持 `--root <dir>`，`ignoredNames` 扩充为 `[".DS_Store", ".git", ".idea", ".pi", ".spec-dev", ".worktrees", "node_modules"]`。
  - `scripts/release.mjs:38,93-102`：`git(["describe", "--tags", "--abbrev=0", "--match", "v[0-9]*.[0-9]*.[0-9]*"], true)`；发版前记录 `prevHead = git(["rev-parse", "HEAD"])` 与 `let committed = false`，`git(["commit", ...])` 成功后置 `committed = true`；`catch` 中若 `committed` 为真，**先执行 `git(["reset", "--soft", prevHead])`（若 reset 异常则明确输出手工恢复命令），再执行 `git(["restore", "--staged", ...versionedFiles], true)` 并写回 `originals`**。

- [x] **步骤 4：确认绿并跑快检**

  运行：`node --test scripts/tests/manifests.test.mjs scripts/tests/doctor.test.mjs scripts/tests/exploring-clarifying.test.mjs scripts/tests/guard-install.test.mjs scripts/tests/release-hooks.test.mjs scripts/tests/plugin-root.test.mjs scripts/tests/status-entry.test.mjs && node scripts/check-plugin.mjs && node scripts/check-openai-sync.mjs`
  预期：全部通过。

- [x] **步骤 5：提交**

  `git commit -m "fix(scripts): 补齐清单与 trigger-evals 同步校验并加固脚本边界防护"`

红转绿记录：先行红绿。红：5 个测试文件共 8 项新增断言全部失败（清单漏 skill、trigger-evals 未校验、doctor 含 Grok 误导文案且未检 codexDeclarative、migrate 跟随软链、单行 shebang 粘连、check-plugin 不支持 `--root`、release 非版本 tag 截断及 tag 失败未回滚 HEAD）。绿：47/47 通过，`check-plugin.mjs` 与 `check-openai-sync.mjs` 均通过。

---

### 任务 7：清理空转测试、修复接入 `validate-output` 并瘦身分发包（D3 / P3-3）

**交付与验证**：删除 100% 空转自测静态夹具的 `skill-streamlining-T12.test.mjs` 与 360 行过期夹具 JSON；更新 `workflow-slimming-T01.test.mjs` 与 `.gitignore`；导出并修复 `scripts/validate-output.mjs`（`integer`、按运行期值类型分派子约束、`Object.hasOwn`、键序无关 `const`/`enum` 及可读报错），在 `scripts/check-plugin.mjs` 中无条件校验根级 `plugin.json`；`npm pack` 与 `build-distribution.mjs` 产物不再携带 `scripts/tests/`（验收标准 6）。

**文件**：

- 删除：`scripts/tests/skill-streamlining-T12.test.mjs`
- 删除：`scripts/tests/fixtures/skill-instruction-streamlining-cases.json`
- 修改：`scripts/tests/workflow-slimming-T01.test.mjs`、`.gitignore`
- 修改：`scripts/validate-output.mjs`、`scripts/check-plugin.mjs`、`scripts/schemas/README.md`
- 修改：`package.json`
- 测试：`scripts/tests/validate-keywords.test.mjs`、`scripts/tests/distribution.test.mjs`

**接口**：

- 消费：任务 1 与任务 6 更新后的 `scripts/check-plugin.mjs`、`package.json`
- 产出：`scripts/validate-output.mjs` 导出 `validate(value, schema, pathLabel, errors)` 与 `validateFileAgainstSchema(schemaName, jsonFile)`；不含 `scripts/tests/` 的 `package.json` `"files"`

- [x] **步骤 1：写失败测试**

  1. `scripts/tests/validate-keywords.test.mjs`：
     - 导入 `validate` 测试：`type: "integer"` 接受 `3`、拒绝 `3.5`，且 `minimum`/`maximum` 对 `integer` 及无 `type` 的 `if/then` 分支均生效；`Object.hasOwn` 不把 `toString`/`constructor` 原型属性当成字段存在；乱序键对象在 `const` 与 `enum` 中语义相等时通过、不等时失败且 `enum` 错误信息输出 JSON 字面量而非 `[object Object]`；
     - 在临时插件夹具中将根级 `plugin.json` 的 `name` 改为非法 `"Bad Name!!"` 或塞入未知顶层键，运行 `scripts/check-plugin.mjs --root <tmp>` 断言报错退出码非 `0`。
  2. `scripts/tests/distribution.test.mjs`：
     - 断言 `npm pack --dry-run` 与 `build-distribution.mjs`（`portable` 和 `git` 两种格式）产物中均**不包含**任何 `scripts/tests/` 路径，同时 `scripts/check-plugin.mjs`、`scripts/status.mjs`、`scripts/doctor.mjs`、`scripts/validate-output.mjs`、`scripts/lib/`、`scripts/schemas/` 均完整保留。

- [x] **步骤 2：确认有效红**

  运行：`node --test scripts/tests/validate-keywords.test.mjs scripts/tests/distribution.test.mjs`
  预期：`validate-output.mjs` 无导出 / `integer` 失败、`check-plugin.mjs` 未验 schema 放行非法 `plugin.json`、`npm pack` 包含 `scripts/tests/` 失败。

- [x] **步骤 3：最小实现**

  - 删除 `scripts/tests/skill-streamlining-T12.test.mjs` 与 `scripts/tests/fixtures/skill-instruction-streamlining-cases.json`。
  - 更新 `scripts/tests/workflow-slimming-T01.test.mjs:16`：将 `plan/progress.yaml` 替换为 `plan/x-plan.md`；从 `.gitignore:4` 移除 `**/.think_state.json`。
  - 修复 `scripts/validate-output.mjs`：增加主模块入口守卫并导出 `validate`、`validateFileAgainstSchema`；`schema.type` 支持 `"integer"`（`typeof value === "number" && Number.isInteger(value)`）；后续 `minimum`/`maximum`、`minLength`/`maxLength`/`pattern`、`minItems`/`maxItems`/`items`、`required`/`properties`/`additionalProperties` 统一按**运行期 `typeOf(value)`** 分派，对象属性存在性统一改用 `Object.hasOwn(value, key)`；编写 `stableKey(v)` 递归排序对象键用于 `const` 与 `enum` 深度比较，`enum` 报错用 `schema.enum.map(e => JSON.stringify(e)).join(", ")`。
  - 在 `scripts/check-plugin.mjs` 中**无条件**调用 `validateFileAgainstSchema("agent-plugin-1.0.0", path.join(targetRoot, "plugin.json"))`；更新 `scripts/schemas/README.md` 去掉过期的运行期子代理调用描述，保留 `## 契约清单`、`## 新增 schema` 标题与表格行格式。
  - 更新 `package.json` 的 `"files"`：将 `"scripts/"` 替换为 `"scripts/*.mjs"`、`"scripts/lib/"`、`"scripts/schemas/"`。

- [x] **步骤 4：确认绿并跑快检**

  运行：`node --test scripts/tests/validate-keywords.test.mjs scripts/tests/distribution.test.mjs scripts/tests/workflow-slimming-T01.test.mjs scripts/tests/plugin-root.test.mjs && node scripts/check-plugin.mjs`
  预期：全部通过。

- [x] **步骤 5：提交**

  `git commit -m "refactor(scripts): 移除空转测试夹具、接入 schema 校验并将测试移出分发包"`

红转绿记录：先行红绿。红：`validate-keywords.test.mjs` 因 `validate-output.mjs` 未导出失败，`distribution.test.mjs` 2 条断言因 `scripts/tests/` 泄漏进 `npm pack` 与分发目录失败。绿：24/24 通过，`check-plugin.mjs` 通过。

---

### 任务 8：隔离 `status` 测试夹具并一致收口历史 roadmap（P3-1 / P3-2）

**交付与验证**：4 个 `status-*.test.mjs` 全部改用 `realpathSync(os.tmpdir())` 与 `fileURLToPath`，支持从任意 `cwd` 运行且绝不在仓库 `.worktrees/` 下创建目录；`.spec-dev/roadmaps/2026-09-03-01-skill-ecosystem-absorption.md` 的 frontmatter、第 29 行子项目表与第 125 行胶囊正文一致收口为 `done` / `delivered`（验收标准 7 可提交部分）。

**文件**：

- 修改：`scripts/tests/status-cli.test.mjs`、`scripts/tests/status-collect.test.mjs`、`scripts/tests/status-metrics.test.mjs`、`scripts/tests/status-entry.test.mjs`
- 修改：`.spec-dev/roadmaps/2026-09-03-01-skill-ecosystem-absorption.md`（`:4,29,125`）
- 测试：`scripts/tests/status-cli.test.mjs`、`scripts/tests/status-collect.test.mjs`、`scripts/tests/status-metrics.test.mjs`、`scripts/tests/status-entry.test.mjs`

**接口**：

- 消费：任务 1～7 全部产出
- 产出：与宿主 cwd 及真实仓库多 worktree 状态解耦的 `status-*.test.mjs`；一致结项的 `2026-09-03-01` roadmap

- [x] **步骤 1：写失败测试**

  - 在 `scripts/tests/status-cli.test.mjs` 与 `scripts/tests/status-entry.test.mjs` 新增验证：以 `realpathSync(os.tmpdir())` 作为子进程 `cwd` 运行 `status-cli` / `status-entry` / `status-collect` / `status-metrics` 测试时必须全部通过（当前裸相对路径 `'scripts/status.mjs'`、`'.worktrees/status-overview-qa'`、`'commands/status.md'` 在非仓库根 `cwd` 下会直接报错），且隔离夹具仓库的 `.worktrees/` 目录不被测试脚本污染。
  - 在 `scripts/tests/status-collect.test.mjs` 或 `status-parse.test.mjs` 对 `.spec-dev/roadmaps/2026-09-03-01-skill-ecosystem-absorption.md` 断言 `meta.status === "done"` 且所有子项目行 `status === "delivered"`、全文不含 `#8不自动结项`。

- [x] **步骤 2：确认有效红**

  运行：`(cd /tmp && node --test /Users/maverick/feature-dev/scripts/tests/status-entry.test.mjs /Users/maverick/feature-dev/scripts/tests/status-cli.test.mjs)`
  预期：因裸相对路径及 roadmap 仍为 `active`/`in-progress` 而失败。

- [x] **步骤 3：最小实现**

  - `scripts/tests/status-cli.test.mjs`、`status-collect.test.mjs`、`status-metrics.test.mjs`：将 `scope = path.resolve('.worktrees/status-overview-qa')` 改为 `path.join(realpathSync(os.tmpdir()), ...)`（必须经过 `realpathSync` 消除 macOS `/var` 与 Git `/private/var` 差异），将 `'scripts/status.mjs'` 改为基于 `fileURLToPath(import.meta.url)` 解析的绝对路径；`scripts/tests/status-entry.test.mjs` 的 `readFileSync` / `existsSync` 同样改为基于 `repoRoot` 的绝对路径。
  - `.spec-dev/roadmaps/2026-09-03-01-skill-ecosystem-absorption.md`：frontmatter `status: active` → `done`；第 29 行 `#8 p2-watchlist` 状态改为 `delivered`，范围列与第 125 行胶囊说明同步改为“AB-34 已随 `status-overview` 交付，其余 P2 观察项已随后续评估及 `ADR-0013` 工作流简化收束结项”。

- [x] **步骤 4：确认绿并跑快检**

  运行：`(cd /tmp && node --test "$OLDPWD"/scripts/tests/status-cli.test.mjs "$OLDPWD"/scripts/tests/status-collect.test.mjs "$OLDPWD"/scripts/tests/status-metrics.test.mjs "$OLDPWD"/scripts/tests/status-entry.test.mjs) && node scripts/check-plugin.mjs`
  预期：在 `/tmp` 下跨目录运行 4 个测试文件全部通过。

- [x] **步骤 5：提交**

  `git commit -m "chore(spec-dev): 隔离 status 测试临时目录并收口历史 roadmap"`

红转绿记录：先行红绿。红：非仓库根 cwd 下 `status-entry`/`status-cli`/`status-collect` 共 13 条断言失败（裸相对路径报错、含 `.worktrees/status-overview-qa` 写入、roadmap 仍为 `active`/`in-progress`）。绿：在 `/tmp` 下运行全部 4 份测试 33/33 通过，`check-plugin.mjs` 通过。

---

## 收尾交付时的本地清理步骤（P3-4，用户已确认无需备份直接删）

在任务 1～8 完成独立审查并合并回主工作区 `/Users/maverick/feature-dev`（`main` 分支）后，对主工作区执行以下精确清理并做最终核验：

1. **核对已跟踪文件基线**：记录 `git -C /Users/maverick/feature-dev ls-files .spec-dev`，执行 `git -C /Users/maverick/feature-dev clean -fdX .spec-dev` 清除被 `.gitignore` 命中的未入库临时原件（385 个非 `.DS_Store` 文件及 `.DS_Store`）。
2. **清理主工作区空壳目录**：定向删除空目录 `.spec-dev/2026-10-11-02-evals-harness`、`.spec-dev/2026-10-22-01-v9-upgrade`、`.spec-dev/2026-10-23-03-prompt-cleanup` ～ `.spec-dev/2026-10-23-08-acceptance-guidance-final`（共 8 个）及 `.worktrees/status-overview-qa`（若 `.worktrees` 变空一并移除空目录），复核 `git diff` 确认已跟踪文件零误伤。
3. **清理本地废弃分支、杂项 tag 与隐藏归档引用**：
   - `git branch -D sdlc simplify-workflow`
   - `git tag -d v0.0.1`
   - `git update-ref -d refs/spec-dev/archive/2026-10-11-02-evals-harness/source`
   - `git update-ref -d refs/spec-dev/archive/workflow-consistency/source`
4. **主仓终态核验**：在 `/Users/maverick/feature-dev` 运行 `node scripts/status.mjs`（确认退出码 `0` 且无 `missing` 诊断）、`npm test`、`node scripts/check-plugin.mjs`、`node scripts/validate-skills.mjs --size-only`、`node scripts/check-openai-sync.mjs`。

---

## 执行记录

- **工作区路径**：`/Users/maverick/feature-dev/.worktrees/plan/2026-12-10-01-claude-residue-cleanup`
- **分支**：`plan/2026-12-10-01-claude-residue-cleanup`（起点提交：`518fd3e67ae1d54566ff757380aeed1203b5052f`，依赖：纯 Node.js 零外部包依赖，已就绪）
- **偏差与任务外发现**：
  - 小偏差（T01）：计划摘要处写“4 条 `model-*` eval”，实际 3 份 `evals.json` 中共存在 5 条（计划 T01 文件清单已逐一列出全部 5 个 ID），已全部删除并核验 JSON 合法。
  - 小偏差（T02）：CRLF 测试夹具中因 Git `core.autocrlf` 需先在临时夹具设置 `core.autocrlf=false` 以确保真实写入 CRLF 字节并观测到有效红（`0 !== 2`）。
- **收尾审查记录（非独立审查）**：
  - 已尝试通过 `acp_delegate` 派发两路独立只读 `reviewer`（`del_mxjsdzbb_qe4m`、`del_mxjsdzbb_dbkz`），但宿主环境启动子进程失败（`Cannot find module '/Users/maverick/.pi/agent/install/releases/1.9.0/node_modules/.bin/pi'`），按 `executing-plans` 与 `reviewer-brief.md` 降级为主线程换视角全量复查（标注：**非独立审查**）。
  - 复查发现 2 项中严重性问题并已就地修复：
    1. `scripts/validate-skills.mjs:187-202`：`ensureSafeVenvDir(venvDir)` 在 `try`/`catch` 中抛出或 `venv` 创建失败时，临时 `staging` 目录未被回收；已用外层 `try/finally` 确保始终清理 `staging`。
    2. `scripts/doctor.mjs:11-15`：`--root` 缺参数值时静默回退默认路径而非报错；已补失败复现测试并修正为退出码 `2`。
  - 核查确认：全部 7 处既有测试断言修改均在「获批更新的既有测试断言」清单内，无未授权弱化；未触碰 `CHANGELOG.md`、五处版本号、`skills/visual-preview/scripts/vendor/` 及 `skills/anysearch/` 上游脚本/参考文档。
- **回归与交付记录**：
  - 询问门用户选择：全量回归 `npm test` + 代验全部清单项（A1–A5）+ 本地合并 `main` 并执行 P3-4 清理。
  - 首轮 `npm test` 捕获 `skill-size.test.mjs` 4 项回归：`validate-skills.mjs` 与 `validate-output.mjs` 的主模块入口守卫使用 `path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)`，在 macOS `/var` → `/private/var` 或软链调用下返回 `false`。已补 `validate-output.mjs` 软链复现测试并改用 `realpathSync` 比较修复；复跑 `npm test` 231/231 + `visual-path.test.sh` PASS。
- **独立复审补跑（`acp_delegate` `reviewer`，`runId: del_mxjuf73u_n50u`，exit 0）**：
  - 按用户要求重试后独立只读审查成功完成，共报告 1 高 / 4 中 / 4 低发现，逐条核实全部成立并已先写复现测试再完成修复：
    - **[H1]** `guardrail/check-spec-drift.mjs`：`--hook` 下 `files.length === 0`（含只读工具及全仓库外路径）立即退出 `0` 短路，避免合并冲突期未合并索引抛出 `GuardFailure` 阻断只读调用；
    - **[M1]** `guardrail/install.mjs`：pre-pass 同步将旧版 Claude `PreToolUse` `matcher: "Edit|Write|NotebookEdit"` 升级补齐 `MultiEdit`（混有自定义 hook 时分离分组），更新 `hook-protocol.test.mjs` 真实旧夹具；
    - **[M2]** `guardrail/migrate-to-spec-dev.mjs`：二阶段重写正则尾部改用 `(?:\/|(?![\w.-]))` 兼容反引号/括号/行尾无斜杠目录引用且不误伤兄弟前缀；
    - **[M3]** `scripts/check-plugin.mjs` & `scripts/check-openai-sync.mjs`：`--root` 拒绝 `--` 开头参数值，`check-plugin.mjs` 显式拒绝 `--root <非默认> --codex-validate`（退出码 `2`）；
    - **[M4]** `guardrail/session-context.mjs`：首次并发建 `stateDir` 遇 `EEXIST` 重新 `lstatSync` 校验而非退化跳过去重，`statusCount` 改用 `Object.hasOwn` 防止原型属性名绕过未知状态告警；
    - **[L1/L2/L3/L4]** 同步修复 `--worktree --warn-only` 读取 `event.cwd`、`repoRelative` 先规范化 `baseCwd` 软链、`check-openai-sync.mjs` `>+` 尾换行、`migrate-to-spec-dev.mjs` 拒绝软链 `.spec-dev` 目标根、`status-{cli,collect,metrics}.test.mjs` 直接 `mkdtempSync` 不在 `os.tmpdir()` 遗留固定目录。
