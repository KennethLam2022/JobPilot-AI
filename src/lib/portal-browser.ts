import { spawn } from "child_process";
import { chromium } from "playwright";
import { existsSync, mkdirSync, rmSync } from "fs";
import { homedir } from "os";
import path from "path";

export type BrowserPortal = "boss" | "zhilian" | "51job" | "liepin";

const portalUrls: Record<BrowserPortal, string> = {
  boss: "https://www.zhipin.com/",
  liepin: "https://www.liepin.com/",
  zhilian: "https://www.zhaopin.com/",
  "51job": "https://www.51job.com/",
};

const port = Number(process.env.PORTAL_CDP_PORT || process.env.BOSS_CDP_PORT || "9222");
function isLoopbackCdpUrl(value: string) {
  try {
    const url = new URL(value);
    return url.protocol === "http:" && ["localhost", "127.0.0.1", "::1", "[::1]"].includes(url.hostname.toLowerCase());
  } catch {
    return false;
  }
}

const configuredCdpUrl = process.env.PORTAL_CDP_URL || process.env.BOSS_CDP_URL;
const cdpUrl = configuredCdpUrl && isLoopbackCdpUrl(configuredCdpUrl) ? configuredCdpUrl.replace(/\/+$/, "") : `http://127.0.0.1:${port}`;

export function portalBrowserCdpUrl() {
  return cdpUrl;
}

const portalHosts: Record<BrowserPortal, RegExp> = {
  boss: /(^|\.)zhipin\.com$/i,
  liepin: /(^|\.)liepin\.com$/i,
  "51job": /(^|\.)51job\.com$/i,
  zhilian: /(^|\.)zhaopin\.com$/i,
};

export async function openPortalUrl(portal: BrowserPortal, value: string) {
  let url: URL;
  try { url = new URL(value); } catch { return { opened: false, code: "INVALID_PORTAL_URL", message: "职位链接无效。" }; }
  if (!(url.protocol === "http:" || url.protocol === "https:") || url.username || url.password || !portalHosts[portal].test(url.hostname)) return { opened: false, code: "INVALID_PORTAL_URL", message: "职位链接不属于对应招聘网站。" };
  const browser = await ensurePortalBrowser(portal);
  if (!browser.ready) return { opened: false, code: "BROWSER_UNAVAILABLE", message: "专用 Chrome 当前不可用，请先打开专用 Chrome。" };
  try {
    const connected = await chromium.connectOverCDP(cdpUrl);
    const context = connected.contexts()[0];
    if (!context) return { opened: false, code: "BROWSER_CONTEXT_MISSING", message: "专用 Chrome 没有可用浏览器会话。" };
    const page = context.pages().find((candidate) => { try { return portalHosts[portal].test(new URL(candidate.url()).hostname); } catch { return false; } }) || await context.newPage();
    await page.goto(url.toString(), { waitUntil: "domcontentloaded", timeout: 30_000 }).catch(() => undefined);
    await page.bringToFront().catch(() => undefined);
    return { opened: true, code: null, message: "已在专用 Chrome 打开职位页面。" };
  } catch { return { opened: false, code: "PORTAL_PAGE_OPEN_FAILED", message: "无法在专用 Chrome 打开职位页面，请稍后重试。" }; }
}
const chromeCandidates = [
  path.join(process.env.ProgramFiles || "C:\\Program Files", "Google", "Chrome", "Application", "chrome.exe"),
  path.join(process.env["ProgramFiles(x86)"] || "C:\\Program Files (x86)", "Google", "Chrome", "Application", "chrome.exe"),
  path.join(process.env.LOCALAPPDATA || path.join(homedir(), "AppData", "Local"), "Google", "Chrome", "Application", "chrome.exe"),
];

function chromePath() {
  return chromeCandidates.find((candidate) => existsSync(candidate)) || null;
}

function profilePath() {
  return path.join(process.env.LOCALAPPDATA || path.join(homedir(), "AppData", "Local"), "ZhihangAI", "boss-chrome-profile");
}

function profileRootPath() {
  return path.join(process.env.LOCALAPPDATA || path.join(homedir(), "AppData", "Local"), "ZhihangAI");
}

export async function portalBrowserRunning() {
  try {
    const response = await fetch(`${cdpUrl}/json/version`, { signal: AbortSignal.timeout(800) });
    return response.ok;
  } catch {
    return false;
  }
}

