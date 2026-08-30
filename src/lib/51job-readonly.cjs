const { chromium } = require("playwright");
const CDP_URL = process.env.PORTAL_CDP_URL || process.env.JOB51_CDP_URL || "http://127.0.0.1:9222";
const HOST_SUFFIX = "51job.com";

function is51jobUrl(url) {
  try {
    const host = new URL(url).hostname.toLowerCase().replace(/\.$/, "");
    return host === HOST_SUFFIX || host.endsWith(`.${HOST_SUFFIX}`);
  } catch { return false; }
}

function compact(value) { return String(value || "").replace(/\s+/g, " ").trim(); }

function parseArgs(values) {
  const flags = { _: [] };
  for (let index = 0; index < values.length; index += 1) {
    const value = values[index];
    if (!value.startsWith("-")) { flags._.push(value); continue; }
    const key = value.replace(/^-+/, "");
    const next = values[index + 1];
    if (next === undefined || next.startsWith("-")) flags[key] = true;
    else { flags[key] = next; index += 1; }
  }
  return flags;
}

function normalizeItem(item) {
  return {
    id: String(item.jobId || ""),
    title: item.jobName || "",
    salary: item.provideSalaryString || "",
    location: item.jobAreaString || "",
    exp: item.workYearString || "",
    edu: item.degreeString || "",
    company: item.companyName || "",
    industry: item.industryType1Str || "",
    tags: Array.isArray(item.jobTags) ? item.jobTags : [],
    description: compact(item.jobDescribe || ""),
    url: item.jobHref || "",
    portal: "51job",
    source_site: "51job",
    availability: item.isExpire ? "offline" : "unknown",
  };
}

function parseCardText(value) {
  const text = compact(value);
  return {
    salary: text.match(/(?:面议|\d+(?:\.\d+)?(?:\s*[-~]\s*\d+(?:\.\d+)?)?\s*(?:千|万|K|k)(?:\s*[·.]\s*\d+薪)?)/)?.[0] || "",
    exp: text.match(/(?:经验不限|应届生|\d+\s*[-~]\s*\d+年|\d+年以上)/)?.[0] || "",
    edu: text.match(/(?:学历不限|大专|本科|硕士|博士)/)?.[0] || "",
  };
}

function recoveryFor(code) {
  if (code === "RISK_CONTROL") return "51job 当前要求人工安全验证。请在专用 Chrome 中完成验证后再重试；JobPilot AI 不会绕过验证。";
  if (code === "AUTH_REQUIRED") return "请先点击“打开专用 Chrome”，在 51job 中完成登录后重试。";
  return "请点击“打开专用 Chrome”，在 51job 中登录并确认职位页面可正常访问后重试；也可手工导入 JD。";
}

function requiresManualAction(text) { return /滑动验证|请按住滑块|安全验证|访问验证|访问过于频繁|请进行验证/.test(text); }
function hasJobContent(text) { return /职位|招聘|岗位|工作职责|职位描述|任职要求/.test(text); }

async function readJobDescription(page) {
  const selectors = [".bmsg.job_msg.inbox", ".job_msg", ".job-intro", ".job-detail", "[class*='job-detail']", "[class*='job_msg']"];
  for (const selector of selectors) {
    const texts = await page.locator(selector).allTextContents().catch(() => []);
    const description = texts.map(compact).find((text) => text.length >= 80 && hasJobContent(text));
    if (description) return description;
  }
  return "";
}

async function connect() {
  const browser = await chromium.connectOverCDP(CDP_URL);
  const context = browser.contexts()[0];
  if (!context) throw Object.assign(new Error("No dedicated browser context found"), { code: "USER_BROWSER_CONTEXT_MISSING" });
  return { context };
}

async function status() {
  try {
    const { context } = await connect();
    const page = context.pages().find((candidate) => is51jobUrl(candidate.url()));
    if (!page) return { status: "not_configured", code: "AUTH_REQUIRED", recovery_action: recoveryFor("AUTH_REQUIRED") };
    const visibleText = compact(await page.locator("body").innerText({ timeout: 5000 }).catch(() => ""));
    const pageHeader = visibleText.slice(0, 1600);
    if (requiresManualAction(visibleText)) return { status: "not_configured", code: "RISK_CONTROL", recovery_action: recoveryFor("RISK_CONTROL") };
    if (!visibleText) return { status: "not_configured", code: "SESSION_NOT_VERIFIABLE", recovery_action: recoveryFor("SESSION_NOT_VERIFIABLE") };
    const loggedOut = /登录\s*\/\s*注册|微信扫码登录|手机号码登录|密码登录/.test(pageHeader);
    const authenticatedUi = /我的简历|个人中心|退出登录|投递记录|消息中心/.test(pageHeader);
    if (loggedOut && !authenticatedUi) return { status: "not_configured", code: "AUTH_REQUIRED", recovery_action: recoveryFor("AUTH_REQUIRED") };
    return { status: "configured", source: "dedicated-chrome-cdp", cookies_read: false };
  } catch (error) {
    return { status: "not_configured", code: error.code || "CDP_UNAVAILABLE", recovery_action: recoveryFor(error.code) };
  }
}

