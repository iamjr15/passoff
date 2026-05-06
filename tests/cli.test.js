import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { normalizeInvocation } from "../src/cli.js";

const projectRoot = path.resolve(import.meta.dirname, "..");
const binPath = path.join(projectRoot, "bin", "passoff.js");

function tempDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), "passoff-"));
}

function runGit(args, cwd) {
  return execFileSync("git", args, { cwd, encoding: "utf8" }).trim();
}

function writeJsonl(filePath, records) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, `${records.map((record) => JSON.stringify(record)).join("\n")}\n`);
}

function makeRepo() {
  const repo = path.join(tempDir(), "repo");
  fs.mkdirSync(repo, { recursive: true });
  runGit(["init", "-b", "main"], repo);
  fs.writeFileSync(path.join(repo, "README.md"), "# Demo\n");
  runGit(["add", "README.md"], repo);
  runGit(["-c", "user.name=Test", "-c", "user.email=test@example.com", "commit", "-m", "init"], repo);
  fs.writeFileSync(path.join(repo, "README.md"), "# Demo\n\nChanged\n");
  fs.mkdirSync(path.join(repo, "plans"));
  fs.writeFileSync(path.join(repo, "plans", "todo.md"), "- Continue carefully\n");
  return repo;
}

test("normalizeInvocation maps explicit transfer commands", () => {
  const toCodex = normalizeInvocation(["node", "passoff", "codex", "2"]);
  assert.equal(toCodex.target, "codex");
  assert.equal(toCodex.selector, "2");
  assert.equal(toCodex.options.from, null);

  const toClaude = normalizeInvocation(["node", "passoff", "claude", "1"]);
  assert.equal(toClaude.target, "claude");
  assert.equal(toClaude.selector, "1");
  assert.equal(toClaude.options.from, null);
});

test("normalizeInvocation validates scan limits", () => {
  assert.throws(
    () => normalizeInvocation(["node", "passoff", "ls", "--scan-limit", "0"]),
    /positive integer/,
  );
});

test("normalizeInvocation rejects malformed options", () => {
  assert.throws(
    () => normalizeInvocation(["node", "passoff", "ls", "--from", "gemini"]),
    /--from must be one of/,
  );
  assert.throws(
    () => normalizeInvocation(["node", "passoff", "ls", "--repo"]),
    /--repo requires a value/,
  );
  assert.throws(
    () => normalizeInvocation(["node", "passoff", "ls", "--wat"]),
    /Unknown option/,
  );
});

test("normalizeInvocation maps install-skills command", () => {
  const invocation = normalizeInvocation(["node", "passoff", "install-skills", "--dry-run"]);
  assert.equal(invocation.command, "install-skills");
  assert.equal(invocation.options.dryRun, true);
});

test("normalizeInvocation maps find and inspect commands", () => {
  const find = normalizeInvocation(["node", "passoff", "find", "studio-tinkered-parity", "--json"]);
  assert.equal(find.command, "find");
  assert.equal(find.selector, "studio-tinkered-parity");
  assert.equal(find.options.json, true);

  const inspect = normalizeInvocation(["node", "passoff", "inspect", "studio", "tinkered"]);
  assert.equal(inspect.command, "inspect");
  assert.equal(inspect.selector, "studio tinkered");
});

test("CLI dry-run writes a transfer and prints target command", () => {
  const home = tempDir();
  const repo = makeRepo();
  writeJsonl(path.join(home, ".claude", "projects", "-demo", "claude-one.jsonl"), [
    {
      sessionId: "claude-one-session",
      cwd: repo,
      gitBranch: "main",
      timestamp: "2026-05-01T00:00:00.000Z",
      type: "user",
      message: { role: "user", content: "Build the portable passoff CLI" },
    },
    {
      sessionId: "claude-one-session",
      cwd: repo,
      timestamp: "2026-05-01T00:02:00.000Z",
      type: "assistant",
      message: { role: "assistant", content: "I will inspect the repo and continue." },
    },
  ]);

  const output = execFileSync(
    process.execPath,
    [binPath, "codex", "--latest", "--from", "claude", "--repo", repo, "--home", home, "--dry-run"],
    { cwd: repo, encoding: "utf8" },
  );

  const transferPath = path.join(repo, ".passoff", "current.md");
  assert.match(output, /Wrote .*current\.md/);
  assert.match(output, /Would run: codex/);
  assert.equal(fs.existsSync(transferPath), true);
  const transfer = fs.readFileSync(transferPath, "utf8");
  const latest = JSON.parse(fs.readFileSync(path.join(repo, ".passoff", "latest.json"), "utf8"));
  assert.match(transfer, /Build the portable passoff CLI/);
  assert.match(transfer, /Git Status/);
  assert.match(transfer, /plans\/todo\.md/);
  assert.equal(transfer.includes(`Generated: ${latest.generatedAt}`), true);
});

