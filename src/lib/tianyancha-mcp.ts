import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";

import type { CompanyIntegrityReport } from "@/lib/domain";

function textFromContent(value: unknown) {
  if (!value || typeof value !== "object") return "";
  const content = (value as { content?: unknown }).content;
  if (!Array.isArray(content)) return JSON.stringify(value);
  return content.map((item) => typeof item === "object" && item && "text" in item ? String((item as { text?: unknown }).text ?? "") : "").filter(Boolean).join("\n");
}

function classify(text: string): Pick<CompanyIntegrityReport, "riskLevel" | "signals" | "summary"> {
  const source = text.replace(/\s+/g, " ").trim();
  const high = /(失信被执行|被执行人|重大违法|严重违法|经营异常|吊销|注销|破产|重大诉讼|限制高消费)/i.test(source);
  const medium = /(行政处罚|司法风险|风险|欠税|股权冻结|动产抵押|开庭公告|裁判文书)/i.test(source);
  const signals = [...new Set((source.match(/[^。；;]{0,30}(?:失信被执行|行政处罚|经营异常|司法风险|欠税|股权冻结|裁判文书|风险)[^。；;]{0,80}/gi) ?? []).map((item) => item.trim()).filter(Boolean))].slice(0, 5);
  if (high) return { riskLevel: "high", signals, summary: "公开企业信息中出现较高风险信号，建议投递前进一步核验。" };
  if (medium) return { riskLevel: "medium", signals, summary: "公开企业信息中出现需要关注的风险信号，建议结合岗位和面试信息判断。" };
  if (source) return { riskLevel: "low", signals: signals.length ? signals : ["暂未从本次返回内容中发现明显风险关键词"], summary: "本次返回内容未发现明显高风险关键词，仅供投递决策参考。" };
  return { riskLevel: "unknown", signals: [], summary: "天眼查未返回足够企业风险信息，不能据此判断企业诚信。" };
}

type ListedTool = { name: string; description?: string; inputSchema?: { properties?: Record<string, unknown> } };

function pickTool(tools: ListedTool[]) {
  return tools.find((tool) => /(search|company|enterprise|主体|企业|工商|risk|风险|profile)/i.test(`${tool.name} ${tool.description ?? ""}`));
}

function buildArguments(tool: ListedTool, company: string) {
  const properties = Object.keys(tool.inputSchema?.properties ?? {});
  const companyKey = properties.find((key) => /(company|enterprise|主体|企业|name|名称|keyword|query|搜索)/i.test(key)) ?? properties[0];
  return companyKey ? { [companyKey]: company } : { query: company };
}

export async function queryCompanyIntegrity(company: string): Promise<CompanyIntegrityReport> {
  const checkedAt = new Date().toISOString();
  const baseUrl = process.env.TYC_MCP_URL?.trim();
  const apiKey = process.env.TYC_MCP_API_KEY?.trim();
  const fallback = (status: CompanyIntegrityReport["status"], summary: string): CompanyIntegrityReport => ({ status, company, summary, riskLevel: "unknown", signals: [], checkedAt, source: "tianyancha-mcp" });
  if (!baseUrl || !apiKey || !company.trim()) return fallback("not_configured", "未配置天眼查 MCP，职位分数不受影响。你仍可正常使用职位分析。 ");

  const client = new Client({ name: "jobpilot-ai", version: "1.0.0" });
  try {
    const transport = new StreamableHTTPClientTransport(new URL(baseUrl), { requestInit: { headers: { Authorization: `Bearer ${apiKey}` } } });
    await client.connect(transport);
    const listed = await client.listTools();
    const tool = pickTool(listed.tools.map((item) => ({ name: item.name, description: item.description, inputSchema: item.inputSchema })));
    if (!tool) return fallback("unavailable", "天眼查 MCP 已连接，但未发现可用于企业主体查询的工具；职位分数不受影响。 ");
    const result = await client.callTool({ name: tool.name, arguments: buildArguments(tool, company.trim()) });
    const text = textFromContent(result);
    if (!text.trim()) return fallback("not_found", "天眼查 MCP 未返回企业信息，不能据此判断企业诚信；职位分数不受影响。 ");
    return { status: "available", company, ...classify(text), checkedAt, source: "tianyancha-mcp", tool: tool.name };
  } catch {
    return fallback("unavailable", "天眼查 MCP 查询失败或当前账号权限不足；职位分数不受影响，请稍后重试。 ");
  } finally {
    await client.close().catch(() => undefined);
  }
}