async function statusV2() {
  try {
    const { context } = await connect();
    const page = context.pages().find((candidate) => is51jobUrl(candidate.url()));
    if (!page) return { status: "not_configured", auth_state: "page_missing", browser_ready: true, page_ready: false, can_search: false, code: "DOMAIN_TAB_MISSING", recovery_action: "请通过打开专用 Chrome 打开 51job 页面后刷新状态。" };
    const visibleText = compact(await page.locator("body").innerText({ timeout: 5000 }).catch(() => ""));
    if (requiresManualAction(visibleText)) return { status: "not_configured", auth_state: "risk_control", browser_ready: true, page_ready: true, can_search: false, code: "RISK_CONTROL", recovery_action: recoveryFor("RISK_CONTROL") };
    if (!visibleText) return { status: "unknown", auth_state: "auth_unknown", browser_ready: true, page_ready: true, can_search: true, code: "SESSION_NOT_VERIFIABLE", recovery_action: "已找到 51job 页面，但内容仍在加载；可刷新状态，或直接尝试只读搜索。" };
    const pageHeader = visibleText.slice(0, 2400);
    const loggedOut = /登录\s*\/\s*注册|微信扫码登录|手机号码登录|密码登录/.test(pageHeader);
    const authenticatedUi = /我的简历|个人中心|退出登录|投递记录|消息中心/.test(visibleText);
    if (loggedOut && !authenticatedUi) return { status: "not_configured", auth_state: "login_required", browser_ready: true, page_ready: true, can_search: false, code: "AUTH_REQUIRED", recovery_action: recoveryFor("AUTH_REQUIRED") };
    if (authenticatedUi) return { status: "configured", auth_state: "authenticated", browser_ready: true, page_ready: true, can_search: true, source: "dedicated-chrome-cdp", cookies_read: false };
    return { status: "unknown", auth_state: "auth_unknown", browser_ready: true, page_ready: true, can_search: true, code: "AUTH_STATE_UNKNOWN", recovery_action: "已连接 51job 页面，但登录文案无法稳定判定；允许直接尝试只读搜索。" };
  } catch (error) {
    return { status: "not_configured", auth_state: "browser_unavailable", browser_ready: false, page_ready: false, can_search: false, code: error.code || "CDP_UNAVAILABLE", recovery_action: recoveryFor(error.code) };
  }
}

