import { AGENTS } from "./constants.js";
import { discoverAllSessions, discoverSessions } from "./transcripts.js";
import {
  formatSessionInspect,
  formatSessionList,
  formatSessionMatches,
  sessionToJson,
} from "./format.js";
import { resolveRepo } from "./git.js";
import { findSessionsByQuery, readTags, resolveSessionSelector, writeTags } from "./selector.js";
import { writeTransfer } from "./transfer.js";
import { buildLaunch, launchTarget } from "./launcher.js";
import { formatInstallResults, installSkills } from "./skill-installer.js";

function printHelp() {
  console.log(`Usage:
  passoff ls [--from claude|codex|auto] [--repo PATH]
  passoff find <query> [--from claude|codex|auto] [--repo PATH] [--json]
  passoff inspect <selector-or-query> [--from claude|codex|auto] [--repo PATH] [--json]
  passoff codex [selector] [--from claude|codex|auto] [--latest] [--dry-run] [--no-launch]
  passoff claude [selector] [--from claude|codex|auto] [--latest] [--dry-run] [--no-launch]
  passoff save [selector] [--from claude|codex|auto] [--latest] [--all]
  passoff tag <selector> <name> [--from claude|codex]
  passoff install-skills [--dry-run]

Selectors:
  2, claude:<id-prefix>, codex:<id-prefix>, @tag, "custom title", --latest

Performance:
  --scan-limit N    Maximum transcript files to inspect per source agent`);
}

function readOptionValue(args, index, flag) {
  const value = args[index + 1];
  if (!value || value.startsWith("--")) throw new Error(`${flag} requires a value.`);
  return value;
}

function readAgentOption(args, index, flag) {
  const value = readOptionValue(args, index, flag);
  if (value !== "auto" && !AGENTS.has(value)) {
    throw new Error(`${flag} must be one of: claude, codex, auto.`);
  }
  return value;
}

function parseArgs(rawArgs) {
  const args = [...rawArgs];
  const options = {
    from: null,
    repo: process.cwd(),
    home: null,
    latest: false,
    dryRun: false,
    noLaunch: false,
    all: false,
    json: false,
    scanLimit: null,
  };
  const positionals = [];

  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index];
    if (arg === "--from") {
      options.from = readAgentOption(args, index, arg);
      index += 1;
    }
    else if (arg === "--repo" || arg === "-C") {
      options.repo = readOptionValue(args, index, arg);
      index += 1;
    }
    else if (arg === "--home") {
      options.home = readOptionValue(args, index, arg);
      index += 1;
    }
    else if (arg === "--latest") options.latest = true;
    else if (arg === "--dry-run") options.dryRun = true;
    else if (arg === "--no-launch" || arg === "--write-only") options.noLaunch = true;
    else if (arg === "--all") options.all = true;
    else if (arg === "--json") options.json = true;
    else if (arg === "--scan-limit") {
      const value = Number(readOptionValue(args, index, arg));
      if (!Number.isInteger(value) || value < 1) throw new Error("--scan-limit must be a positive integer.");
      options.scanLimit = value;
      index += 1;
    }
    else if (arg === "--help" || arg === "-h") options.help = true;
    else if (arg.startsWith("-")) throw new Error(`Unknown option: ${arg}`);
    else positionals.push(arg);
  }

  return { positionals, options };
}

export function normalizeInvocation(argv) {
  const { positionals, options } = parseArgs(argv.slice(2));

  const first = positionals[0];
  if (!first) return { command: "transfer", target: "codex", selector: null, options: { ...options, from: options.from || "claude" } };
  if (first === "help") return { command: "help", target: null, selector: null, options };
  if (first === "ls" || first === "list") return { command: "ls", target: null, selector: null, options };
  if (first === "find" || first === "search") return { command: "find", target: null, selector: positionals.slice(1).join(" ") || null, options };
  if (first === "inspect" || first === "show") return { command: "inspect", target: null, selector: positionals.slice(1).join(" ") || null, options };
  if (first === "save") return { command: "save", target: null, selector: positionals[1] || null, options };
  if (first === "tag") return { command: "tag", target: null, selector: positionals[1] || null, tagName: positionals[2], options };
  if (first === "install-skills") return { command: "install-skills", target: null, selector: null, options };
  if (AGENTS.has(first)) return { command: "transfer", target: first, selector: positionals[1] || null, options };
  return { command: "transfer", target: "codex", selector: first, options: { ...options, from: options.from || "claude" } };
}

function sourceForTarget(target, explicitSource) {
  if (explicitSource && explicitSource !== "auto") return explicitSource;
  if (target === "codex") return "claude";
  if (target === "claude") return "codex";
  return "auto";
}

function getSessions(source, repoPath, options) {
  const discoveryOptions = { repoPath, home: options.home, scanLimit: options.scanLimit };
  if (source === "auto") return discoverAllSessions(discoveryOptions);
  if (!AGENTS.has(source)) throw new Error(`Invalid source agent: ${source}`);
  return discoverSessions(source, discoveryOptions);
}

