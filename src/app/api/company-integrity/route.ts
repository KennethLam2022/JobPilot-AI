import { queryCompanyIntegrity } from "@/lib/tianyancha-mcp";

export async function POST(request: Request) {
  try {
    const body = await request.json() as { company?: unknown };
    const company = typeof body.company === "string" ? body.company.trim() : "";
    if (!company) return Response.json({ error: "缺少企业名称。" }, { status: 400 });
    return Response.json(await queryCompanyIntegrity(company));
  } catch {
    return Response.json({ error: "企业信息查询失败，职位分数不受影响。" }, { status: 422 });
  }
}
