import { spawnSync } from "node:child_process";

export function buildLaunch(targetAgent, repoPath) {
  const prompt =
    "Continue from .passoff/current.md. Read it first, inspect git status, restate the active plan, then continue the work.";

  if (targetAgent === "codex") {
    return {
      command: "codex",
      args: ["-C", repoPath, prompt],
      display: `codex -C ${JSON.stringify(repoPath)} ${JSON.stringify(prompt)}`,
    };
  }

  if (targetAgent === "claude") {
    return {
      command: "claude",
      args: [prompt],
      cwd: repoPath,
      display: `claude ${JSON.stringify(prompt)}`,
    };
  }

  return null;
}

export function launchTarget(launch) {
  const result = spawnSync(launch.command, launch.args, {
    cwd: launch.cwd,
    stdio: "inherit",
  });
  return result.status ?? 1;
}
