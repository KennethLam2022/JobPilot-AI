const { chromium } = require("playwright");

const CDP_URL = process.env.BOSS_CDP_URL || "http://127.0.0.1:9222";
const HOST_SUFFIX = "zhipin.com";
const KNOWN_CITY_CODES = { 广州: "101280100", 深圳: "101280600", 北京: "101010100", 上海: "101020100", 杭州: "101210100", 成都: "101270100" };

function isBossUrl(value) {
  try {
    const host = new URL(value).hostname.toLowerCase().replace(/\.$/, "");
    return host === HOST_SUFFIX || host.endsWith(`.${HOST_SUFFIX}`);
  } catch {
    return false;
  }
}

function compact(value) {
  return String(value || "").replace(/\s+/g, " ").trim();
}

function normalizeCityName(value) {
  return String(value || "").trim().replace(/市$/, "");
}

function findCityCode(value, target) {
  if (!value || typeof value !== "object") return "";
  if (Array.isArray(value)) {
    for (const item of value) { const code = findCityCode(item, target); if (code) return code; }
    return "";
  }
  const record = value;
  const name = normalizeCityName(record.name || record.cityName || record.displayName || record.areaName);
  const code = String(record.code || record.cityCode || record.id || record.value || "").replace(/\D/g, "");
  if (name === target && code.length >= 5) return code;
  for (const item of Object.values(record)) { const nested = findCityCode(item, target); if (nested) return nested; }
  return "";
}

async function resolveCityCode(cityName) {
  const normalized = normalizeCityName(cityName);
  if (!normalized) return KNOWN_CITY_CODES.广州;
  if (KNOWN_CITY_CODES[normalized]) return KNOWN_CITY_CODES[normalized];
  try {
    const response = await fetch("https://www.zhipin.com/wapi/zpCommon/data/city.json", { headers: { "user-agent": "Mozilla/5.0" }, signal: AbortSignal.timeout(8000) });
    if (!response.ok) return "";
    const code = findCityCode(await response.json(), normalized);
    return code || "";
  } catch {
    return "";
  }
}

function isRiskControl(text) {
  return /\u5b89\u5168\u9a8c\u8bc1|\u6ed1\u52a8\u9a8c\u8bc1|\u8bf7\u5b8c\u6210\u9a8c\u8bc1|\u8bbf\u95ee\u8fc7\u4e8e\u9891\u7e41|security verification|verify you are human/i.test(text);
}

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

function normalizeJob(raw) {
  return {
    id: raw.encryptJobId || "",
    title: raw.jobName || "",
    salary: raw.salaryDesc || "",
    location: [raw.cityName, raw.areaDistrict, raw.businessDistrict].filter(Boolean).join(" "),
    exp: raw.jobExperience || "",
    edu: raw.jobDegree || "",
    company: raw.brandName || "",
    industry: raw.brandIndustry || "",
    welfare: Array.isArray(raw.welfareList) ? raw.welfareList : [],
    url: raw.encryptJobId ? `https://www.zhipin.com/job_detail/${raw.encryptJobId}.html` : "",
    portal: "boss",
    source_site: "BOSS 直聘",
    availability: "unknown",
  };
}

function parseCardText(raw) {
  const text = compact(raw);
  return {
    salary: text.match(/\d+(?:\.\d+)?\s*[-~]\s*\d+(?:\.\d+)?\s*[kK]/)?.[0] || "",
    exp: text.match(/\d+\s*[-~]\s*\d+\s*年|经验不限|应届生/)?.[0] || "",
    edu: text.match(/学历不限|大专|本科|硕士|博士/)?.[0] || "",
  };
}

function detailFromText(text, fallback = {}) {
  const value = compact(text);
  const description = value.match(/职位描述\s+([\s\S]*?)(?=\s+(?:工商信息|公司介绍|工作地址|相似职位|BOSS安全提示)|$)/)?.[1] || value;
  return { ...fallback, description: compact(description).slice(0, 12000) };
}

async function connect() {
  const browser = await chromium.connectOverCDP(CDP_URL);
  const context = browser.contexts()[0];
  if (!context) throw Object.assign(new Error("No user browser context found"), { code: "USER_BROWSER_CONTEXT_MISSING" });
  return { browser, context };
}

async function status() {
  try {
    const { context } = await connect();
    const page = context.pages().find((candidate) => isBossUrl(candidate.url()));
    if (!page) return { status: "not_configured", code: "AUTH_REQUIRED", recovery_action: "请点击“打开专用 Chrome”，在 BOSS 直聘完成登录后重试。" };
    const text = compact(await page.locator("body").innerText({ timeout: 5000 }).catch(() => ""));
    if (isRiskControl(text)) return { status: "not_configured", code: "RISK_CONTROL", recovery_action: "BOSS 当前要求人工安全验证。请在专用 Chrome 完成验证后刷新状态；应用不会绕过验证。" };
    if (!text) return { status: "not_configured", code: "SESSION_NOT_VERIFIABLE", recovery_action: "专用 Chrome 未显示可读取的 BOSS 页面。请重新打开浏览器并手动登录后再试。" };
    return { status: "configured", source: "dedicated-chrome-cdp", cookies_read: false };
  } catch (error) {
    return { status: "not_configured", code: error.code || "CDP_UNAVAILABLE", recovery_action: "请点击“打开专用 Chrome”，在 BOSS 直聘手动登录后重试。" };
  }
}

