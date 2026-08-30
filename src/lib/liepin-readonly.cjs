const { chromium } = require("playwright");

const CDP_URL = process.env.PORTAL_CDP_URL || "http://127.0.0.1:9222";

function compact(value) {
  return String(value || "").replace(/\s+/g, " ").trim();
}

function parseArgs(values) {
  const flags = { _: [] };
  for (let index = 0; index < values.length; index += 1) {
    const value = values[index];
    if (!value.startsWith("-")) {
      flags._.push(value);
      continue;
    }
    const key = value.replace(/^-+/, "");
    const next = values[index + 1];
    if (next === undefined || next.startsWith("-")) flags[key] = true;
    else {
      flags[key] = next;
      index += 1;
    }
  }
  return flags;
}

function isLiepinUrl(value) {
  try {
    const host = new URL(value).hostname.toLowerCase();
    return host === "liepin.com" || host.endsWith(".liepin.com");
  } catch {
    return false;
  }
}

function jobId(value) {
  return value.match(/\/(?:job|a)\/(\d+)\.s?html/i)?.[1] || "";
}

function isRiskControl(text) {
  return /\u5b89\u5168\u9a8c\u8bc1|\u6ed1\u52a8\u9a8c\u8bc1|\u8bf7\u5b8c\u6210\u9a8c\u8bc1|\u8bbf\u95ee\u8fc7\u4e8e\u9891\u7e41|\u8bf7\u8fdb\u884c\u4eba\u673a\u9a8c\u8bc1|security verification/i.test(text);
}

function parseCardText(text) {
  const value = compact(text);
  const lines = String(text || "").split(/\r?\n/).map(compact).filter(Boolean);
  const educationIndex = lines.findIndex((line) => /\u5b66\u5386\u4e0d\u9650|\u5927\u4e13|\u672c\u79d1|\u7855\u58eb|\u535a\u58eb/.test(line));
  return {
    salary: value.match(/\d+(?:\.\d+)?\s*[-~]\s*\d+(?:\.\d+)?\s*[kK](?:\s*[·•]\s*\d+\s*\u85aa)?/)?.[0] || "",
    location: value.match(/【\s*([^】]+)\s*】/)?.[1] || "",
    exp: value.match(/\u7ecf\u9a8c\u4e0d\u9650|\d+\s*[-~]\s*\d+\s*\u5e74|\d+\s*\u5e74\u4ee5\u4e0a|\u5e94\u5c4a\u751f|\u5b9e\u4e60\u751f/)?.[0] || "",
    edu: value.match(/\u5b66\u5386\u4e0d\u9650|\u5927\u4e13|\u7edf\u62db\u672c\u79d1|\u672c\u79d1|\u7855\u58eb|\u535a\u58eb/)?.[0] || "",
    company: educationIndex >= 0 ? lines[educationIndex + 1] || "" : "",
  };
}

async function connect() {
  const browser = await chromium.connectOverCDP(CDP_URL);
  const context = browser.contexts()[0];
  if (!context) throw Object.assign(new Error("No dedicated browser context found"), { code: "USER_BROWSER_CONTEXT_MISSING" });
  return { context };
}

async function getPage(context) {
  return context.pages().find((page) => isLiepinUrl(page.url()) && page.url().includes("/zhaopin/"))
    || context.pages().find((page) => isLiepinUrl(page.url()))
    || null;
}

