import { lookup } from "node:dns/promises";
import { isIP } from "node:net";
import { assertAllowedModelBaseUrl, ModelProviderId } from "@/lib/ai-session";

function isPrivateIpv4(address: string) {
  const octets = address.split(".").map((part) => Number(part));
  if (octets.length !== 4 || octets.some((part) => !Number.isInteger(part) || part < 0 || part > 255)) return true;
  const [first, second] = octets;
  return first === 0 || first === 10 || first === 127 || first >= 224 ||
    (first === 100 && second >= 64 && second <= 127) ||
    (first === 169 && second === 254) ||
    (first === 172 && second >= 16 && second <= 31) ||
    (first === 192 && second === 168) ||
    (first === 198 && (second === 18 || second === 19));
}

function isPrivateIpv6(address: string) {
  const value = address.toLowerCase();
  return value === "::" || value === "::1" || value.startsWith("fc") ||
    value.startsWith("fd") || value.startsWith("fe80:") || value.startsWith("::ffff:127.");
}

function isPrivateAddress(address: string) {
  const family = isIP(address);
  if (family === 4) return isPrivateIpv4(address);
  if (family === 6) return isPrivateIpv6(address);
  return true;
}

/**
 * Remote compatibility endpoints are user-supplied. Resolve them before each
 * outbound request so a hostname cannot redirect the local API server to a
 * loopback or private-network service.
 */
export async function assertSafeModelEndpoint(provider: ModelProviderId | undefined, value: string) {
  const normalized = assertAllowedModelBaseUrl(provider, value);
  if (provider !== "custom") return normalized;

  const hostname = new URL(normalized).hostname;
  if (isIP(hostname) && isPrivateAddress(hostname)) throw new Error("model_endpoint_private_network_not_allowed");
  try {
    const records = await lookup(hostname, { all: true, verbatim: true });
    if (!records.length || records.some((record) => isPrivateAddress(record.address))) {
      throw new Error("model_endpoint_private_network_not_allowed");
    }
  } catch (error) {
    if (error instanceof Error && error.message === "model_endpoint_private_network_not_allowed") throw error;
    throw new Error("model_endpoint_resolution_failed");
  }
  return normalized;
}