async function search(flags) {
  const query = String(flags.q || flags.query || flags._[0] || "").trim();
  const cityCode = String(flags["city-code"] || flags.cityCode || "030200").replace(/\D/g, "").slice(0, 8) || "000000";
  const limit = Math.min(Math.max(Number(flags.limit) || 10, 1), 20);
  const pageNumber = Math.max(Number(flags.page) || 1, 1);
  if (!query) throw Object.assign(new Error("Search requires -q <keywords>"), { code: "INVALID_QUERY" });
  let page;
  let ownsPage = false;
  try {
    const { context } = await connect();
    page = await context.newPage();
    ownsPage = true;
    const searchResponse = page.waitForResponse((response) => /\/api\/job\/search-pc(?:\?|$)/.test(response.url()), { timeout: 15_000 }).catch(() => null);
    const url = `https://we.51job.com/pc/search?keyword=${encodeURIComponent(query)}&jobArea=${encodeURIComponent(cityCode)}&searchType=2&sortType=0&pageNum=${pageNumber}`;
    await page.goto(url, { waitUntil: "domcontentloaded", timeout: 30000 }).catch(() => {});
    const response = await searchResponse;
    let payload = null;
    if (response) {
      try {
        const data = await response.json();
        if (Array.isArray(data?.resultbody?.job?.items)) payload = data;
      } catch {}
    }
    await page.waitForTimeout(1000);
    const visibleText = compact(await page.locator("body").innerText().catch(() => ""));
    if (requiresManualAction(visibleText)) throw Object.assign(new Error("51job requires manual verification"), { code: "RISK_CONTROL", recoveryAction: recoveryFor("RISK_CONTROL") });
    if (payload && pageNumber === 1) {
      const items = payload.resultbody.job.items.map(normalizeItem).filter((job) => job.title && job.url).slice(0, limit);
      const total = payload.resultbody.job.totalCount || 0;
      return { results: items, meta: { count: items.length, total, page: pageNumber, hasNext: total > 0 ? pageNumber * limit < total : items.length === limit, page_url: page.url(), source: "network-response", auth: true, cookies_read: false } };
    }
    const rawJobs = await page.locator('a[href*="51job.com"]').evaluateAll((anchors) => anchors.map((anchor) => {
      const href = anchor.href;
      if (!/jobs\.51job\.com\/[^/]+\/\d{6,}\.html|jobdetail/.test(href)) return null;
      let card = anchor;
      for (let depth = 0; depth < 7 && card.parentElement; depth += 1) {
        card = card.parentElement;
        if ((card.innerText || "").length > 100) break;
      }
      return { url: href, title: (anchor.innerText || "").trim(), text: (card.innerText || anchor.innerText || "").trim() };
    }).filter(Boolean).filter((item) => item.title && item.title.length >= 2)).catch(() => []);
    const seen = new Set();
    const results = rawJobs.filter((job) => {
      if (seen.has(job.url)) return false;
      seen.add(job.url);
      return true;
    }).slice(0, limit).map((job) => ({ id: (job.url.match(/\d{6,}/) || [job.url])[0], title: job.title, company: "", description: compact(job.text), url: job.url, portal: "51job", source_site: "51job", availability: "unknown", location: "", ...parseCardText(job.text) }));
    if (!results.length) {
      const code = hasJobContent(visibleText) ? "JOB_LIST_UNAVAILABLE" : "AUTH_REQUIRED";
      throw Object.assign(new Error("51job job list unavailable"), { code, recoveryAction: recoveryFor(code) });
    }
    return { results, meta: { count: results.length, total: null, page: pageNumber, hasNext: results.length === limit, page_url: page.url(), source: "visible-page", auth: true, cookies_read: false } };
  } finally {
    if (page && ownsPage) await page.close().catch(() => {});
  }
}

async function detail(flags) {
  const url = String(flags.url || flags._[0] || "").trim();
  if (!is51jobUrl(url)) throw Object.assign(new Error("detail requires a 51job job URL"), { code: "INVALID_URL" });
  let page;
  let ownsPage = false;
  try {
    const { context } = await connect();
    page = context.pages().find((candidate) => candidate.url() === url) || context.pages().find((candidate) => is51jobUrl(candidate.url()));
    if (!page) { page = await context.newPage(); ownsPage = true; }
    if (page.url() !== url) await page.goto(url, { waitUntil: "domcontentloaded", timeout: 30000 }).catch(() => {});
    await page.waitForTimeout(2200);
    const body = await page.locator("body").innerText().catch(() => "");
    const visibleText = compact(body);
    if (requiresManualAction(visibleText)) throw Object.assign(new Error("51job requires manual verification"), { code: "RISK_CONTROL", recoveryAction: recoveryFor("RISK_CONTROL") });
    const description = await readJobDescription(page);
    const headings = await page.locator("h1").allTextContents().catch(() => []);
    const title = headings.map(compact).find((value) => value && !/APP/i.test(value)) || compact(await page.title().catch(() => "")).replace(/[-_|].*$/, "").trim();
    if (!hasJobContent(visibleText)) throw Object.assign(new Error("51job job detail unavailable"), { code: "DETAIL_UNAVAILABLE", recoveryAction: "未能从当前页面读取完整 JD。请在官方职位页复制 JD，或上传 Word/PDF/图片后继续分析。" });
    const extractedDescription = description || visibleText.slice(0, 12000);
    return { id: (url.match(/\d{6,}/) || [url])[0], url, title, description: extractedDescription, portal: "51job", source_site: "51job", availability: "unknown", cookies_read: false };
  } finally {
    if (page && ownsPage) await page.close().catch(() => {});
  }
}

async function main() {
  const [command = "status", ...rest] = process.argv.slice(2);
  const flags = parseArgs(rest);
  const result = command === "search" ? await search(flags) : command === "detail" ? await detail(flags) : await statusV2();
  console.log(JSON.stringify(result));
  setImmediate(() => process.exit(0));
}

main().catch((error) => {
  console.log(JSON.stringify({ status: "error", code: error.code || "JOB51_READONLY_FAILED", error: error.message, recovery_action: error.recoveryAction || recoveryFor(error.code) }));
  setImmediate(() => process.exit(1));
});
