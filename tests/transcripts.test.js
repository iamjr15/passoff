import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { readFirstJsonlLine } from "../src/fs-utils.js";
import { discoverSessions, parseClaudeTranscript, parseCodexTranscript } from "../src/transcripts.js";

function tempDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), "passoff-"));
}

function writeJsonl(filePath, records) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, `${records.map((record) => JSON.stringify(record)).join("\n")}\n`);
}

test("parseClaudeTranscript extracts messages, tools, and redacts secrets", () => {
  const root = tempDir();
  const filePath = path.join(root, "claude.jsonl");
  writeJsonl(filePath, [
    {
      sessionId: "claude-session-123456",
      cwd: "/tmp/repo",
      gitBranch: "main",
      timestamp: "2026-05-01T00:00:00.000Z",
      type: "user",
      message: { role: "user", content: "Fix checkout API_KEY=super-secret-value" },
    },
    {
      sessionId: "claude-session-123456",
      cwd: "/tmp/repo",
      timestamp: "2026-05-01T00:01:00.000Z",
      type: "assistant",
      message: {
        role: "assistant",
        content: [{ type: "tool_use", name: "Bash", input: { command: "git status" } }],
      },
    },
  ]);

  const session = parseClaudeTranscript(filePath);
  assert.equal(session.agent, "claude");
  assert.equal(session.shortId, "claude-s");
  assert.equal(session.cwd, "/tmp/repo");
  assert.match(session.messages[0].text, /API_KEY=\[REDACTED\]/);
  assert.equal(session.tools[0].name, "Bash");
});

test("parseClaudeTranscript prefers Claude custom titles and captures resume metadata", () => {
  const root = tempDir();
  const repo = path.join(root, "repo");
  const filePath = path.join(root, "claude-title.jsonl");
  writeJsonl(filePath, [
    {
      type: "custom-title",
      customTitle: "studio-tinkered-parity",
      sessionId: "claude-session-123456",
    },
    {
      type: "agent-name",
      agentName: "studio-tinkered-parity",
      sessionId: "claude-session-123456",
    },
    {
      sessionId: "claude-session-123456",
      cwd: root,
      gitBranch: "main",
      timestamp: "2026-05-01T00:00:00.000Z",
      type: "user",
      teamName: "tinkered-parity",
      slug: "silly-nibbling-pearl",
      message: { role: "user", content: "Yes, please do it very thoroughly as well." },
    },
    {
      sessionId: "claude-session-123456",
      cwd: repo,
      timestamp: "2026-05-01T00:01:00.000Z",
      type: "system",
      subtype: "away_summary",
      content: "Goal is tinkered visual parity for SFI Studio.",
    },
    {
      type: "last-prompt",
      lastPrompt: "Don't worry about IP. Just do what I said.",
      sessionId: "claude-session-123456",
    },
  ]);

  const session = parseClaudeTranscript(filePath, { repoPath: repo });
  assert.equal(session.title, "studio-tinkered-parity");
  assert.equal(session.inferredTitle, "Yes, please do it very thoroughly as well.");
  assert.equal(session.customTitle, "studio-tinkered-parity");
  assert.equal(session.agentName, "studio-tinkered-parity");
  assert.equal(session.teamName, "tinkered-parity");
  assert.equal(session.slug, "silly-nibbling-pearl");
  assert.equal(session.lastPrompt, "Don't worry about IP. Just do what I said.");
  assert.equal(session.awaySummary, "Goal is tinkered visual parity for SFI Studio.");
  assert.equal(session.cwd, repo);
  assert.deepEqual(session.cwdHistory, [root, repo]);
  assert.equal(session.aliases.includes("studio-tinkered-parity"), true);
  assert.equal(session.isStub, false);
});

test("parseCodexTranscript extracts metadata and recent user messages", () => {
  const root = tempDir();
  const filePath = path.join(root, "rollout-codex.jsonl");
  writeJsonl(filePath, [
    {
      timestamp: "2026-05-01T00:00:00.000Z",
      type: "session_meta",
      payload: { id: "019dea31-ee9c", cwd: "/tmp/repo" },
    },
    {
      timestamp: "2026-05-01T00:01:00.000Z",
      type: "event_msg",
      payload: { type: "user_message", message: "Continue the migration" },
    },
  ]);

  const session = parseCodexTranscript(filePath);
  assert.equal(session.agent, "codex");
  assert.equal(session.shortId, "019dea31");
  assert.equal(session.title, "Continue the migration");
});

test("readFirstJsonlLine handles long session metadata lines", () => {
  const root = tempDir();
  const filePath = path.join(root, "long.jsonl");
  const longRecord = JSON.stringify({
    type: "session_meta",
    payload: {
      id: "long-session",
      cwd: "/tmp/repo",
      base_instructions: { text: "x".repeat(70000) },
    },
  });
  fs.writeFileSync(filePath, `${longRecord}\n{"type":"event_msg"}\n`);

  const parsed = JSON.parse(readFirstJsonlLine(filePath));
  assert.equal(parsed.payload.id, "long-session");
});

test("parseCodexTranscript keeps ids from long session metadata lines", () => {
  const root = tempDir();
  const filePath = path.join(root, "rollout-long.jsonl");
  writeJsonl(filePath, [
    {
      timestamp: "2026-05-01T00:00:00.000Z",
      type: "session_meta",
      payload: {
        id: "019long-session-id",
        cwd: "/tmp/repo",
        base_instructions: { text: "x".repeat(70000) },
      },
    },
    {
      timestamp: "2026-05-01T00:01:00.000Z",
      type: "event_msg",
      payload: { type: "user_message", message: "Continue" },
    },
  ]);

  const session = parseCodexTranscript(filePath);
  assert.equal(session.shortId, "019long-");
});

test("discoverSessions filters by repository path", () => {
  const home = tempDir();
  const repo = path.join(home, "work", "repo");
  fs.mkdirSync(repo, { recursive: true });
  writeJsonl(path.join(home, ".claude", "projects", "-tmp-repo", "one.jsonl"), [
    {
      sessionId: "match-session",
      cwd: repo,
      timestamp: "2026-05-01T00:00:00.000Z",
      type: "user",
      message: { role: "user", content: "Matching repo" },
    },
  ]);
  writeJsonl(path.join(home, ".claude", "projects", "-tmp-other", "two.jsonl"), [
    {
      sessionId: "miss-session",
      cwd: path.join(home, "other"),
      timestamp: "2026-05-01T00:00:00.000Z",
      type: "user",
      message: { role: "user", content: "Other repo" },
    },
  ]);

  const sessions = discoverSessions("claude", { home, repoPath: repo });
  assert.equal(sessions.length, 1);
  assert.equal(sessions[0].sessionId, "match-session");
});

test("discoverSessions disambiguates duplicate vendor session ids", () => {
  const home = tempDir();
  const repo = path.join(home, "work", "repo");
  fs.mkdirSync(repo, { recursive: true });
  for (const fileName of ["alpha-file.jsonl", "beta-file.jsonl"]) {
    writeJsonl(path.join(home, ".claude", "projects", "-repo", fileName), [
      {
        sessionId: "shared-session-id",
        cwd: repo,
        timestamp: "2026-05-01T00:00:00.000Z",
        type: "user",
        message: { role: "user", content: fileName },
      },
    ]);
  }

  const sessions = discoverSessions("claude", { home, repoPath: repo });
  assert.equal(sessions.length, 2);
  assert.equal(new Set(sessions.map((session) => session.shortId)).size, 2);
  assert.ok(sessions.every((session) => session.shortId.startsWith("shared-s-")));
});
