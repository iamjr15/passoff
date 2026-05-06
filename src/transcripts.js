import fs from "node:fs";
import path from "node:path";
import { DEFAULT_LIMITS } from "./constants.js";
import {
  listFilesRecursive,
  matchesRepo,
  parseJsonLine,
  readFirstJsonlLine,
  readJsonlTail,
  resolveHome,
} from "./fs-utils.js";
import { redact } from "./redact.js";

function textFromContent(content) {
  if (!content) return "";
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";
  return content
    .map((item) => {
      if (!item) return "";
      if (typeof item === "string") return item;
      if (item.type === "text" || item.type === "input_text") return item.text || "";
      if (item.type === "tool_use") return `[tool_use:${item.name || "unknown"}]`;
      if (item.type === "tool_result") return `[tool_result:${String(item.content || "").slice(0, 300)}]`;
      return "";
    })
    .filter(Boolean)
    .join("\n");
}

function clip(text, max = 1200) {
  const value = redact(String(text || "").trim());
  return value.length > max ? `${value.slice(0, max)}...` : value;
}

function createSessionBase(agent, filePath) {
  const stat = fs.statSync(filePath);
  return {
    agent,
    filePath,
    fileSizeBytes: stat.size,
    sessionId: "",
    shortId: "",
    cwd: "",
    cwdHistory: [],
    branch: "",
    title: "",
    inferredTitle: "",
    customTitle: "",
    agentName: "",
    teamName: "",
    slug: "",
    lastPrompt: "",
    awaySummary: "",
    aliases: [],
    score: 0,
    isStub: false,
    lastActive: stat.mtime,
    messages: [],
    tools: [],
  };
}

function addUnique(values, value) {
  const normalized = String(value || "").trim();
  if (!normalized || values.includes(normalized)) return;
  values.push(normalized);
}

function addCwd(session, cwd) {
  addUnique(session.cwdHistory, cwd);
}

function chooseCwd(cwdHistory, repoPath) {
  if (!cwdHistory.length) return "";
  if (!repoPath) return cwdHistory[cwdHistory.length - 1];
  const matching = cwdHistory.filter((cwd) => matchesRepo(cwd, repoPath));
  if (!matching.length) return cwdHistory[cwdHistory.length - 1];
  return matching.sort((a, b) => b.length - a.length)[0];
}

function cleanTitle(text, max = 90) {
  return clip(text, max).replace(/\s+/g, " ");
}

function addAlias(aliases, value) {
  const alias = cleanTitle(value, 160);
  if (!alias || alias === "(no user prompt found)") return;
  if (!aliases.some((existing) => existing.toLowerCase() === alias.toLowerCase())) {
    aliases.push(alias);
  }
}

function finalizeSession(session, options = {}) {
  session.cwd = chooseCwd(session.cwdHistory, options.repoPath);
  session.shortId = (session.sessionId || path.basename(session.filePath, ".jsonl").replace(/^rollout-/, "")).slice(0, 8);

  const aliases = [];
  addAlias(aliases, session.customTitle);
  addAlias(aliases, session.agentName);
  addAlias(aliases, session.teamName);
  addAlias(aliases, session.slug);
  addAlias(aliases, session.inferredTitle);
  addAlias(aliases, session.lastPrompt);
  addAlias(aliases, session.awaySummary);
  session.aliases = aliases;
  session.title = aliases[0] || "(no user prompt found)";

  session.messages = session.messages.slice(-DEFAULT_LIMITS.transcriptMessages);
  session.tools = session.tools.slice(-20);
  session.score = scoreSession(session);
  session.isStub = session.score < 4;
  return session;
}

function scoreSession(session) {
  let score = 0;
  score += Math.min(session.messages.length, 20);
  score += Math.min(session.tools.length, 20) * 2;
  if (session.awaySummary) score += 8;
  if (session.lastPrompt) score += 3;
  if (session.customTitle || session.agentName) score += 2;
  if (session.cwdHistory.length > 1) score += 1;
  if (session.fileSizeBytes > 100_000) score += 5;
  if (session.fileSizeBytes < 5_000 && session.tools.length === 0 && session.messages.length <= 2) score -= 4;
  return Math.max(0, score);
}

export function parseClaudeTranscript(filePath, options = {}) {
  const maxLines = options.maxLines ?? DEFAULT_LIMITS.transcriptScanLines;
  const session = createSessionBase("claude", filePath);
  const lines = [readFirstJsonlLine(filePath), ...readJsonlTail(filePath, maxLines)];
  const seen = new Set();

  for (const line of lines) {
    if (!line || seen.has(line)) continue;
    seen.add(line);
    const record = parseJsonLine(line);
    if (!record) continue;

    session.sessionId ||= record.sessionId || "";
    addCwd(session, record.cwd);
    session.branch ||= record.gitBranch || "";
    session.teamName ||= record.teamName || "";
    session.slug ||= record.slug || "";
    if (record.timestamp) session.lastActive = new Date(record.timestamp);

    if (record.type === "custom-title") {
      session.customTitle = cleanTitle(record.customTitle || session.customTitle, 160);
      continue;
    }

    if (record.type === "agent-name") {
      session.agentName = cleanTitle(record.agentName || session.agentName, 160);
      continue;
    }

    if (record.type === "last-prompt") {
      session.lastPrompt = clip(record.lastPrompt || session.lastPrompt, 1200);
      continue;
    }

    if (record.type === "system" && record.subtype === "away_summary") {
      session.awaySummary = clip(record.content || session.awaySummary, 1200);
      continue;
    }

    const role = record.message?.role || record.type;
    const text = textFromContent(record.message?.content);
    if ((role === "user" || role === "assistant") && text) {
      session.messages.push({
        role,
        text: clip(text),
        timestamp: record.timestamp || "",
      });
      if (role === "user" && !session.inferredTitle && !String(text).startsWith("[")) {
        session.inferredTitle = cleanTitle(text, 90);
      }
    }

    const content = record.message?.content;
    if (Array.isArray(content)) {
      for (const item of content) {
        if (item?.type === "tool_use") {
          session.tools.push({
            name: item.name || "unknown",
            input: clip(JSON.stringify(item.input || {}), 400),
          });
        }
      }
    }
  }

  return finalizeSession(session, options);
}

