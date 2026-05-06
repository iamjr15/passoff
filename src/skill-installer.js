import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const MANAGED_MARKER = "passoff-managed";

function packageRoot() {
  return path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
}

function sourceSkillDir(root = packageRoot()) {
  return path.join(root, "skills", "passoff");
}

function destinationDirs(options = {}) {
  const home = options.home || os.homedir();
  return [
    {
      agent: "claude",
      dir:
        options.claudeSkillsDir ||
        process.env.PASSOFF_CLAUDE_SKILLS_DIR ||
        path.join(process.env.CLAUDE_HOME || path.join(home, ".claude"), "skills"),
    },
    {
      agent: "codex",
      dir:
        options.codexSkillsDir ||
        process.env.PASSOFF_CODEX_SKILLS_DIR ||
        path.join(home, ".agents", "skills"),
    },
  ];
}

function isManagedSkill(dir) {
  const skillPath = path.join(dir, "SKILL.md");
  if (!fs.existsSync(skillPath)) return false;
  const content = fs.readFileSync(skillPath, "utf8");
  return content.includes(MANAGED_MARKER);
}

function copyManagedSkill(sourceDir, targetDir, dryRun) {
  if (dryRun) return;
  fs.rmSync(targetDir, { recursive: true, force: true });
  fs.mkdirSync(path.dirname(targetDir), { recursive: true });
  fs.cpSync(sourceDir, targetDir, { recursive: true });
}

export function installSkills(options = {}) {
  const sourceDir = sourceSkillDir(options.packageRoot);
  if (!fs.existsSync(path.join(sourceDir, "SKILL.md"))) {
    throw new Error(`Bundled skill not found at ${sourceDir}`);
  }

  return destinationDirs(options).map(({ agent, dir }) => {
    const targetDir = path.join(dir, "passoff");
    const exists = fs.existsSync(targetDir);

    if (exists && !isManagedSkill(targetDir)) {
      return {
        agent,
        status: "skipped",
        path: targetDir,
        reason: "existing unmanaged skill",
      };
    }

    copyManagedSkill(sourceDir, targetDir, options.dryRun);
    return {
      agent,
      status: options.dryRun ? "would-install" : exists ? "updated" : "installed",
      path: targetDir,
    };
  });
}

export function formatInstallResults(results) {
  return results
    .map((result) => {
      const suffix = result.reason ? ` (${result.reason})` : "";
      return `${result.agent}: ${result.status} ${result.path}${suffix}`;
    })
    .join("\n");
}