test("CLI resolves custom title queries and ignores newer stubs when transferring", () => {
  const home = tempDir();
  const repo = makeRepo();
  const parent = path.dirname(repo);
  writeJsonl(path.join(home, ".claude", "projects", "-demo", "stub.jsonl"), [
    {
      type: "custom-title",
      customTitle: "studio-tinkered-parity",
      sessionId: "stub-session",
    },
    {
      sessionId: "stub-session",
      cwd: parent,
      timestamp: "2026-05-04T00:00:00.000Z",
      type: "user",
      message: { role: "user", content: "<local-command-caveat>clear</local-command-caveat>" },
    },
  ]);
  writeJsonl(path.join(home, ".claude", "projects", "-demo", "real.jsonl"), [
    {
      type: "custom-title",
      customTitle: "studio-tinkered-parity",
      sessionId: "real-session",
    },
    {
      type: "agent-name",
      agentName: "studio-tinkered-parity",
      sessionId: "real-session",
    },
    {
      sessionId: "real-session",
      cwd: parent,
      gitBranch: "main",
      timestamp: "2026-05-03T00:00:00.000Z",
      type: "user",
      teamName: "tinkered-parity",
      message: { role: "user", content: "Yes, please do it very thoroughly as well." },
    },
    {
      sessionId: "real-session",
      cwd: repo,
      timestamp: "2026-05-03T00:01:00.000Z",
      type: "assistant",
      message: {
        role: "assistant",
        content: [{ type: "tool_use", name: "Bash", input: { command: "npm test" } }],
      },
    },
    {
      sessionId: "real-session",
      cwd: repo,
      timestamp: "2026-05-03T00:02:00.000Z",
      type: "system",
      subtype: "away_summary",
      content: "Goal is tinkered visual parity for SFI Studio.",
    },
  ]);

  const findOutput = execFileSync(
    process.execPath,
    [binPath, "find", "studio-tinkered-parity", "--from", "claude", "--repo", repo, "--home", home, "--json"],
    { cwd: repo, encoding: "utf8" },
  );
  const matches = JSON.parse(findOutput);
  assert.equal(matches[0].session.sessionId, "real-session");
  assert.equal(matches[0].session.title, "studio-tinkered-parity");

  const output = execFileSync(
    process.execPath,
    [binPath, "codex", "studio-tinkered-parity", "--from", "claude", "--repo", repo, "--home", home, "--no-launch"],
    { cwd: repo, encoding: "utf8" },
  );

  const transfer = fs.readFileSync(path.join(repo, ".passoff", "current.md"), "utf8");
  assert.match(output, /Wrote .*current\.md/);
  assert.match(transfer, /Session: claude:real-session/);
  assert.match(transfer, /Display title: studio-tinkered-parity/);
  assert.match(transfer, /Custom title: studio-tinkered-parity/);
  assert.match(transfer, /Away summary: Goal is tinkered visual parity/);
});

test("CLI save --all snapshots several sessions without launching", () => {
  const home = tempDir();
  const repo = makeRepo();
  for (const id of ["first-session", "second-session"]) {
    writeJsonl(path.join(home, ".claude", "projects", "-demo", `${id}.jsonl`), [
      {
        sessionId: id,
        cwd: repo,
        timestamp: "2026-05-01T00:00:00.000Z",
        type: "user",
        message: { role: "user", content: `Work item ${id}` },
      },
    ]);
  }

  const output = execFileSync(
    process.execPath,
    [binPath, "save", "--all", "--from", "claude", "--repo", repo, "--home", home],
    { cwd: repo, encoding: "utf8" },
  );

  assert.match(output, /Saved 2 passoff snapshots/);
  const sessionDir = path.join(repo, ".passoff", "sessions");
  assert.equal(fs.readdirSync(sessionDir).filter((name) => name.endsWith(".md")).length, 2);
  const current = fs.readFileSync(path.join(repo, ".passoff", "current.md"), "utf8");
  assert.match(current, /first-session|second-session/);
});