export function parseCodexTranscript(filePath, options = {}) {
  const maxLines = options.maxLines ?? DEFAULT_LIMITS.transcriptScanLines;
  const session = createSessionBase("codex", filePath);
  const lines = [readFirstJsonlLine(filePath), ...readJsonlTail(filePath, maxLines)];
  const seen = new Set();

  for (const line of lines) {
    if (!line || seen.has(line)) continue;
    seen.add(line);
    const record = parseJsonLine(line);
    if (!record) continue;
    if (record.timestamp) session.lastActive = new Date(record.timestamp);

    if (record.type === "session_meta") {
      session.sessionId ||= record.payload?.id || "";
      addCwd(session, record.payload?.cwd || "");
      continue;
    }

    if (record.type === "turn_context") {
      addCwd(session, record.payload?.cwd || "");
      continue;
    }

    if (record.type === "event_msg" && record.payload?.type === "user_message") {
      const text = record.payload.message || "";
      if (text) {
        session.messages.push({ role: "user", text: clip(text), timestamp: record.timestamp || "" });
        session.inferredTitle ||= cleanTitle(text, 90);
      }
      continue;
    }

    if (record.type === "response_item" && record.payload?.type === "message") {
      const role = record.payload.role || "assistant";
      const text = textFromContent(record.payload.content);
      if (text) {
        session.messages.push({ role, text: clip(text), timestamp: record.timestamp || "" });
      }
      continue;
    }

    if (record.type === "response_item" && record.payload?.type === "function_call") {
      session.tools.push({
        name: record.payload.name || "unknown",
        input: clip(record.payload.arguments || "", 400),
      });
    }
  }

  return finalizeSession(session, options);
}

export function discoverSessions(agent, options = {}) {
  const home = resolveHome(options.home);
  const repoPath = options.repoPath ? path.resolve(options.repoPath) : null;
  const scanLimit = options.scanLimit ?? DEFAULT_LIMITS.sessionScanFiles;
  const root =
    agent === "claude"
      ? path.join(home, ".claude", "projects")
      : path.join(home, ".codex", "sessions");
  const parser = agent === "claude" ? parseClaudeTranscript : parseCodexTranscript;
  const files = listFilesRecursive(root, (filePath) => filePath.endsWith(".jsonl"))
    .map((filePath) => ({ filePath, mtimeMs: fs.statSync(filePath).mtimeMs }))
    .sort((a, b) => b.mtimeMs - a.mtimeMs)
    .slice(0, scanLimit)
    .map((entry) => entry.filePath);

  const sessions = files
    .filter((filePath) => shouldInspectFile(agent, filePath, repoPath))
    .map((filePath) => {
      try {
        return parser(filePath, options);
      } catch {
        return null;
      }
    })
    .filter(Boolean)
    .filter((session) => !repoPath || matchesRepo(session.cwd, repoPath))
    .sort((a, b) => b.lastActive.getTime() - a.lastActive.getTime());
  return disambiguateShortIds(sessions);
}

function shouldInspectFile(agent, filePath, repoPath) {
  if (!repoPath) return true;
  const firstRecord = parseJsonLine(readFirstJsonlLine(filePath));
  if (!firstRecord) return true;
  const cwd = agent === "claude" ? firstRecord.cwd : firstRecord.payload?.cwd || firstRecord.cwd;
  return cwd ? matchesRepo(cwd, repoPath) : true;
}

function disambiguateShortIds(sessions) {
  const counts = new Map();
  for (const session of sessions) {
    const key = `${session.agent}:${session.shortId}`;
    counts.set(key, (counts.get(key) || 0) + 1);
  }

  const used = new Set();
  return sessions.map((session) => {
    const key = `${session.agent}:${session.shortId}`;
    if (counts.get(key) <= 1) {
      used.add(key);
      return session;
    }
    const fileStem = path.basename(session.filePath, ".jsonl").replace(/^rollout-/, "");
    const shortId = uniqueShortId(session.agent, session.shortId, fileStem, used);
    return {
      ...session,
      shortId,
    };
  });
}

function uniqueShortId(agent, base, fileStem, used) {
  for (const length of [8, 12, 16, 24, 32]) {
    const candidate = `${base}-${fileStem.slice(0, length)}`;
    const key = `${agent}:${candidate}`;
    if (!used.has(key)) {
      used.add(key);
      return candidate;
    }
  }

  let suffix = 2;
  while (used.has(`${agent}:${base}-${fileStem}-${suffix}`)) suffix += 1;
  const candidate = `${base}-${fileStem}-${suffix}`;
  used.add(`${agent}:${candidate}`);
  return candidate;
}

export function discoverAllSessions(options = {}) {
  return [...discoverSessions("claude", options), ...discoverSessions("codex", options)].sort(
    (a, b) => b.lastActive.getTime() - a.lastActive.getTime(),
  );
}
