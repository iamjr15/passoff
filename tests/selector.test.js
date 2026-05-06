import assert from "node:assert/strict";
import test from "node:test";
import { findSessionsByQuery, resolveSessionSelector } from "../src/selector.js";

const sessions = [
  { agent: "claude", sessionId: "aaa111", shortId: "aaa111", lastActive: new Date() },
  { agent: "claude", sessionId: "bbb222", shortId: "bbb222", lastActive: new Date() },
];

test("selector requires an explicit choice when several sessions match", () => {
  const result = resolveSessionSelector(sessions, null);
  assert.equal(result.session, null);
  assert.match(result.reason, /Multiple sessions/);
});

test("selector supports row numbers, id prefixes, and tags", () => {
  assert.equal(resolveSessionSelector(sessions, "2").session.sessionId, "bbb222");
  assert.equal(resolveSessionSelector(sessions, "claude:aaa").session.sessionId, "aaa111");
  assert.equal(resolveSessionSelector(sessions, "@work", { tags: { work: "claude:bbb" } }).session.sessionId, "bbb222");
});

test("selector supports forced latest", () => {
  assert.equal(resolveSessionSelector(sessions, null, { latest: true }).session.sessionId, "aaa111");
});

test("selector supports exact custom title queries and ranks substantive matches over stubs", () => {
  const titleSessions = [
    {
      agent: "claude",
      sessionId: "stub-session",
      shortId: "stub-ses",
      title: "studio-tinkered-parity",
      aliases: ["studio-tinkered-parity"],
      score: 0,
      isStub: true,
      filePath: "/tmp/stub.jsonl",
      lastActive: new Date("2026-05-04T00:00:00.000Z"),
    },
    {
      agent: "claude",
      sessionId: "real-session",
      shortId: "real-ses",
      title: "studio-tinkered-parity",
      aliases: ["studio-tinkered-parity", "tinkered-parity"],
      score: 80,
      isStub: false,
      filePath: "/tmp/real.jsonl",
      lastActive: new Date("2026-05-03T00:00:00.000Z"),
    },
  ];

  assert.equal(resolveSessionSelector(titleSessions, "studio-tinkered-parity").session.sessionId, "real-session");
  assert.equal(resolveSessionSelector(titleSessions, "@studio-tinkered-parity").session.sessionId, "real-session");
});

test("findSessionsByQuery returns ranked title and summary matches", () => {
  const querySessions = [
    {
      agent: "claude",
      sessionId: "first",
      shortId: "first",
      title: "boring",
      aliases: ["visual parity"],
      awaySummary: "Goal is tinkered visual parity",
      score: 10,
      lastActive: new Date("2026-05-01T00:00:00.000Z"),
    },
    {
      agent: "claude",
      sessionId: "second",
      shortId: "second",
      title: "visual parity",
      aliases: ["visual parity"],
      score: 20,
      lastActive: new Date("2026-05-02T00:00:00.000Z"),
    },
  ];

  const matches = findSessionsByQuery(querySessions, "visual parity");
  assert.equal(matches.length, 2);
  assert.equal(matches[0].session.sessionId, "second");
  assert.equal(matches[0].matchType, "exact");
});
