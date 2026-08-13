const { chromium } = require("playwright");
const CDP_URL = process.env.PORTAL_CDP_URL || process.env.ZHILIAN_CDP_URL || "http://127.0.0.1:9222";
const HOST_SUFFIX = "zhaopin.com";

function isZhilianUrl(url) {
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

function parseCardText(value) {
  const text = compact(value);
  return {
    salary: text.match(/(?:面议|\d+(?:\.\d+)?(?:\s*[-~]\s*\d+(?:\.\d+)?)?\s*(?:千|万|K|k)(?:\s*[·.]\s*\d+薪)?)/)?.[0] || "",
    exp: text.match(/(?:经验不限|应届生|\d+\s*[-~]\s*\d+年|\d+年以上)/)?.[0] || "",
    edu: text.match(/(?:学历不限|大专|本科|硕士|博士)/)?.[0] || "",
    location: text.match(/(?:北京|上海|广州|深圳|杭州|成都|武汉|南京|苏州|天津|重庆|西安|长沙|厦门|佛山|东莞)[^\s·|]*/)?.[0] || "",
  };
}

async function connect() {
  const browser = await chromium.connectOverCDP(CDP_URL);
  const context = browser.contexts()[0];
  if (!context) throw Object.assign(new Error("No dedicated browser context found"), { code: "USER_BROWSER_CONTEXT_MISSING" });
  return { context };
}

function recoveryFor(code) {
  if (code === "RISK_CONTROL") return "智联招聘当前要求人工安全验证。请在专用 Chrome 中完成验证后再重试；JobPilot AI 不会绕过验证。";
  if (code === "AUTH_REQUIRED") return "请先点击“打开专用 Chrome”，在智联招聘中完成登录后重试。";
  return "请点击“打开专用 Chrome”，在智联招聘中登录并确认职位页面可正常访问后重试；也可手工导入 JD。";
}

function requiresManualAction(text) { return /安全验证|滑动验证|访问频繁|操作过于频繁|请完成验证/.test(text); }
function hasJobContent(text) { return /职位|岗位|招聘|工作职责|岗位职责|任职要求/.test(text); }

async function status() {
  try {
    const { context } = await connect();
    const page = context.pages().find((candidate) => isZhilianUrl(candidate.url()));
    if (!page) return { status: "not_configured", code: "AUTH_REQUIRED", recovery_action: recoveryFor("AUTH_REQUIRED") };
    const visibleText = compact(await page.locator("body").innerText({ timeout: 5000 }).catch(() => ""));
    const pageHeader = visibleText.slice(0, 1600);
    if (requiresManualAction(visibleText)) return { status: "not_configured", code: "RISK_CONTROL", recovery_action: recoveryFor("RISK_CONTROL") };
    if (!visibleText) return { status: "not_configured", code: "SESSION_NOT_VERIFIABLE", recovery_action: recoveryFor("SESSION_NOT_VERIFIABLE") };
    const loggedOut = /登录\s*\/\s*注册|扫码快捷登录|验证码登录/.test(pageHeader);
    const authenticatedUi = /我的简历|个人中心|退出登录|我的投递|在线沟通/.test(pageHeader);
    if (loggedOut && !authenticatedUi) return { status: "not_configured", code: "AUTH_REQUIRED", recovery_action: recoveryFor("AUTH_REQUIRED") };
    return { status: "configured", source: "dedicated-chrome-cdp", cookies_read: false };
  } catch (error) {
    return { status: "not_configured", code: error.code || "CDP_UNAVAILABLE", recovery_action: recoveryFor(error.code) };
  }
}

async function statusV2() {
  try {
    const { context } = await connect();
    const page = context.pages().find((candidate) => isZhilianUrl(candidate.url()));
    if (!page) return { status: "not_configured", auth_state: "page_missing", browser_ready: true, page_ready: false, can_search: false, code: "DOMAIN_TAB_MISSING", recovery_action: "请通过打开专用 Chrome 打开智联招聘页面后刷新状态。" };
    const visibleText = compact(await page.locator("body").innerText({ timeout: 5000 }).catch(() => ""));
    if (requiresManualAction(visibleText)) return { status: "not_configured", auth_state: "risk_control", browser_ready: true, page_ready: true, can_search: false, code: "RISK_CONTROL", recovery_action: recoveryFor("RISK_CONTROL") };
    if (!visibleText) return { status: "unknown", auth_state: "auth_unknown", browser_ready: true, page_ready: true, can_search: true, code: "SESSION_NOT_VERIFIABLE", recovery_action: "已找到智联招聘页面，但内容仍在加载；可刷新状态，或直接尝试只读搜索。" };
    const pageHeader = visibleText.slice(0, 2400);
    const loggedOut = /登录\s*\/\s*注册|扫码快捷登录|验证码登录/.test(pageHeader);
    const authenticatedUi = /我的简历|个人中心|退出登录|我的投递|在线沟通/.test(visibleText);
    if (loggedOut && !authenticatedUi) return { status: "not_configured", auth_state: "login_required", browser_ready: true, page_ready: true, can_search: false, code: "AUTH_REQUIRED", recovery_action: recoveryFor("AUTH_REQUIRED") };
    if (authenticatedUi) return { status: "configured", auth_state: "authenticated", browser_ready: true, page_ready: true, can_search: true, source: "dedicated-chrome-cdp", cookies_read: false };
    return { status: "unknown", auth_state: "auth_unknown", browser_ready: true, page_ready: true, can_search: true, code: "AUTH_STATE_UNKNOWN", recovery_action: "已连接智联招聘页面，但登录文案无法稳定判定；允许直接尝试只读搜索。" };
  } catch (error) {
    return { status: "not_configured", auth_state: "browser_unavailable", browser_ready: false, page_ready: false, can_search: false, code: error.code || "CDP_UNAVAILABLE", recovery_action: recoveryFor(error.code) };
  }
}

async function search(flags) {
  const query = String(flags.q || flags.query || flags._[0] || "").trim();
  const cityCode = String(flags["city-code"] || flags.cityCode || "763").replace(/\D/g, "").slice(0, 8) || "0";
  const limit = Math.min(Math.max(Number(flags.limit) || 10, 1), 20);
  if (!query) throw Object.assign(new Error("Search requires -q <keywords>"), { code: "INVALID_QUERY" });
  let page;
  let ownsPage = false;
  try {
    const { context } = await connect();
    page = context.pages().find((candidate) => isZhilianUrl(candidate.url()));
    if (!page) { page = await context.newPage(); ownsPage = true; }
    await page.goto(`https://sou.zhaopin.com/?kw=${encodeURIComponent(query)}&jl=${encodeURIComponent(cityCode)}`, { waitUntil: "domcontentloaded", timeout: 30000 }).catch(() => {});
    await page.waitForTimeout(3000);
    const visibleText = compact(await page.locator("body").innerText().catch(() => ""));
    if (requiresManualAction(visibleText)) throw Object.assign(new Error("Zhilian requires manual verification"), { code: "RISK_CONTROL", recoveryAction: recoveryFor("RISK_CONTROL") });
    const rawJobs = await page.locator('a[href*="/jobdetail/"]').evaluateAll((anchors) => anchors.map((anchor) => {
      let card = anchor;
      for (let depth = 0; depth < 7 && card.parentElement; depth += 1) {
        card = card.parentElement;
        if ((card.innerText || "").length > 100) break;
      }
      const companyLink = card.querySelector('a[href*="/companydetail/"]');
      return { url: anchor.href, title: (anchor.innerText || "").trim(), company: (companyLink?.innerText || "").trim(), text: (card.innerText || anchor.innerText || "").trim() };
    }).filter((item) => item.url && item.title && item.title.length >= 2)).catch(() => []);
    const seen = new Set();
    const results = rawJobs.filter((job) => {
      if (seen.has(job.url)) return false;
      seen.add(job.url);
      return true;
    }).slice(0, limit).map((job) => ({ id: job.url, title: job.title, company: job.company, description: compact(job.text), url: job.url, portal: "zhilian", source_site: "智联招聘", availability: "unknown", ...parseCardText(job.text) }));
    if (!results.length) {
      const code = hasJobContent(visibleText) ? "JOB_LIST_UNAVAILABLE" : "AUTH_REQUIRED";
      throw Object.assign(new Error("Zhilian job list unavailable"), { code, recoveryAction: recoveryFor(code) });
    }
    return { results, meta: { count: results.length, page_url: page.url(), source: "visible-page", auth: true, cookies_read: false } };
  } finally {
    if (page && ownsPage) await page.close().catch(() => {});
  }
}

async function detail(flags) {
  const url = String(flags.url || flags._[0] || "").trim();
  if (!isZhilianUrl(url)) throw Object.assign(new Error("detail requires a Zhilian job URL"), { code: "INVALID_URL" });
  let page;
  let ownsPage = false;
  try {
    const { context } = await connect();
    page = context.pages().find((candidate) => candidate.url() === url) || context.pages().find((candidate) => isZhilianUrl(candidate.url()));
    if (!page) { page = await context.newPage(); ownsPage = true; }
    if (page.url() !== url) await page.goto(url, { waitUntil: "domcontentloaded", timeout: 30000 }).catch(() => {});
    await page.waitForTimeout(1800);
    const body = await page.locator("body").innerText().catch(() => "");
    const visibleText = compact(body);
    if (requiresManualAction(visibleText)) throw Object.assign(new Error("Zhilian requires manual verification"), { code: "RISK_CONTROL", recoveryAction: recoveryFor("RISK_CONTROL") });
    const title = compact(await page.locator("h1").first().innerText().catch(() => "")) || compact(await page.title().catch(() => "")).replace(/[-|].*$/, "").trim();
    if (!hasJobContent(visibleText)) throw Object.assign(new Error("Zhilian job detail unavailable"), { code: "DETAIL_UNAVAILABLE", recoveryAction: "未能从当前页面读取完整 JD。请在官方职位页复制 JD，或上传 Word/PDF/图片后继续分析。" });
    return { id: url, url, title, description: compact(body).slice(0, 12000), portal: "zhilian", source_site: "智联招聘", availability: "unknown", cookies_read: false };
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
  console.log(JSON.stringify({ status: "error", code: error.code || "ZHILIAN_READONLY_FAILED", error: error.message, recovery_action: error.recoveryAction || recoveryFor(error.code) }));
  setImmediate(() => process.exit(1));
});
