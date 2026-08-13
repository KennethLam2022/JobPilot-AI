import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

const root = process.cwd();
const ignoredExtensions = new Set([".pdf", ".png", ".jpg", ".jpeg", ".ttf", ".woff", ".woff2", ".ico"]);
const allowlistedValues = new Set(["13800138000", "test@example.com"]);
const rules = [
  { label: "中国大陆手机号", pattern: /(?<!\d)1[3-9]\d{9}(?!\d)/g },
  { label: "邮箱地址", pattern: /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g },
  { label: "疑似 API Key", pattern: /\b(?:sk|rk|ghp|github_pat)_[A-Za-z0-9_-]{16,}\b|\bsk-[A-Za-z0-9_-]{16,}\b/g },
];

const files = execFileSync("git", ["ls-files", "-z"], { cwd: root, encoding: "utf8" })
  .split("\0")
  .filter(Boolean)
  .filter((file) => !ignoredExtensions.has(path.extname(file).toLowerCase()));

const findings = [];
for (const file of files) {
  const absolutePath = path.join(root, file);
  if (!existsSync(absolutePath)) continue;
  const content = readFileSync(absolutePath, "utf8");
  for (const { label, pattern } of rules) {
    for (const match of content.matchAll(pattern)) {
      if (!allowlistedValues.has(match[0])) findings.push(`${file}: ${label}（已隐藏具体值）`);
    }
  }
}

if (findings.length) {
  console.error("敏感数据扫描失败：\n" + [...new Set(findings)].join("\n"));
  process.exit(1);
}

console.log(`敏感数据扫描通过：已检查 ${files.length} 个受版本控制的文本文件。`);