async function statusV2() {
  try {
    const { context } = await connect();
    const page = context.pages().find((candidate) => isBossUrl(candidate.url()));
    if (!page) return { status: "not_configured", auth_state: "page_missing", browser_ready: true, page_ready: false, can_search: false, code: "DOMAIN_TAB_MISSING", recovery_action: "请通过打开专用 Chrome 打开 BOSS 页面后刷新状态。" };
    const text = compact(await page.locator("body").innerText({ timeout: 5000 }).catch(() => ""));
    if (isRiskControl(text)) return { status: "not_configured", auth_state: "risk_control", browser_ready: true, page_ready: true, can_search: false, code: "RISK_CONTROL", recovery_action: "BOSS 当前要求人工安全验证，请在专用 Chrome 完成后刷新状态。" };
    if (!text) return { status: "unknown", auth_state: "auth_unknown", browser_ready: true, page_ready: true, can_search: true, code: "SESSION_NOT_VERIFIABLE", recovery_action: "已找到 BOSS 页面，但内容仍在加载；可刷新状态，或直接尝试只读搜索。" };
    const loginSignals = /登录|注册|扫码登录|手机号登录|密码登录|立即登录/.test(text.slice(0, 2400));
    const authenticatedSignals = /退出登录|我的简历|个人中心|沟通|投递记录/.test(text);
    if (loginSignals && !authenticatedSignals) return { status: "not_configured", auth_state: "login_required", browser_ready: true, page_ready: true, can_search: false, code: "AUTH_REQUIRED", recovery_action: "请在专用 Chrome 中完成 BOSS 登录后刷新状态。" };
    if (authenticatedSignals) return { status: "configured", auth_state: "authenticated", browser_ready: true, page_ready: true, can_search: true, source: "dedicated-chrome-cdp", cookies_read: false };
    return { status: "unknown", auth_state: "auth_unknown", browser_ready: true, page_ready: true, can_search: true, code: "AUTH_STATE_UNKNOWN", recovery_action: "已连接 BOSS 页面，但登录文案无法稳定判定；允许直接尝试只读搜索。" };
  } catch (error) {
    return { status: "not_configured", auth_state: "browser_unavailable", browser_ready: false, page_ready: false, can_search: false, code: error.code || "CDP_UNAVAILABLE", recovery_action: "请打开专用 Chrome 后重试；应用不会读取登录凭据。" };
  }
}

