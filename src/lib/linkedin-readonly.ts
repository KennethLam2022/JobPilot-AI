import { fetch, ProxyAgent } from "undici";

const SEARCH_URL = "https://www.linkedin.com/jobs-guest/jobs/api/seeMoreJobPostings/search";
const DETAIL_URL = "https://www.linkedin.com/jobs-guest/jobs/api/jobPosting";
const headers = {
  "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/124 Safari/537.36",
  Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
  "Accept-Language": "en-US,en;q=0.9",
  "X-Requested-With": "XMLHttpRequest",
};

function decode(value: string) {
  return value.replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, "\"").replace(/&#39;/g, "'").replace(/&nbsp;/g, " ");
}

function clean(value: string) {
  return decode(value.replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim();
}

async function getHtml(url: string, proxy: string) {
  const dispatcher = new ProxyAgent(proxy);
  try {
    for (let attempt = 0; attempt < 3; attempt += 1) {
      const response = await fetch(url, { headers, dispatcher, signal: AbortSignal.timeout(15_000) });
      if ((response.status === 429 || response.status >= 500) && attempt < 2) {
        await new Promise((resolve) => setTimeout(resolve, 600 * (attempt + 1)));
        continue;
      }
      if (response.status === 404) return "";
      if (!response.ok) throw new Error(`LinkedIn request failed: ${response.status}`);
      return await response.text();
    }
    return "";
  } finally {
    await dispatcher.close();
  }
}

function workplaceFlag(value?: string) {
  return value === "remote" ? "2" : value === "hybrid" ? "3" : value === "onsite" ? "1" : "";
}

function jobId(value: string) {
  return value.match(/urn:li:jobPosting:(\d+)/)?.[1] || value.match(/-(\d{6,})(?:\?|$)/)?.[1] || value.match(/\/(\d{6,})(?:\?|$)/)?.[1] || value.match(/^\d{6,}$/)?.[0] || "";
}

function descriptionBlock(html: string) {
  const start = html.search(/<div[^>]*class="[^"]*(?:show-more-less-html__markup|description__text)[^"]*"[^>]*>/i);
  if (start < 0) return "";
  const afterOpen = html.indexOf(">", start) + 1;
  let depth = 1;
  let cursor = afterOpen;
  while (depth > 0 && cursor < html.length) {
    const open = html.indexOf("<div", cursor);
    const close = html.indexOf("</div>", cursor);
    if (close < 0) break;
    if (open >= 0 && open < close) { depth += 1; cursor = open + 4; }
    else { depth -= 1; cursor = close + 6; }
  }
  return clean(html.slice(afterOpen, cursor - 6).replace(/<\s*br\s*\/?>/gi, "\n").replace(/<\/(p|li|div|h\d)>/gi, "\n"));
}

export async function searchLinkedIn(input: { query?: string; location: string; jobage?: number; remote?: string; page: number; limit: number; proxy: string }) {
  const params = new URLSearchParams({ location: input.location, start: String((input.page - 1) * input.limit) });
  if (input.query) params.set("keywords", input.query);
  if (input.jobage && input.jobage > 0) params.set("f_TPR", `r${Math.min(input.jobage, 30) * 86400}`);
  const workType = workplaceFlag(input.remote);
  if (workType) params.set("f_WT", workType);
  const html = await getHtml(`${SEARCH_URL}?${params}`, input.proxy);
  const results = html.split(/data-entity-urn="urn:li:jobPosting:/).slice(1).map((chunk) => {
    const id = chunk.match(/^(\d+)/)?.[1] || "";
    const title = clean(chunk.match(/class="base-search-card__title"[^>]*>([\s\S]*?)<\/h3>/i)?.[1] || "");
    const company = clean(chunk.match(/class="base-search-card__subtitle"[^>]*>([\s\S]*?)<\/h4>/i)?.[1] || "");
    const location = clean(chunk.match(/class="job-search-card__location"[^>]*>([\s\S]*?)<\/span>/i)?.[1] || "");
    const url = decode(chunk.match(/class="base-card__full-link[^"]*"[^>]*href="([^"]+)"/i)?.[1] || "").split("?")[0] || `https://www.linkedin.com/jobs/view/${id}`;
    return { id, title, company, location, url, portal: "linkedin" };
  }).filter((job) => job.id && job.title).slice(0, input.limit);
  return { results, meta: { count: results.length, page: input.page, hasNext: results.length === input.limit, source: "linkedin-public-readonly" } };
}

export async function detailLinkedIn(input: { id: string; proxy: string }) {
  const id = jobId(input.id);
  if (!id) throw Object.assign(new Error("Invalid LinkedIn job ID"), { code: "INVALID_JOB_ID" });
  const html = await getHtml(`${DETAIL_URL}/${id}`, input.proxy);
  if (!html) throw Object.assign(new Error("Job not found"), { code: "DETAIL_EMPTY" });
  const title = clean(html.match(/class="(?:top-card-layout__title|topcard__title)[^"]*"[^>]*>([\s\S]*?)<\/h[12]>/i)?.[1] || "");
  const company = clean(html.match(/class="topcard__org-name-link[^"]*"[^>]*>([\s\S]*?)<\/a>/i)?.[1] || "");
  const location = clean(html.match(/class="topcard__flavor topcard__flavor--bullet"[^>]*>([\s\S]*?)<\/span>/i)?.[1] || "");
  const description = descriptionBlock(html);
  if (!description) throw Object.assign(new Error("Job description unavailable"), { code: "DETAIL_EMPTY" });
  return { id, title, company, location, description, url: `https://www.linkedin.com/jobs/view/${id}`, portal: "linkedin" };
}
