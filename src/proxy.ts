import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { isLocalApiRequest } from "@/lib/local-request";

export function proxy(request: NextRequest) {
  if (!isLocalApiRequest(request.headers)) {
    return NextResponse.json(
      { error: "JobPilot AI 默认仅允许本机访问 API。", code: "LOCAL_ACCESS_ONLY" },
      { status: 403, headers: { "Cache-Control": "no-store" } },
    );
  }
  return NextResponse.next();
}

export const config = { matcher: "/api/:path*" };