async function search(flags) {
  const query = String(flags.q || flags.query || flags._[0] || "").trim();
  const requestedCity = normalizeCityName(flags["city-name"] || "");
  const cityCode = requestedCity
    ? await resolveCityCode(requestedCity)
    : String(flags.city || flags["city-code"] || "101280100").replace(/\D/g, "").slice(0, 12) || "101280100";
  const limit = Math.min(Math.max(Number(flags.limit) || 10, 1), 20);
  const pageNumber = Math.max(Number(flags.page) || 1, 1);
  if (!query) throw Object.assign(new Error("Search requires -q <keywords>"), { code: "INVALID_QUERY" });
  if (!cityCode) throw Object.assign(new Error("City code was not found"), { code: "CITY_NOT_FOUND", recoveryAction: `暂未识别“${requestedCity}”对应的 BOSS 城市参数。请检查城市名称后重试。` });
  let page;
  let ownsPage = false;
  try {
    const { context } = await connect();
    page = await context.newPage();
    ownsPage = true;
    let payload;
    const onResponse = async (response) => {
      if (payload || !/joblist\.json|search/i.test(response.url())) return;
      try {
        const data = await response.json();
        if (Array.isArray(data?.zpData?.jobList)) payload = data.zpData;
      } catch {}
    };
    page.on("response", onResponse);
    const urls = [
      `https://www.zhipin.com/web/geek/jobs?query=${encodeURIComponent(query)}&city=${encodeURIComponent(cityCode)}&page=${pageNumber}`,
      `https://www.zhipin.com/web/geek/job?query=${encodeURIComponent(query)}&city=${encodeURIComponent(cityCode)}&page=${pageNumber}`,
    ];
    let usedUrl = "";
    for (const url of urls) {
      await page.goto(url, { waitUntil: "domcontentloaded", timeout: 30000 }).catch(() => {});
      await page.waitForTimeout(3500);
      usedUrl = page.url();
      const count = await page.locator('a[href*="/job_detail/"]').count().catch(() => 0);
      if (payload || count > 0) break;
    }
    page.off("response", onResponse);
    const visibleText = compact(await page.locator("body").innerText().catch(() => ""));
    if (isRiskControl(visibleText)) throw Object.assign(new Error("BOSS requires manual verification"), { code: "RISK_CONTROL", recoveryAction: "BOSS 当前要求人工安全验证。请在专用 Chrome 完成验证后低频重试；应用不会绕过验证。" });
    if (payload) {
      const results = payload.jobList.map(normalizeJob).filter((job) => job.title && job.url).slice(0, limit);
      if (results.length) return { results, meta: { count: results.length, total: payload.resCount || 0, page: pageNumber, hasNext: results.length === limit || Boolean(payload.resCount && pageNumber * limit < payload.resCount), page_url: usedUrl, source: "network-response", auth: true, cookies_read: false } };
    }
    const rawJobs = await page.locator('a[href*="/job_detail/"]').evaluateAll((anchors) => anchors.map((anchor) => {
      let card = anchor;
      for (let depth = 0; depth < 6 && card.parentElement; depth += 1) { card = card.parentElement; if ((card.innerText || "").length > 80) break; }
      const company = card.querySelector('a[href*="/gongsi/"], a[href*="/company/"]');
      return { id: (anchor.getAttribute("href") || "").match(/job_detail\/([A-Za-z0-9_-]+)/)?.[1] || "", title: compact(anchor.innerText), company: compact(company?.innerText), text: compact(card.innerText || anchor.innerText), url: anchor.href };
    }).filter((item) => item.id && item.title && item.url)).catch(() => []);
    const seen = new Set();
    const results = rawJobs.filter((job) => { if (seen.has(job.url)) return false; seen.add(job.url); return true; }).slice(0, limit).map((job) => ({ ...job, ...parseCardText(job.text), portal: "boss", source_site: "BOSS 直聘", availability: "unknown" }));
    if (!results.length) throw Object.assign(new Error("BOSS search redirected or returned no visible jobs"), { code: "SEARCH_REDIRECTED", recoveryAction: "BOSS 搜索入口被重定向或未显示职位。请在专用 Chrome 手动搜索一次后重试，或改为手工导入 JD。" });
    return { results, meta: { count: results.length, total: null, page: pageNumber, hasNext: results.length === limit, page_url: usedUrl, source: "visible-page", auth: true, cookies_read: false } };
  } finally {
    if (page && ownsPage) await page.close().catch(() => {});
  }
}

async function detail(flags) {
  const raw = String(flags.url || flags._[0] || "").trim();
  const jobId = (raw.match(/job_detail\/([A-Za-z0-9_-]+)/) || raw.match(/^([A-Za-z0-9_-]+)$/))?.[1];
  if (!jobId) throw Object.assign(new Error("detail requires a BOSS job URL or ID"), { code: "INVALID_URL" });
  let page;
  let ownsPage = false;
  try {
    const { context } = await connect();
    page = await context.newPage();
    ownsPage = true;
    const url = `https://www.zhipin.com/job_detail/${jobId}.html`;
    if (!page.url().includes(`/job_detail/${jobId}`)) await page.goto(url, { waitUntil: "domcontentloaded", timeout: 30000 }).catch(() => {});
    await page.waitForTimeout(1800);
    if (!page.url().includes(`/job_detail/${jobId}`)) throw Object.assign(new Error("BOSS redirected away from the requested job detail"), { code: "DETAIL_REDIRECTED", recoveryAction: "BOSS 未保持在目标职位详情页，不能确认 JD 内容。请在专用 Chrome 从搜索结果手动打开该职位后重试，或复制 JD 手工导入。" });
    const text = compact(await page.locator("body").innerText().catch(() => ""));
    if (isRiskControl(text)) throw Object.assign(new Error("BOSS requires manual verification"), { code: "RISK_CONTROL", recoveryAction: "BOSS 当前要求人工安全验证。请在专用 Chrome 完成验证后低频重试；应用不会绕过验证。" });
    const title = compact(await page.locator("h1").first().innerText().catch(() => "")) || compact(await page.title().catch(() => "")).replace(/[-_|].*$/, "").trim();
    const result = detailFromText(text, { title, portal: "boss", source_site: "BOSS 直聘", id: jobId, url, cookies_read: false });
    if (!result.description || result.description.length < 40) throw Object.assign(new Error("BOSS job description unavailable"), { code: "DETAIL_UNAVAILABLE", recoveryAction: "未能读取完整 JD。请在官方职位页复制 JD，或上传 Word/PDF/图片后继续分析。" });
    return result;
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
  console.log(JSON.stringify({ status: "error", code: error.code || "BOSS_READONLY_FAILED", error: error.message, recovery_action: error.recoveryAction || "请在专用 Chrome 手动登录或完成安全验证；也可改为手工导入 JD。" }));
  setImmediate(() => process.exit(1));
});
