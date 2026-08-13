type HeaderReader = Pick<Headers, "get">;

const loopbackHosts = new Set(["localhost", "127.0.0.1", "::1", "[::1]"]);

function hostName(value: string) {
  try {
    return new URL(value.includes("://") ? value : `http://${value}`).hostname.toLowerCase();
  } catch {
    return "";
  }
}

export function isLoopbackHost(value: string) {
  return loopbackHosts.has(hostName(value));
}

export function isLocalApiRequest(headers: HeaderReader) {
  if (process.env.JOBPILOT_ALLOW_REMOTE === "true") return true;
  const host = headers.get("host") || "";
  if (!isLoopbackHost(host)) return false;
  const origin = headers.get("origin");
  return !origin || isLoopbackHost(origin);
}