async function search(flags) {
  const query = String(flags.q || flags.query || flags._[0] || "").trim();
  const cityCode = String(flags.city || flags["city-code"] || "050020").replace(/\D/g, "") || "050020";
  const salaryCode = String(flags["salary-code"] || "").replace(/\D/g, "");
  const limit = Math.min(Math.max(Number(flags.limit) || 10, 1), 20);
  const pageNumber = Math.max(Number(flags.page) || 1, 1);
  if (!query) throw Object.assign(new Error("Search requires -q <keywords>"), { code: "INVALID_QUERY" });

  const { context } = await connect();
  let page = await context.newPage();
  let ownsPage = true;
  try {
    const params = new URLSearchParams({ city: cityCode, dq: cityCode, currentPage: String(pageNumber - 1), pageSize: String(limit), key: query });
    if (salaryCode) params.set("salaryCode", salaryCode);
    await page.goto(`https://www.liepin.com/zhaopin/?${params}`, { waitUntil: "domcontentloaded", timeout: 20_000 }).catch(() => {});
    await page.waitForSelector('a[href*="/job/"], a[href*="/a/"]', { timeout: 12_000 }).catch(() => {});
    await page.waitForTimeout(500);

    const text = compact(await page.locator("body").innerText({ timeout: 10_000 }).catch(() => ""));
    if (isRiskControl(text)) {
      throw Object.assign(new Error("Liepin requires manual verification"), {
        code: "RISK_CONTROL",
        recoveryAction: "\u730e\u8058\u5f53\u524d\u8981\u6c42\u4eba\u5de5\u5b89\u5168\u9a8c\u8bc1\u3002\u8bf7\u5728\u4e13\u7528 Chrome \u5b8c\u6210\u9a8c\u8bc1\u540e\u518d\u8bd5\uff1b\u5e94\u7528\u4e0d\u4f1a\u7ed5\u8fc7\u9a8c\u8bc1\u3002",
      });
    }

    const rawJobs = await page.locator('a[href*="/job/"], a[href*="/a/"]').evaluateAll((anchors) => anchors.map((anchor) => {
      const href = anchor.href;
      const id = (href.match(/\/(?:job|a)\/(\d+)\.s?html/i) || ["", ""])[1];
      if (!id) return null;
      const card = anchor.closest('[class*="job-card"]') || anchor.parentElement || anchor;
      const anchorText = (anchor.innerText || "").trim();
      return { id, title: anchorText.split(/\r?\n/)[0]?.trim() || "", text: card.innerText || anchorText, url: href };
    }).filter(Boolean).filter((job) => job.title)).catch(() => []);

    const seen = new Set();
    const results = rawJobs
      .filter((job) => {
        if (seen.has(job.url)) return false;
        seen.add(job.url);
        return true;
      })
      .slice(0, limit)
      .map((job) => ({ ...job, ...parseCardText(job.text), portal: "liepin", source_site: "\u730e\u8058", availability: "unknown" }));

    if (!results.length) {
      throw Object.assign(new Error("Liepin job list unavailable"), {
        code: "JOB_LIST_UNAVAILABLE",
        recoveryAction: "\u672a\u80fd\u8bfb\u53d6\u804c\u4f4d\u5217\u8868\u3002\u8bf7\u786e\u8ba4\u4e13\u7528 Chrome \u7684\u730e\u8058\u641c\u7d22\u9875\u6b63\u5e38\u663e\u793a\u540e\u91cd\u8bd5\uff0c\u6216\u624b\u5de5\u5bfc\u5165 JD\u3002",
      });
    }

    return { results, meta: { count: results.length, page: pageNumber, hasNext: results.length === limit, page_url: page.url(), source: "visible-page", auth: false, cookies_read: false } };
  } finally {
    if (page && ownsPage) await page.close().catch(() => {});
  }
}

