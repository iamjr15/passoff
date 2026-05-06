import fs from "node:fs";
import path from "node:path";
import { DEFAULT_LIMITS, TRANSFER_DIR } from "./constants.js";
import { ensureDir } from "./fs-utils.js";
import { collectGitState, collectPlanFiles } from "./git.js";
import { redact } from "./redact.js";

function fence(value) {
  return `\`\`\`\n${redact(value || "(empty)")}\n\`\`\``;
}

function messageBlock(messages) {
  if (!messages.length) return "_No recent transcript messages found._";
  return messages
    .map((message) => `- ${message.role}${message.timestamp ? ` at ${message.timestamp}` : ""}: ${message.text}`)
    .join("\n");
}

function toolBlock(tools) {
  if (!tools.length) return "_No recent tool calls found._";
  return tools.map((tool) => `- ${tool.name}: ${tool.input}`).join("\n");
}

function listBlock(values) {
  const items = (values || []).filter(Boolean);
  if (!items.length) return "- (none)";
  return items.map((value) => `- ${value}`).join("\n");
}

function planFilesBlock(planFiles) {
  if (!planFiles.length) return "_No AGENTS, CLAUDE, plans, or tasks markdown files found._";
  return planFiles
    .map((file) => `### ${file.path}\n\n${fence(file.content)}`)
    .join("\n\n");
}

export function renderTransfer({ sourceSession, targetAgent, gitState, planFiles, generatedAt = new Date() }) {
  return `# Passoff

Generated: ${generatedAt.toISOString()}
Target agent: ${targetAgent || "none"}

## Source Session

- Agent: ${sourceSession.agent}
- Session: ${sourceSession.agent}:${sourceSession.sessionId || sourceSession.shortId}
- Transcript: ${sourceSession.filePath}
- Original cwd: ${sourceSession.cwd || "(unknown)"}
- Branch from transcript: ${sourceSession.branch || "(unknown)"}
- Last active: ${sourceSession.lastActive.toISOString()}
- Display title: ${sourceSession.title}
- Inferred user title: ${sourceSession.inferredTitle || "(none)"}
- Custom title: ${sourceSession.customTitle || "(none)"}
- Agent name: ${sourceSession.agentName || "(none)"}
- Team name: ${sourceSession.teamName || "(none)"}
- Slug: ${sourceSession.slug || "(none)"}
- Last prompt: ${sourceSession.lastPrompt || "(none)"}
- Away summary: ${sourceSession.awaySummary || "(none)"}
- Session score: ${sourceSession.score || 0}${sourceSession.isStub ? " (stub)" : ""}
- Transcript size: ${sourceSession.fileSizeBytes || 0} bytes

### Aliases

${listBlock(sourceSession.aliases)}

### Observed CWDs

${listBlock(sourceSession.cwdHistory)}

## Resume Instructions

1. Read this transfer file before making edits.
2. Run \`git status --short --branch\` in the repo and preserve user changes.
3. Reconstruct the active plan from the transcript notes, plan files, and current diff.
4. Continue the work in this repo; do not assume the source agent is still available.

## Recent Transcript Messages

${messageBlock(sourceSession.messages)}

## Recent Tool Activity

${toolBlock(sourceSession.tools)}

## Repository State

- Repo: ${gitState.repoPath}
- Branch: ${gitState.branch || "(unknown)"}
- Commit: ${gitState.commit || "(unknown)"}

### Git Status

${fence(gitState.status)}

### Diff Stat

${fence(gitState.diffStat)}

### Diff Excerpt

${fence(gitState.diff)}

## Plan And Instruction Files

${planFilesBlock(planFiles)}
`;
}

export function writeTransfer({
  repoPath,
  sourceSession,
  targetAgent,
  limits = DEFAULT_LIMITS,
  writeCurrent = true,
  writeLatest = true,
}) {
  const gitState = collectGitState(repoPath, limits.diffChars);
  const planFiles = collectPlanFiles(repoPath, limits.fileExcerptChars);
  const generatedAt = new Date();
  const markdown = renderTransfer({ sourceSession, targetAgent, gitState, planFiles, generatedAt });
  const outputDir = path.join(repoPath, TRANSFER_DIR);
  const sessionDir = path.join(outputDir, "sessions");
  ensureDir(sessionDir);

  const currentPath = path.join(outputDir, "current.md");
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const sessionPath = path.join(sessionDir, `${sourceSession.agent}-${sourceSession.shortId}-${stamp}.md`);
  if (writeCurrent) fs.writeFileSync(currentPath, markdown);
  fs.writeFileSync(sessionPath, markdown);

  const metadata = {
    generatedAt: generatedAt.toISOString(),
    targetAgent,
    currentPath: writeCurrent ? currentPath : null,
    sessionPath,
    source: {
      agent: sourceSession.agent,
      sessionId: sourceSession.sessionId,
      shortId: sourceSession.shortId,
      cwd: sourceSession.cwd,
      cwdHistory: sourceSession.cwdHistory,
      filePath: sourceSession.filePath,
      fileSizeBytes: sourceSession.fileSizeBytes,
      lastActive: sourceSession.lastActive.toISOString(),
      title: sourceSession.title,
      inferredTitle: sourceSession.inferredTitle,
      customTitle: sourceSession.customTitle,
      agentName: sourceSession.agentName,
      teamName: sourceSession.teamName,
      slug: sourceSession.slug,
      lastPrompt: sourceSession.lastPrompt,
      awaySummary: sourceSession.awaySummary,
      aliases: sourceSession.aliases,
      score: sourceSession.score,
      isStub: sourceSession.isStub,
    },
    repo: {
      path: repoPath,
      branch: gitState.branch,
      commit: gitState.commit,
    },
  };
  if (writeLatest) fs.writeFileSync(path.join(outputDir, "latest.json"), `${JSON.stringify(metadata, null, 2)}\n`);
  return { currentPath, sessionPath, metadata, markdown };
}
