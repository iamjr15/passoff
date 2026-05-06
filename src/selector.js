import fs from "node:fs";
import path from "node:path";
import { TRANSFER_DIR } from "./constants.js";

export function tagsPath(repoPath) {
  return path.join(repoPath, TRANSFER_DIR, "tags.json");
}

export function readTags(repoPath) {
  const filePath = tagsPath(repoPath);
  if (!fs.existsSync(filePath)) return {};
  try {
    return JSON.parse(fs.readFileSync(filePath, "utf8"));
  } catch {
    return {};
  }
}

export function writeTags(repoPath, tags) {
  const dir = path.dirname(tagsPath(repoPath));
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(tagsPath(repoPath), `${JSON.stringify(tags, null, 2)}\n`);
}

function normalizeQuery(value) {
  return String(value || "")
    .trim()
    .replace(/^["']|["']$/g, "")
    .toLowerCase()
    .replace(/[_\s]+/g, "-")
    .replace(/-+/g, "-");
}

function textQuery(value) {
  return String(value || "").trim().toLowerCase();
}

function searchableValues(session) {
  return [
    session.title,
    session.customTitle,
    session.agentName,
    session.teamName,
    session.slug,
    session.inferredTitle,
    session.lastPrompt,
    session.awaySummary,
    ...(session.aliases || []),
  ].filter(Boolean);
}

function uniqueSessions(sessions) {
  const seen = new Set();
  return sessions.filter((session) => {
    const key = `${session.agent}:${session.sessionId || session.shortId}:${session.filePath || ""}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function ranked(matches) {
  return [...matches].sort((a, b) => {
    const scoreDiff = (b.score || 0) - (a.score || 0);
    if (scoreDiff) return scoreDiff;
    return b.lastActive.getTime() - a.lastActive.getTime();
  });
}

function resolveRankedMatches(matches, selector, mode) {
  const ordered = ranked(matches);
  if (ordered.length === 1) return { session: ordered[0], reason: "", matches: ordered, mode };
  if (ordered.length > 1) {
    const [first, second] = ordered;
    if ((first.score || 0) >= Math.max(8, (second.score || 0) * 2)) {
      return { session: first, reason: "", matches: ordered, mode };
    }
    return {
      session: null,
      reason: `Selector ${selector} matches multiple sessions by ${mode}.`,
      matches: ordered,
      mode,
    };
  }
  return null;
}

export function findSessionsByQuery(sessions, query) {
  const normalized = normalizeQuery(query);
  const raw = textQuery(query);
  if (!normalized && !raw) return [];

  const exact = uniqueSessions(
    sessions.filter((session) =>
      searchableValues(session).some((value) => normalizeQuery(value) === normalized || textQuery(value) === raw),
    ),
  );
  if (exact.length) {
    return ranked(exact).map((session) => ({ session, matchType: "exact", score: session.score || 0 }));
  }

  const prefix = uniqueSessions(
    sessions.filter((session) =>
      searchableValues(session).some((value) => normalizeQuery(value).startsWith(normalized)),
    ),
  );
  if (prefix.length) {
    return ranked(prefix).map((session) => ({ session, matchType: "prefix", score: (session.score || 0) - 1 }));
  }

  const fuzzy = uniqueSessions(
    sessions.filter((session) =>
      searchableValues(session).some((value) => normalizeQuery(value).includes(normalized) || textQuery(value).includes(raw)),
    ),
  );
  return ranked(fuzzy).map((session) => ({ session, matchType: "fuzzy", score: (session.score || 0) - 3 }));
}

export function resolveSessionSelector(sessions, selector, options = {}) {
  if (!sessions.length) {
    return { session: null, reason: "No matching sessions found." };
  }

  if (!selector && options.latest) {
    return { session: sessions[0], reason: "" };
  }

  if (!selector) {
    if (sessions.length === 1) return { session: sessions[0], reason: "" };
    return {
      session: null,
      reason: "Multiple sessions match. Choose a row number, session id, tag, or pass --latest.",
    };
  }

  if (/^\d+$/.test(selector)) {
    const index = Number(selector) - 1;
    return {
      session: sessions[index] || null,
      reason: sessions[index] ? "" : `No session at row ${selector}.`,
    };
  }

  let value = selector;
  if (selector.startsWith("@")) {
    const tags = options.tags || {};
    value = tags[selector.slice(1)];
    if (!value) value = selector.slice(1);
  }

  const agentPrefixMatch = value.match(/^(claude|codex):(.+)$/);
  const expectedAgent = agentPrefixMatch?.[1];
  const idPrefix = agentPrefixMatch ? agentPrefixMatch[2] : value;
  const matches = sessions.filter((session) => {
    if (expectedAgent && session.agent !== expectedAgent) return false;
    return session.sessionId.startsWith(idPrefix) || session.shortId.startsWith(idPrefix);
  });

  if (matches.length === 1) return { session: matches[0], reason: "" };
  if (matches.length > 1) return { session: null, reason: `Selector ${selector} matches multiple sessions.` };

  const queryMatches = findSessionsByQuery(
    expectedAgent ? sessions.filter((session) => session.agent === expectedAgent) : sessions,
    idPrefix,
  );
  const exactQueryMatches = queryMatches.filter((match) => match.matchType === "exact").map((match) => match.session);
  const exactResult = resolveRankedMatches(exactQueryMatches, selector, "exact title/alias");
  if (exactResult) return exactResult;

  const allQueryMatches = queryMatches.map((match) => match.session);
  const queryResult = resolveRankedMatches(allQueryMatches, selector, "title/summary query");
  if (queryResult) return queryResult;

  if (selector.startsWith("@")) {
    return { session: null, reason: `Unknown tag ${selector}; no session title or alias matched ${value}.` };
  }
  return { session: null, reason: `No session matches ${selector}.` };
}
