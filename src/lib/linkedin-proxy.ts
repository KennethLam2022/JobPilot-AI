import { fetch, ProxyAgent, Socks5ProxyAgent } from "undici";

const allowedProtocols = ["http:", "https:", "socks5:", "socks5h:"];

function localHost(hostname: string) {
  return hostname === "localhost" || hostname === "127.0.0.1" || hostname === "::1" || hostname === "[::1]";
}

export function validateProxy(value: string) {
  const parsed = new URL(value.trim());
  if (!allowedProtocols.includes(parsed.protocol)) throw new Error("仅支持 HTTP、HTTPS 或 SOCKS5 代理。");
  if (!parsed.hostname || !parsed.port) throw new Error("代理地址必须包含主机和端口。");
  if (!localHost(parsed.hostname)) throw new Error("为保护本机网络请求，代理地址只能使用本机地址。");
  return parsed.toString();
}

export function validateLocalPacUrl(value: string) {
  const parsed = new URL(value.trim());
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") throw new Error("PAC 地址必须使用 HTTP 或 HTTPS。");
  if (!localHost(parsed.hostname)) throw new Error("为避免读取外部资源，PAC 地址只能使用本机地址。");
  return parsed.toString();
}

function proxyFromPac(content: string) {
  const candidates: string[] = [];
  for (const match of content.matchAll(/\b(PROXY|HTTPS|SOCKS5?|SOCKS)\s+([^;\s]+)/gi)) {
    const kind = match[1].toUpperCase();
    const endpoint = match[2].trim();
    if (!/^[a-z0-9.:[\]-]+:\d+$/i.test(endpoint)) continue;
    const scheme = kind.startsWith("SOCKS") ? "socks5" : "http";
    candidates.push(`${scheme}://${endpoint}`);
  }
  return [...new Set(candidates)];
}

export async function discoverProxyFromPac(pacUrl: string) {
  const url = validateLocalPacUrl(pacUrl);
  const response = await fetch(url, { signal: AbortSignal.timeout(5000) });
  if (!response.ok) throw new Error(`PAC 地址返回 HTTP ${response.status}。`);
  const content = (await response.text()).slice(0, 256 * 1024);
  const candidates = proxyFromPac(content);
  if (!candidates.length) throw new Error("PAC 内容中没有发现可用的本机代理端点。");
  return { pacUrl: url, candidates };
}

export async function testLinkedInProxy(proxy: string) {
  const value = validateProxy(proxy);
  const dispatcher = value.startsWith("socks") ? new Socks5ProxyAgent(value) : new ProxyAgent(value);
  try {
    const response = await fetch("https://www.linkedin.com", { dispatcher, signal: AbortSignal.timeout(12000), redirect: "manual" });
    await response.body?.cancel();
    return { proxy: value, reachable: response.status >= 200 && response.status < 500, status: response.status };
  } finally {
    await dispatcher.close();
  }
}

export async function discoverLocalProxy() {
  const candidates = [7897, 7890, 1080, 10809].map((port) => `http://127.0.0.1:${port}`);
  for (const candidate of candidates) {
    try {
      const dispatcher = new ProxyAgent(candidate);
      try {
        const response = await fetch("https://www.youtube.com/", { dispatcher, signal: AbortSignal.timeout(10000) });
        const reachable = response.status >= 200 && response.status < 500;
        await response.body?.cancel();
        if (reachable) return { proxy: candidate, source: "local-port-probe" };
      } finally {
        await dispatcher.close();
      }
    } catch {}
  }
  throw new Error("未发现可访问 LinkedIn 的本机代理端口。");
}
