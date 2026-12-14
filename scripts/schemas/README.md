# 契约 Schemas

配合插件根 `scripts/validate-output.mjs` 对 JSON 文件做确定性校验。

## 用法

```bash
node "${CLAUDE_PLUGIN_ROOT}/scripts/validate-output.mjs" <schema-name> <json-file>
```

- `<schema-name>`：本目录下的文件名（不含 `.json`）
- 成功：stdout 输出 `{ok:true, schema, file}`，退出码 0
- 失败：stderr 输出 `{ok:false, schema, file, errors:[{path, expected, actual}]}`，退出码 1

> `${CLAUDE_PLUGIN_ROOT}` 指向插件安装根目录（插件根）；写法约定与未替换时的解析序列见 [插件根解析](../../skills/requirement-analysis/references/plugin-root.md)（唯一定义点）。

## Schema 子集范围

只实现 JSON Schema 的以下关键字（够用即可，不实现完整规范）：

| 关键字 | 适用类型 | 说明 |
|--------|----------|------|
| `type` | 所有 | `object` / `array` / `string` / `number` / `integer` / `boolean` |
| `required` | object | 必填字段名数组（仅校验自身属性） |
| `properties` | object | 子字段 schema（递归） |
| `items` | array | 数组元素 schema（递归） |
| `enum` | 所有 | 枚举值数组（对象键序无关） |
| `const` | 所有 | 深度语义相等（官方 AP schema 用它锁 `$schema` 规范标识） |
| `minimum` / `maximum` | number / integer | 数值范围 |
| `minItems` / `maxItems` | array | 数组长度范围 |
| `minLength` / `maxLength` | string | 字符串长度范围（`minLength: 1` 即禁止空串） |
| `pattern` | string | 正则匹配（ECMAScript 方言） |
| `additionalProperties` | object | `false` 禁止 properties 外的键；schema 对象则对未知键递归校验 |
| `if` / `then` / `else` | 所有 | 条件校验：`if` 子 schema 通过则应用 `then`，否则应用 `else` |
| `anyOf` | 所有 | 联合校验：至少匹配数组中的一个子 schema |
| `oneOf` | 所有 | 互斥联合校验：恰好匹配数组中的一个子 schema |

## 契约清单

| Schema | 用途 | 消费方 |
|--------|------|--------|
| `agent-plugin-1.0.0` | Agent Plugins 1.0.0 官方 manifest schema（上游 https://agent-plugins.org/schemas/1.0.0/plugin.schema.json 的 vendored 快照） | `scripts/check-plugin.mjs`（无条件校验根级 `plugin.json`）与 `node scripts/validate-output.mjs agent-plugin-1.0.0 plugin.json` |
| `antigravity-plugin-1.0.0` | Google Antigravity v1 官方 plugin manifest schema（上游 https://antigravity.google/schemas/v1/plugin.json 的原样 vendored 快照） | `scripts/check-plugin.mjs`（无条件校验 `.antigravity-plugin/plugin.json`）与 `node scripts/validate-output.mjs antigravity-plugin-1.0.0 .antigravity-plugin/plugin.json` |

## 新增 schema 的步骤

1. 在本目录创建 `<name>.json`，只使用上表关键字；
2. 顶层必须是 `{"type": "object", "required": [...], "properties": {...}}`；
3. 构造 1 个合法 + 若干非法样例，用 validate-output.mjs 跑通；
4. 在上方契约清单表中登记用途与消费方。
