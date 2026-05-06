const RULES = [
  /\b(Bearer\s+)[A-Za-z0-9._~+/=-]{12,}/gi,
  /\b((?:API|ACCESS|AUTH|PRIVATE|SECRET|SESSION|REFRESH)?_?TOKEN\s*=\s*)[^\s"'`]+/gi,
  /\b((?:API|OPENAI|ANTHROPIC|AWS|GITHUB|NPM|DATABASE)?_?KEY\s*=\s*)[^\s"'`]+/gi,
  /\b((?:PASSWORD|PASSWD|SECRET)\s*=\s*)[^\s"'`]+/gi,
];

export function redact(value) {
  let output = String(value ?? "");
  for (const rule of RULES) {
    output = output.replace(rule, "$1[REDACTED]");
  }
  return output;
}
