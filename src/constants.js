export const AGENTS = new Set(["claude", "codex"]);

export const DEFAULT_LIMITS = {
  diffChars: 24000,
  fileExcerptChars: 8000,
  sessionScanFiles: 1500,
  transcriptMessages: 24,
  transcriptScanLines: 500,
};

export const TRANSFER_DIR = ".passoff";
