---
name: passoff
description: Resume, recover, or transfer coding-agent work between Claude Code and Codex after usage limits, session limits, context loss, or when the user says they were working in another coding agent and want to continue here. Use to list available sessions, choose a specific session, generate .passoff/current.md, and continue inside the current agent without launching a nested agent.
metadata:
  short-description: Resume Claude Code or Codex sessions through transfer files
---

<!-- passoff-managed -->

# Passoff

Use the `passoff` CLI to recover work from local Claude Code or Codex transcripts and turn it into `.passoff/current.md`.

## Core Rule

When this skill is used from inside an agent, do not launch a second copy of the target agent. Generate the transfer with `--no-launch`, read `.passoff/current.md`, then continue in the current chat.

## Identify Direction

- User says they were in Claude Code and want to continue here: source is `claude`.
- User says they were in Codex and want to continue here: source is `codex`.
- If the current agent is Codex and source is Claude, target is `codex`.
- If the current agent is Claude Code and source is Codex, target is `claude`.
- If unsure, list both with `passoff ls --from auto` and ask the user which session to use.

## Session Selection Workflow

1. List sessions from the repository the user wants to continue:

```bash
passoff ls --from claude
passoff ls --from codex
passoff ls --from auto
```

If the current working directory is not the target repository, pass `--repo /path/to/repo` on every command.

2. If the user gave a Claude resume/custom title, natural-language phrase, or remembered task name, search it directly before asking them to choose:

```bash
passoff find "studio-tinkered-parity" --from claude
passoff find "visual parity" --from auto --json
passoff inspect "studio-tinkered-parity" --from claude
```

The CLI indexes Claude `custom-title`, `agent-name`, `teamName`, `slug`, `last-prompt`, and `away_summary` metadata. It also ranks substantive sessions above short `/clear` or local-command stubs when titles collide.

3. If several sessions remain ambiguous and the user did not choose one, show the best matches and ask for a row number, session ID prefix, title, or tag. Do not guess unless the user explicitly asks for the latest session.

4. Generate the transfer without launching another agent:

```bash
passoff codex <selector> --from claude --no-launch
passoff claude <selector> --from codex --no-launch
```

Selectors may be row numbers, id prefixes, tags, or quoted titles:

```bash
passoff codex "studio-tinkered-parity" --from claude --no-launch
```

5. Read `.passoff/current.md`, inspect `git status --short --branch`, restate the active plan and risks, then continue the work.

## Selector Examples

```bash
passoff codex 2 --from claude --no-launch
passoff codex claude:7aaea880 --from claude --no-launch
passoff codex @checkout-bug --from claude --no-launch
passoff codex "studio-tinkered-parity" --from claude --no-launch
passoff codex --latest --from claude --no-launch
```

## Common User Requests

- "I want to resume a session from Claude Code": run `passoff ls --from claude`, ask them to choose, then run `passoff codex <selector> --from claude --no-launch` if you are Codex.
- "Find this Claude session: `claude --resume \"some-title\"`": run `passoff find "some-title" --from claude`; if it clearly identifies one session, run `passoff codex "some-title" --from claude --no-launch` if you are Codex.
- "I want to resume something I was doing on Codex": run `passoff ls --from codex`, ask them to choose, then run `passoff claude <selector> --from codex --no-launch` if you are Claude Code.
- "Snapshot all Claude sessions": run `passoff save --from claude --all`; continue only after the user chooses one.

## Safety

- Preserve the user's worktree. Never reset, checkout, or delete unrelated files.
- Treat `.passoff/current.md` as context, not as unquestionable truth. Verify with the actual files and git state.
- The CLI redacts common key/token/password patterns, but avoid echoing secrets from transcripts or diffs.
- If `passoff` is not installed, tell the user to install the npm package or run `passoff install-skills` after installing it.
