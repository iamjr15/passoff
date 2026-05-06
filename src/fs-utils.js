import fs from "node:fs";
import os from "node:os";
import path from "node:path";

export function resolveHome(customHome) {
  return customHome ? path.resolve(customHome) : os.homedir();
}

export function ensureDir(dir) {
  fs.mkdirSync(dir, { recursive: true });
}

export function readJsonlTail(filePath, maxLines = 500, maxBytes = 1024 * 1024 * 2) {
  const stat = fs.statSync(filePath);
  const readBytes = Math.min(stat.size, maxBytes);
  const start = Math.max(0, stat.size - readBytes);
  const fd = fs.openSync(filePath, "r");
  try {
    const buffer = Buffer.alloc(readBytes);
    fs.readSync(fd, buffer, 0, readBytes, start);
    const content = buffer.toString("utf8");
    const lines = content.split(/\r?\n/).filter(Boolean);
    if (start > 0) lines.shift();
    return lines.slice(Math.max(0, lines.length - maxLines));
  } finally {
    fs.closeSync(fd);
  }
}

export function readFirstJsonlLine(filePath, maxBytes = 1024 * 1024) {
  const fd = fs.openSync(filePath, "r");
  try {
    const chunks = [];
    let offset = 0;
    let total = 0;
    while (total < maxBytes) {
      const buffer = Buffer.alloc(Math.min(65536, maxBytes - total));
      const bytesRead = fs.readSync(fd, buffer, 0, buffer.length, offset);
      if (!bytesRead) break;
      const chunk = buffer.subarray(0, bytesRead);
      const newline = chunk.indexOf(10);
      if (newline >= 0) {
        chunks.push(chunk.subarray(0, newline));
        break;
      }
      chunks.push(chunk);
      offset += bytesRead;
      total += bytesRead;
    }
    return Buffer.concat(chunks).toString("utf8").replace(/\r$/, "");
  } finally {
    fs.closeSync(fd);
  }
}

export function parseJsonLine(line) {
  try {
    return JSON.parse(line);
  } catch {
    return null;
  }
}

export function listFilesRecursive(root, predicate = () => true) {
  if (!fs.existsSync(root)) return [];
  const output = [];
  const stack = [root];
  while (stack.length) {
    const current = stack.pop();
    for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
      const fullPath = path.join(current, entry.name);
      if (entry.isDirectory()) {
        stack.push(fullPath);
      } else if (entry.isFile() && predicate(fullPath)) {
        output.push(fullPath);
      }
    }
  }
  return output;
}

export function safeRead(filePath, maxChars) {
  try {
    const text = fs.readFileSync(filePath, "utf8");
    if (maxChars && text.length > maxChars) {
      return `${text.slice(0, maxChars)}\n\n[truncated: ${text.length - maxChars} chars omitted]`;
    }
    return text;
  } catch {
    return "";
  }
}

export function pathContains(parent, child) {
  const relative = path.relative(realPath(parent), realPath(child));
  return relative === "" || (!relative.startsWith("..") && !path.isAbsolute(relative));
}

export function matchesRepo(sessionCwd, repoPath) {
  if (!sessionCwd) return false;
  const resolvedCwd = realPath(sessionCwd);
  const resolvedRepo = realPath(repoPath);
  return pathContains(resolvedRepo, resolvedCwd) || pathContains(resolvedCwd, resolvedRepo);
}

export function realPath(value) {
  const resolved = path.resolve(value);
  try {
    return fs.realpathSync.native(resolved);
  } catch {
    return resolved;
  }
}
