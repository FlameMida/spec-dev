---
description: 诊断 spec-dev 健康态：平台、guardrail 安装、注入标记、SessionStart hook 挂载（含注入决策回放）、anysearch（双副本歧义与版本滞后）
---

运行 `node "${CLAUDE_PLUGIN_ROOT}/scripts/doctor.mjs"`（`${CLAUDE_PLUGIN_ROOT}` 未替换时按插件根解析序列推导——定义见 [插件根解析](../skills/requirement-analysis/references/plugin-root.md)）并把输出原样呈现给用户，对每个 ✗/hint 项逐条解释修复指引；用户要求机器可读输出时加 `--json`。

要点：

- 退出码 1 表示存在需修复项——引导用户按各节 hint 修复后复跑本命令验证。
- `hooks.declarative`、`hooks.codexDeclarative` 与 `hooks.agyDeclarative` 分别判定插件级 `hooks/hooks.json`、`hooks/codex-hooks.json`（ok / declared-empty / missing）与根级 `hooks.json`（ok / declared-empty / invalid / missing）的 SessionStart 声明：任一非 ok 说明对应宿主不会自动注入会话上下文，重装插件恢复；`hooks.injectionReplay` 是对 `guardrail/session-context.mjs --explain` 的重放（同输入同决策），其中 `skip` 及其 reason 解释了"为什么会话没有注入上下文"（非 git 仓库、无已跟踪 spec 等）。
- `anysearch.duplicates` 非空说明 `.claude/skills`、`.codex/skills`、`.agents/skills`、`.pi/agent/skills`、`.gemini/config/skills`、`.gemini/antigravity-cli/skills` 或 `.gemini/skills` 存在插件内嵌版之外的独立副本，会造成 skill 选择歧义——向用户说明取舍；`anysearch.lag` 三态判定内嵌版与上游的版本关系（up-to-date / lagging / unknown——unknown 通常是离线或检查超时，不算健康问题）：lagging 时普通用户请重装/更新插件，插件仓维护者在插件根按 hint 运行 `node scripts/update-vendored-skill.mjs --skill anysearch` 同步。
- 浏览器操作使用 ego-lite 与官方 `ego-browser` skill；先执行 `ego-browser skill` 读取当前指南，接入说明见 `skills/acceptance-qa/references/browser-setup.md`（本命令不检测浏览器连接）。
