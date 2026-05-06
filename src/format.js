import path from "node:path";

export function formatAge(date, now = new Date()) {
  const seconds = Math.max(0, Math.round((now.getTime() - date.getTime()) / 1000));
  if (seconds < 60) return `${seconds}s ago`;
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 48) return `${hours}h ago`;
  const days = Math.round(hours / 24);
  return `${days}d ago`;
}

export function formatSessionList(sessions, repoPath) {
  if (!sessions.length) return `No sessions found for ${repoPath}.`;
  const rows = sessions.map((session, index) => ({
    index: String(index + 1),
    id: `${session.agent}:${session.shortId}`,
    active: formatAge(session.lastActive),
    cwd: session.cwd ? path.basename(session.cwd) : "-",
    state: session.isStub ? "stub" : String(session.score || 0),
    title: session.title.replace(/\s+/g, " ").slice(0, 68),
  }));

  const widths = {
    index: Math.max(1, ...rows.map((row) => row.index.length)),
    id: Math.max("session".length, ...rows.map((row) => row.id.length)),
    active: Math.max("last active".length, ...rows.map((row) => row.active.length)),
    cwd: Math.max("cwd".length, ...rows.map((row) => row.cwd.length)),
    state: Math.max("score".length, ...rows.map((row) => row.state.length)),
  };

  const header = `${"#".padEnd(widths.index)}  ${"session".padEnd(widths.id)}  ${"last active".padEnd(widths.active)}  ${"cwd".padEnd(widths.cwd)}  ${"score".padEnd(widths.state)}  name`;
  const body = rows
    .map(
      (row) =>
        `${row.index.padEnd(widths.index)}  ${row.id.padEnd(widths.id)}  ${row.active.padEnd(widths.active)}  ${row.cwd.padEnd(widths.cwd)}  ${row.state.padEnd(widths.state)}  ${row.title}`,
    )
    .join("\n");
  return `Sessions for ${repoPath}\n\n${header}\n${body}`;
}

export function sessionToJson(session) {
  return {
    agent: session.agent,
    sessionId: session.sessionId,
    shortId: session.shortId,
    selector: `${session.agent}:${session.shortId}`,
    filePath: session.filePath,
    fileSizeBytes: session.fileSizeBytes,
    cwd: session.cwd,
    cwdHistory: session.cwdHistory || [],
    branch: session.branch,
    title: session.title,
    inferredTitle: session.inferredTitle,
    customTitle: session.customTitle,
    agentName: session.agentName,
    teamName: session.teamName,
    slug: session.slug,
    lastPrompt: session.lastPrompt,
    awaySummary: session.awaySummary,
    aliases: session.aliases || [],
    lastActive: session.lastActive.toISOString(),
    messageCount: session.messages?.length || 0,
    toolCount: session.tools?.length || 0,
    score: session.score || 0,
    isStub: Boolean(session.isStub),
  };
}

export function formatSessionMatches(matches, repoPath) {
  if (!matches.length) return `No session query matches found for ${repoPath}.`;
  const sessions = matches.map((match) => match.session || match);
  const listed = formatSessionList(sessions, repoPath);
  const details = matches
    .map((match, index) => {
      const session = match.session || match;
      const type = match.matchType ? `, ${match.matchType}` : "";
      const summary = session.awaySummary ? ` — ${session.awaySummary.replace(/\s+/g, " ").slice(0, 120)}` : "";
      return `${index + 1}. ${session.agent}:${session.shortId}${type}${summary}`;
    })
    .join("\n");
  return `${listed}\n\nMatches\n${details}`;
}

export function formatSessionInspect(session) {
  const aliases = (session.aliases || []).map((alias) => `- ${alias}`).join("\n") || "- (none)";
  const cwdHistory = (session.cwdHistory || []).map((cwd) => `- ${cwd}`).join("\n") || "- (none)";
  const recentMessages =
    session.messages
      ?.slice(-8)
      .map((message) => `- ${message.role}${message.timestamp ? ` at ${message.timestamp}` : ""}: ${message.text}`)
      .join("\n") || "- (none)";
  const recentTools =
    session.tools
      ?.slice(-8)
      .map((tool) => `- ${tool.name}: ${tool.input}`)
      .join("\n") || "- (none)";

  return `Session ${session.agent}:${session.shortId}

Identity
- Session ID: ${session.sessionId || "(unknown)"}
- Transcript: ${session.filePath}
- Last active: ${session.lastActive.toISOString()}
- Name: ${session.title}
- Score: ${session.score || 0}${session.isStub ? " (stub)" : ""}
- File size: ${session.fileSizeBytes || 0} bytes

Claude Metadata
- Custom title: ${session.customTitle || "(none)"}
- Agent name: ${session.agentName || "(none)"}
- Team name: ${session.teamName || "(none)"}
- Slug: ${session.slug || "(none)"}
- Last prompt: ${session.lastPrompt || "(none)"}
- Away summary: ${session.awaySummary || "(none)"}

Aliases
${aliases}

CWD History
${cwdHistory}

Recent Messages
${recentMessages}

Recent Tools
${recentTools}`;
}
