#!/usr/bin/env node
// Shared runtime selection; Git omits the portable manifest for Codex hook support.
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

function getEnvCaseInsensitive(env, name) {
  if (!env || typeof env !== "object") return undefined;
  const target = name.toLowerCase();
  for (const [key, value] of Object.entries(env)) {
    if (key.toLowerCase() === target) return value;
  }
  return undefined;
}

function stripGitEnv(env) {
  return Object.fromEntries(Object.entries(env || {}).filter(([key]) => !/^GIT_/i.test(key)));
}

function findInPath(env, filename) {
  const rawPath = getEnvCaseInsensitive(env, "PATH") || "";
  for (const rawEntry of rawPath.split(path.delimiter)) {
    const dir = rawEntry.trim().replace(/^"(.*)"$/, "$1");
    if (!dir) continue;
    const candidate = path.join(dir, filename);
    try {
      if (existsSync(candidate) && statSync(candidate).isFile()) {
        return path.resolve(candidate);
      }
    } catch {
      // ignore unreadable entry
    }
  }
  return null;
}

function createEnoent(toolName) {
  const error = new Error(`spawn ${toolName} ENOENT`);
  error.code = "ENOENT";
  error.path = toolName;
  return error;
}

export function resolveWindowsNpm(env, npmArgs = []) {
  const npmCmd = findInPath(env, "npm.cmd");
  if (!npmCmd) throw createEnoent("npm");

  const candidateDirs = [path.dirname(npmCmd)];
  try {
    const realDir = path.dirname(realpathSync(npmCmd));
    if (!candidateDirs.includes(realDir)) candidateDirs.push(realDir);
  } catch {
    // keep original dir only
  }
  for (const dir of candidateDirs) {
    const siblingNpmCli = path.join(dir, "node_modules", "npm", "bin", "npm-cli.js");
    if (existsSync(siblingNpmCli)) {
      return {
        command: process.execPath,
        args: [siblingNpmCli, ...npmArgs],
        mode: "node-cli",
        windowsVerbatimArguments: false,
        envOverrides: {},
      };
    }
  }

  const allValues = [npmCmd, ...npmArgs.map(String)];
  for (const value of allValues) {
    if (/["\r\n\0]/.test(value)) {
      throw new Error(`Unsafe argument character for Windows cmd fallback: ${JSON.stringify(value)}`);
    }
  }

  const comspec = getEnvCaseInsensitive(env, "ComSpec") || "cmd.exe";
  const envOverrides = { __SPEC_DEV_NPM_CMD: npmCmd };
  const cmdParts = ['"%__SPEC_DEV_NPM_CMD%"'];
  npmArgs.forEach((arg, index) => {
    const key = `__SPEC_DEV_NPM_ARG_${index}`;
    envOverrides[key] = String(arg);
    cmdParts.push(`"%${key}%"`);
  });

  return {
    command: comspec,
    args: ["/d", "/s", "/c", `"${cmdParts.join(" ")}"`],
    mode: "cmd-fallback",
    windowsVerbatimArguments: true,
    envOverrides,
  };
}

export function resolveWindowsTar(env) {
  const tarExe = findInPath(env, "tar.exe");
  if (!tarExe) throw createEnoent("tar");
  return tarExe;
}

export function buildDistribution(
  output,
  { format = "portable", env = process.env, tempDir = os.tmpdir(), spawnImpl = spawnSync } = {},
) {
  if (!["portable", "git"].includes(format)) throw new Error(`Unsupported distribution format: ${format}`);
  const destination = path.resolve(output);
  if (destination === repoRoot || destination.startsWith(`${repoRoot}${path.sep}`)) {
    throw new Error("Distribution output must be outside the source checkout.");
  }
  if (existsSync(destination)) throw new Error(`Output already exists: ${destination}`);

  const cleanEnv = stripGitEnv(env);
  const temporary = mkdtempSync(path.join(tempDir, "spec-dev-pack-"));
  let created = false;
  try {
    const npmArgs = ["pack", "--ignore-scripts", "--json", "--pack-destination", temporary];
    let npmOut;
    if (process.platform === "win32") {
      const resolved = resolveWindowsNpm(cleanEnv, npmArgs);
      npmOut = run(resolved.command, resolved.args, {
        cwd: repoRoot,
        env: { ...cleanEnv, ...resolved.envOverrides },
        windowsVerbatimArguments: resolved.windowsVerbatimArguments,
        spawnImpl,
      });
    } else {
      npmOut = run("npm", npmArgs, { cwd: repoRoot, env: cleanEnv, spawnImpl });
    }

    const [pack] = JSON.parse(npmOut);
    const leaked = pack.files.find(({ path: name }) => name.split("/").includes(".spec-dev"));
    if (leaked) throw new Error(`Repository spec leaked into distribution: ${leaked.path}`);

    mkdirSync(destination, { recursive: true });
    created = true;
    const tarCmd = process.platform === "win32" ? resolveWindowsTar(cleanEnv) : "tar";
    // Extract via stdin with cwd=destination so tar argv stays pure ASCII (avoids Windows bsdtar ANSI code-page corruption on Unicode -C paths and GNU tar drive-letter colon parsing).
    const archiveBuffer = readFileSync(path.join(temporary, pack.filename));
    run(tarCmd, ["-xzf", "-", "--strip-components=1"], {
      cwd: destination,
      env: cleanEnv,
      input: archiveBuffer,
      spawnImpl,
    });
    // Codex 0.164.0 unconditionally skips hooks for Agent Plugins packages.
    // Keep plugin.json in portable archives/npm; Git consumers use host manifests.
    if (format === "git") rmSync(path.join(destination, "plugin.json"));

    // The source catalogs redirect existing installs to dist. Inside a filtered
    // distribution, both catalogs resolve locally, including offline validation.
    for (const [name, source] of [
      [".claude-plugin/marketplace.json", "./"],
      [".agents/plugins/marketplace.json", { source: "local", path: "./" }],
    ]) {
      const file = path.join(destination, name);
      const marketplace = JSON.parse(readFileSync(file, "utf8"));
      const plugin = marketplace.plugins.find((entry) => entry.name === "spec-dev");
      if (!plugin) throw new Error(`Missing spec-dev entry: ${name}`);
      plugin.source = source;
      writeFileSync(file, `${JSON.stringify(marketplace, null, 2)}\n`);
    }
    return destination;
  } catch (error) {
    if (created) rmSync(destination, { recursive: true, force: true });
    throw error;
  } finally {
    rmSync(temporary, { recursive: true, force: true });
  }
}

function run(command, args, { cwd, env, input, windowsVerbatimArguments, spawnImpl }) {
  const options = {
    cwd,
    encoding: "utf8",
    maxBuffer: 16 * 1024 * 1024,
    env,
  };
  if (input !== undefined) {
    options.input = input;
  }
  if (windowsVerbatimArguments !== undefined) {
    options.windowsVerbatimArguments = windowsVerbatimArguments;
  }
  const result = spawnImpl(command, args, options);
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`${command} failed:\n${result.stderr || result.stdout}`);
  return result.stdout;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  if (args[0] !== "--output" || ![2, 4].includes(args.length) || (args.length === 4 && args[2] !== "--format")) {
    console.error("Usage: node scripts/build-distribution.mjs --output <new-directory-outside-checkout> [--format portable|git]");
    process.exitCode = 1;
  } else {
    try {
      console.log(buildDistribution(args[1], { format: args[3] || "portable" }));
    } catch (error) {
      console.error(error.message);
      process.exitCode = 1;
    }
  }
}
