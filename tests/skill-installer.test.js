import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { formatInstallResults, installSkills } from "../src/skill-installer.js";

const projectRoot = path.resolve(import.meta.dirname, "..");

function tempDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), "passoff-"));
}

test("installSkills installs managed skill to global Claude and Codex locations", () => {
  const home = tempDir();
  const results = installSkills({ home, packageRoot: projectRoot });

  assert.deepEqual(results.map((result) => result.status), ["installed", "installed"]);
  assert.equal(fs.existsSync(path.join(home, ".claude", "skills", "passoff", "SKILL.md")), true);
  assert.equal(fs.existsSync(path.join(home, ".agents", "skills", "passoff", "SKILL.md")), true);
  assert.equal(fs.existsSync(path.join(home, ".agents", "skills", "passoff", "agents", "openai.yaml")), true);
});

test("installSkills dry-run reports without writing", () => {
  const home = tempDir();
  const results = installSkills({ home, packageRoot: projectRoot, dryRun: true });

  assert.deepEqual(results.map((result) => result.status), ["would-install", "would-install"]);
  assert.equal(fs.existsSync(path.join(home, ".claude")), false);
  assert.match(formatInstallResults(results), /codex: would-install/);
});

test("installSkills skips existing unmanaged skill", () => {
  const home = tempDir();
  const existing = path.join(home, ".agents", "skills", "passoff");
  fs.mkdirSync(existing, { recursive: true });
  fs.writeFileSync(path.join(existing, "SKILL.md"), "---\nname: passoff\n---\ncustom");

  const results = installSkills({ home, packageRoot: projectRoot });
  const codexResult = results.find((result) => result.agent === "codex");
  assert.equal(codexResult.status, "skipped");
  assert.equal(fs.readFileSync(path.join(existing, "SKILL.md"), "utf8").includes("custom"), true);
});
