#!/usr/bin/env node
import { formatInstallResults, installSkills } from "../src/skill-installer.js";

const args = new Set(process.argv.slice(2));
const isPostinstall = args.has("--postinstall");
const dryRun = args.has("--dry-run");

if (process.env.PASSOFF_SKIP_SKILL_INSTALL === "1") {
  if (!isPostinstall) console.log("Skipped skill installation because PASSOFF_SKIP_SKILL_INSTALL=1.");
  process.exit(0);
}

try {
  const results = installSkills({ dryRun });
  if (!isPostinstall || process.env.PASSOFF_VERBOSE_POSTINSTALL === "1") {
    console.log(formatInstallResults(results));
  }
} catch (error) {
  const message = error instanceof Error ? error.message : String(error);
  if (isPostinstall) {
    console.warn(`passoff: skill auto-install skipped: ${message}`);
    console.warn("Run `passoff install-skills` after installation to retry.");
  } else {
    console.error(message);
    process.exitCode = 1;
  }
}
