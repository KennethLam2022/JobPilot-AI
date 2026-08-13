export type PortalId = "liepin" | "boss" | "51job" | "zhilian" | "linkedin";

export type PortalSearchRequest = { keyword: string; city?: string; salary?: string; workMode?: string };
export type PortalSearchResult<T = unknown> = { portal: PortalId; status: "succeeded" | "failed" | "cancelled"; results: T[]; error?: string };

export async function runSequentialPortalSearch<T>(portals: PortalId[], request: PortalSearchRequest, search: (portal: PortalId, request: PortalSearchRequest, signal?: AbortSignal) => Promise<T[]>, signal?: AbortSignal): Promise<PortalSearchResult<T>[]> {
  const output: PortalSearchResult<T>[] = [];
  for (const portal of [...new Set(portals)]) {
    if (signal?.aborted) { output.push({ portal, status: "cancelled", results: [] }); continue; }
    try {
      const results = await search(portal, request, signal);
      output.push({ portal, status: "succeeded", results });
    } catch (error) {
      output.push({ portal, status: signal?.aborted ? "cancelled" : "failed", results: [], error: error instanceof Error ? error.message.slice(0, 280) : "搜索失败" });
    }
  }
  return output;
}