function chooseSession({ sessions, selector, repoPath, latest }) {
  const result = resolveSessionSelector(sessions, selector, {
    latest,
    tags: readTags(repoPath),
  });
  if (result.session) return result.session;
  console.error(result.reason);
  console.error("");
  if (result.matches?.length) {
    console.error(formatSessionMatches(result.matches, repoPath));
  } else {
    console.error(formatSessionList(sessions, repoPath));
  }
  process.exitCode = 2;
  return null;
}

function handleList(options) {
  const repoPath = resolveRepo(options.repo);
  const source = options.from || "auto";
  const sessions = getSessions(source, repoPath, options);
  if (options.json) {
    console.log(JSON.stringify(sessions.map(sessionToJson), null, 2));
    return;
  }
  console.log(formatSessionList(sessions, repoPath));
}

function handleFind({ selector, options }) {
  if (!selector) throw new Error("Usage: passoff find <query> [--from claude|codex|auto]");
  const repoPath = resolveRepo(options.repo);
  const source = options.from || "auto";
  const sessions = getSessions(source, repoPath, options);
  const matches = findSessionsByQuery(sessions, selector);
  if (options.json) {
    console.log(JSON.stringify(matches.map((match) => ({ ...match, session: sessionToJson(match.session) })), null, 2));
    return;
  }
  console.log(formatSessionMatches(matches, repoPath));
}

function handleInspect({ selector, options }) {
  if (!selector) throw new Error("Usage: passoff inspect <selector-or-query> [--from claude|codex|auto]");
  const repoPath = resolveRepo(options.repo);
  const source = options.from || "auto";
  const sessions = getSessions(source, repoPath, options);
  const session = chooseSession({ sessions, selector, repoPath, latest: options.latest });
  if (!session) return;
  if (options.json) {
    console.log(JSON.stringify(sessionToJson(session), null, 2));
    return;
  }
  console.log(formatSessionInspect(session));
}

function handleTag({ selector, tagName, options }) {
  if (!selector || !tagName) throw new Error("Usage: passoff tag <selector> <name> [--from claude|codex]");
  const repoPath = resolveRepo(options.repo);
  const source = options.from || "auto";
  const sessions = getSessions(source, repoPath, options);
  const session = chooseSession({ sessions, selector, repoPath, latest: options.latest });
  if (!session) return;
  const tags = readTags(repoPath);
  tags[tagName.replace(/^@/, "")] = `${session.agent}:${session.shortId}`;
  writeTags(repoPath, tags);
  console.log(`Tagged @${tagName.replace(/^@/, "")} -> ${session.agent}:${session.shortId}`);
}

function handleHandoff({ target, selector, options }) {
  const repoPath = resolveRepo(options.repo);
  const source = sourceForTarget(target, options.from);
  const sessions = getSessions(source, repoPath, options);

  if (options.all) {
    if (target) throw new Error("--all only supports passoff save --all; choose one session before launching an agent.");
    if (!sessions.length) throw new Error(`No sessions found for ${repoPath}.`);
    for (const [index, session] of sessions.entries()) {
      writeTransfer({
        repoPath,
        sourceSession: session,
        targetAgent: null,
        writeCurrent: index === 0,
        writeLatest: index === 0,
      });
    }
    console.log(`Saved ${sessions.length} passoff snapshots under ${repoPath}/.passoff/sessions`);
    return;
  }

  const session = chooseSession({ sessions, selector, repoPath, latest: options.latest });
  if (!session) return;

  const result = writeTransfer({ repoPath, sourceSession: session, targetAgent: target });
  console.log(`Wrote ${result.currentPath}`);

  if (!target || options.noLaunch) return;
  const launch = buildLaunch(target, repoPath);
  if (!launch) return;
  if (options.dryRun) {
    console.log(`Would run: ${launch.display}`);
    return;
  }
  process.exitCode = launchTarget(launch);
}

export async function main(argv = process.argv) {
  const invocation = normalizeInvocation(argv);
  if (invocation.options.help || invocation.command === "help") {
    printHelp();
    return;
  }

  if (invocation.command === "ls") {
    handleList(invocation.options);
    return;
  }

  if (invocation.command === "find") {
    handleFind(invocation);
    return;
  }

  if (invocation.command === "inspect") {
    handleInspect(invocation);
    return;
  }

  if (invocation.command === "tag") {
    handleTag(invocation);
    return;
  }

  if (invocation.command === "install-skills") {
    console.log(formatInstallResults(installSkills({ dryRun: invocation.options.dryRun, home: invocation.options.home })));
    return;
  }

  if (invocation.command === "save") {
    handleHandoff({ target: null, selector: invocation.selector, options: { ...invocation.options, from: invocation.options.from || "auto", noLaunch: true } });
    return;
  }

  handleHandoff(invocation);
}
