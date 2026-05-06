import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

function runGit(args, cwd, maxBuffer = 1024 * 1024 * 8) {
  try {
    return execFileSync("git", args, {
      cwd,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
      maxBuffer,
    }).trim();
  } catch {
    return "";
  }
}

export function resolveRepo(startDir) {
  const cwd = path.resolve(startDir || process.cwd());
  const root = runGit(["rev-parse", "--show-toplevel"], cwd);
  return root || cwd;
}

export function collectGitState(repoPath, diffLimit) {
  const diff = runGit(["diff", "--find-renames"], repoPath, 1024 * 1024 * 32);
  const truncatedDiff =
    diffLimit && diff.length > diffLimit
      ? `${diff.slice(0, diffLimit)}\n\n[truncated: ${diff.length - diffLimit} chars omitted]`
      : diff;

  return {
    repoPath,
    branch: runGit(["branch", "--show-current"], repoPath),
    commit: runGit(["rev-parse", "--short", "HEAD"], repoPath),
    status: runGit(["status", "--short", "--branch"], repoPath),
    diffStat: runGit(["diff", "--stat"], repoPath),
    diff: truncatedDiff,
  };
}

export function collectPlanFiles(repoPath, maxChars) {
  const candidates = [
    "AGENTS.md",
    "CLAUDE.md",
    "README.md",
    "plans",
    "tasks",
  ];
  const files = [];

  for (const candidate of candidates) {
    const fullPath = path.join(repoPath, candidate);
    if (!fs.existsSync(fullPath)) continue;
    const stat = fs.statSync(fullPath);
    if (stat.isFile()) {
      files.push(fullPath);
      continue;
    }
    if (stat.isDirectory()) {
      for (const entry of fs.readdirSync(fullPath, { withFileTypes: true })) {
        if (entry.isFile() && entry.name.endsWith(".md")) {
          files.push(path.join(fullPath, entry.name));
        }
      }
    }
  }

  return files.slice(0, 20).map((filePath) => ({
    path: path.relative(repoPath, filePath),
    content: fs.readFileSync(filePath, "utf8").slice(0, maxChars),
  }));
}
