import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";

const root = process.cwd();
const textExtensions = new Set([".ts", ".tsx", ".js", ".mjs", ".md", ".ps1", ".json"]);
const suspiciousMojibake = /[\u951f\u951b\u7c8b\u699b\u7487]/;
const excluded = new Set(["docs/JOBPILOT-AI-UAT-MASTER-2026-08-07.md"]);
const files = execFileSync("git", ["ls-files", "-z"], { cwd: root, encoding: "utf8" })
  .split("\0")
  .filter(Boolean)
  .filter((file) => textExtensions.has(path.extname(file).toLowerCase()) && !excluded.has(file));

const findings = files.flatMap((file) => {
  const lines = readFileSync(path.join(root, file), "utf8").split(/\r?\n/);
  return lines.flatMap((line, index) => suspiciousMojibake.test(line) ? [`${file}:${index + 1}`] : []);
});

if (findings.length) {
  console.error(`检测到疑似乱码文本：\n${findings.join("\n")}`);
  process.exit(1);
}

console.log(`文本编码检查通过：已检查 ${files.length} 个文本文件。`);