async function detail(rawUrl) {
  const targetId = jobId(rawUrl);
  if (!targetId || !isLiepinUrl(rawUrl)) throw Object.assign(new Error("Invalid Liepin job URL"), { code: "INVALID_URL" });

  const { context } = await connect();
  let page = context.pages().find((candidate) => jobId(candidate.url()) === targetId) || await getPage(context);
  let ownsPage = false;
  try {
    if (!page) {
      page = await context.newPage();
      ownsPage = true;
    }
    if (jobId(page.url()) !== targetId) await page.goto(rawUrl, { waitUntil: "domcontentloaded", timeout: 15_000 }).catch(() => {});
    await page.waitForTimeout(1_000);
    if (jobId(page.url()) !== targetId) {
      throw Object.assign(new Error("Liepin redirected away from job detail"), {
        code: "DETAIL_REDIRECTED",
        recoveryAction: "\u730e\u8058\u672a\u4fdd\u6301\u5728\u76ee\u6807\u804c\u4f4d\u9875\u3002\u8bf7\u5728\u4e13\u7528 Chrome \u4ece\u641c\u7d22\u7ed3\u679c\u624b\u52a8\u6253\u5f00\u8be5\u804c\u4f4d\u540e\u91cd\u8bd5\u3002",
      });
    }

    const text = compact(await page.locator("body").innerText({ timeout: 10_000 }).catch(() => ""));
    if (isRiskControl(text)) {
      throw Object.assign(new Error("Liepin requires manual verification"), {
        code: "RISK_CONTROL",
        recoveryAction: "\u730e\u8058\u5f53\u524d\u8981\u6c42\u4eba\u5de5\u5b89\u5168\u9a8c\u8bc1\u3002\u8bf7\u5728\u4e13\u7528 Chrome \u5b8c\u6210\u540e\u518d\u91cd\u8bd5\uff1b\u5e94\u7528\u4e0d\u4f1a\u7ed5\u8fc7\u9a8c\u8bc1\u3002",
      });
    }

    const heading = compact(await page.locator("h1").first().innerText({ timeout: 4_000 }).catch(() => ""));
    const visibleTitle = compact(text.match(/\u6295\u8bc9\u5efa\u8bae\s+(.+?)\s+\d+(?:\.\d+)?\s*[-~]\s*\d+(?:\.\d+)?\s*[kK]/)?.[1] || "");
    const title = visibleTitle || (heading.startsWith("【") ? "" : heading) || compact(await page.title().catch(() => "")).replace(/[-_|].*$/, "").trim();
    const description = compact(text.match(/(?:\u804c\u4f4d\u63cf\u8ff0|\u804c\u4f4d\u4ecb\u7ecd)\s+([\s\S]*?)(?=\s+(?:\u5176\u4ed6\u4fe1\u606f|\u516c\u53f8\u4ecb\u7ecd|\u516c\u53f8\u4fe1\u606f|\u804c\u4f4d\u53d1\u5e03\u8005|\u5de5\u4f5c\u5730\u5740|\u76f8\u4f3c\u804c\u4f4d|\u5b89\u5168\u63d0\u793a)|$)/)?.[1] || "").slice(0, 12_000);
    if (!description || description.length < 40) {
      throw Object.assign(new Error("Liepin job description unavailable"), {
        code: "DETAIL_UNAVAILABLE",
        recoveryAction: "\u672a\u80fd\u8bfb\u53d6\u5b8c\u6574 JD\u3002\u8bf7\u786e\u8ba4\u804c\u4f4d\u9875\u5df2\u5b8c\u6574\u52a0\u8f7d\uff0c\u6216\u590d\u5236/\u4e0a\u4f20 JD \u540e\u7ee7\u7eed\u5206\u6790\u3002",
      });
    }
    const resolvedUrl = isLiepinUrl(page.url()) && jobId(page.url()) === targetId
      ? page.url()
      : rawUrl;
    return { title, description, url: resolvedUrl, cookies_read: false };
  } finally {
    if (page && ownsPage) await page.close().catch(() => {});
  }
}

async function main() {
  const [command = "status", ...rest] = process.argv.slice(2);
  const flags = parseArgs(rest);
  const result = command === "search"
    ? await search(flags)
    : command === "detail"
      ? await detail(String(flags.url || flags._[0] || ""))
      : { status: "ready", source: "dedicated-chrome-cdp", auth: false, cookies_read: false };
  console.log(JSON.stringify(result));
  setImmediate(() => process.exit(0));
}

main().catch((error) => {
  console.log(JSON.stringify({
    code: error.code || "LIEPIN_READONLY_FAILED",
    error: error.message,
    recovery_action: error.recoveryAction || "\u8bf7\u5728\u4e13\u7528 Chrome \u6253\u5f00\u730e\u8058\u804c\u4f4d\u9875\uff0c\u6216\u6539\u4e3a\u590d\u5236/\u4e0a\u4f20 JD\u3002",
  }));
  setImmediate(() => process.exit(1));
});