export async function launchPortalBrowser(portal: BrowserPortal) {
  if (!Number.isInteger(port) || port < 1024 || port > 65535) return { error: "PORTAL_CDP_PORT 配置无效。", code: "INVALID_CDP_PORT" };
  const executable = chromePath();
  if (!executable) return { error: "未找到 Google Chrome。请安装 Chrome 后重试，或改为手工导入 JD。", code: "CHROME_NOT_FOUND" };
  const profile = profilePath();
  mkdirSync(profile, { recursive: true });
  const alreadyRunning = await portalBrowserRunning();
  const child = spawn(/* turbopackIgnore: true */ executable, [
    `--remote-debugging-port=${port}`,
    "--remote-debugging-address=127.0.0.1",
    `--user-data-dir=${profile}`,
    "--no-first-run",
    "--no-default-browser-check",
    "--start-minimized",
    portalUrls[portal],
  ], { detached: true, stdio: "ignore", windowsHide: false });
  child.unref();
  return {
    started: !alreadyRunning,
    alreadyRunning,
    profileMode: "dedicated",
    message: portal === "liepin"
      ? alreadyRunning
        ? "专用 Chrome 已在运行，已打开猎聘公开职位页面；无需登录。"
        : "已最小化启动专用 Chrome 并打开猎聘公开职位页面；无需登录。"
      : alreadyRunning
        ? "专用 Chrome 已在运行，已为该招聘网站打开标签。请手动恢复窗口并完成登录。"
        : "已最小化启动专用 Chrome。请手动恢复窗口完成登录、扫码或安全验证。",
  };
}

export async function ensurePortalBrowser(portal: BrowserPortal) {
  if (await portalBrowserRunning()) return { ready: true, launched: false };
  const launched = await launchPortalBrowser(portal);
  if ("error" in launched) return { ready: false, ...launched };
  for (let attempt = 0; attempt < 12; attempt += 1) {
    if (await portalBrowserRunning()) return { ready: true, launched: true };
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  return { ready: false, code: "BROWSER_START_TIMEOUT", error: "专用 Chrome 启动超时，请稍后重试。" };
}

export async function closePortalBrowser() {
  let version: { webSocketDebuggerUrl?: string };
  try {
    const response = await fetch(`${cdpUrl}/json/version`, { signal: AbortSignal.timeout(1500) });
    if (!response.ok) return { closed: false, message: "专用 Chrome 当前未运行。" };
    version = await response.json() as { webSocketDebuggerUrl?: string };
  } catch {
    return { closed: false, message: "专用 Chrome 当前未运行。" };
  }
  const webSocketDebuggerUrl = version.webSocketDebuggerUrl;
  if (!webSocketDebuggerUrl) return { closed: false, message: "无法连接专用 Chrome 的受控会话。" };

  return new Promise<{ closed: boolean; message: string }>((resolve) => {
    let finished = false;
    const finish = (result: { closed: boolean; message: string }) => {
      if (finished) return;
      finished = true;
      clearTimeout(timeout);
      resolve(result);
    };
    const timeout = setTimeout(() => finish({ closed: false, message: "关闭专用 Chrome 超时，请稍后重试。" }), 5000);
    try {
      const socket = new WebSocket(webSocketDebuggerUrl);
      socket.addEventListener("open", () => socket.send(JSON.stringify({ id: 1, method: "Browser.close" })));
      socket.addEventListener("message", () => finish({ closed: true, message: "专用 Chrome 已关闭；登录信息仍保留在独立浏览器目录中。" }));
      socket.addEventListener("close", () => finish({ closed: true, message: "专用 Chrome 已关闭；登录信息仍保留在独立浏览器目录中。" }));
      socket.addEventListener("error", () => finish({ closed: false, message: "无法关闭专用 Chrome，请稍后重试。" }));
    } catch {
      finish({ closed: false, message: "无法关闭专用 Chrome，请稍后重试。" });
    }
  });
}

export async function clearPortalBrowserProfile() {
  const closeResult = await closePortalBrowser();
  const profile = path.resolve(profilePath());
  const root = path.resolve(profileRootPath());
  if (!profile.startsWith(`${root}${path.sep}`)) {
    return { cleared: false, message: "专用浏览器目录校验失败，未执行清理。" };
  }
  try {
    if (existsSync(profile)) rmSync(profile, { recursive: true, force: true, maxRetries: 2, retryDelay: 250 });
    return {
      cleared: true,
      browserClosed: closeResult.closed,
      message: "专用 Chrome 的本地登录资料已清理。下次打开招聘平台时需要重新登录。",
    };
  } catch {
    return { cleared: false, message: "无法清理专用 Chrome 资料。请确认浏览器已关闭后重试。" };
  }
}

export async function portalBrowserHealth() {
  return {
    chromeInstalled: Boolean(chromePath()),
    browserRunning: await portalBrowserRunning(),
    cdpBoundToLoopback: true,
    profileMode: "dedicated" as const,
  };
}

export function portalBrowserInfo() {
  return { profileMode: "dedicated", cdpBoundToLoopback: true };
}
