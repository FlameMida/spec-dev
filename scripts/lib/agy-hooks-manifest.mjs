import { existsSync, lstatSync, readFileSync } from "node:fs";
import path from "node:path";

const SESSION_SCRIPT_REL = "guardrail/session-context.mjs";

export function inspectAntigravityHooksManifest(repoRoot) {
  const file = path.join(repoRoot, "hooks.json");
  if (!existsSync(file)) {
    return { status: "missing", errors: ["hooks.json is missing at plugin root"] };
  }

  let data;
  try {
    data = JSON.parse(readFileSync(file, "utf8"));
  } catch (error) {
    return {
      status: "invalid",
      errors: [`hooks.json is not valid JSON: ${error instanceof Error ? error.message : String(error)}`],
    };
  }

  if (!data || typeof data !== "object" || Array.isArray(data)) {
    return { status: "invalid", errors: ["hooks.json top-level value must be a JSON object"] };
  }

  const group = data["spec-dev-session"];
  if (!group || typeof group !== "object" || Array.isArray(group)) {
    return { status: "invalid", errors: ['hooks.json must declare a "spec-dev-session" hook group object'] };
  }

  const errors = [];
  if (group.enabled === false) {
    errors.push('hooks.json group "spec-dev-session" must not have enabled: false');
  }

  if (group.SessionStart === undefined || (Array.isArray(group.SessionStart) && group.SessionStart.length === 0)) {
    return {
      status: errors.length > 0 ? "invalid" : "declared-empty",
      errors: [...errors, 'hooks.json group "spec-dev-session" has missing or empty SessionStart array'],
    };
  }

  if (!Array.isArray(group.SessionStart)) {
    return {
      status: "invalid",
      errors: [...errors, 'hooks.json "spec-dev-session.SessionStart" must be a flat array'],
    };
  }

  if (group.SessionStart.length !== 1) {
    errors.push(`hooks.json "spec-dev-session.SessionStart" must contain exactly 1 handler, got ${group.SessionStart.length}`);
  }

  const handler = group.SessionStart[0];
  if (!handler || typeof handler !== "object" || Array.isArray(handler)) {
    errors.push('hooks.json "spec-dev-session.SessionStart[0]" must be a handler object');
  } else {
    if (Object.hasOwn(handler, "hooks")) {
      errors.push('hooks.json "spec-dev-session.SessionStart[0]" must be a flat handler (nested "hooks" group is not allowed)');
    }
    if (handler.type !== undefined && handler.type !== "command") {
      errors.push(`hooks.json "spec-dev-session.SessionStart[0].type" must be "command", got ${JSON.stringify(handler.type)}`);
    }
    if (typeof handler.command !== "string" || handler.command.trim().length === 0) {
      errors.push('hooks.json "spec-dev-session.SessionStart[0].command" must be a non-empty string');
    } else {
      const cmd = handler.command.trim();
      if (!/(?:^|\s)["']?\.\/guardrail\/session-context\.mjs["']?(?:\s|$)/.test(cmd)) {
        errors.push(`hooks.json SessionStart command must invoke ./guardrail/session-context.mjs, got ${JSON.stringify(cmd)}`);
      }
      if (!/(?:^|\s)--host\s+antigravity(?:\s|$)/.test(cmd)) {
        errors.push(`hooks.json SessionStart command must pass --host antigravity, got ${JSON.stringify(cmd)}`);
      }
    }
  }

  const targetScript = path.join(repoRoot, SESSION_SCRIPT_REL);
  let targetIsFile = false;
  try {
    targetIsFile = lstatSync(targetScript).isFile();
  } catch {
    targetIsFile = false;
  }
  if (!targetIsFile) {
    errors.push(`hooks.json target script missing: ${SESSION_SCRIPT_REL}`);
  }

  if (errors.length > 0) {
    return { status: "invalid", errors };
  }
  return { status: "ok", errors: [] };
}
