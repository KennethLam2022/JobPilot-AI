import { assertAllowedModelBaseUrl, ModelProviderId } from "@/lib/ai-session";

export type JsonModelResult<T> = { value: T; repaired: boolean };

type JsonModelInput<T> = {
  apiKey: string;
  baseUrl: string;
  model: string;
  provider?: ModelProviderId;
  prompt: string;
  schema: string;
  validate: (value: unknown) => T;
  maxTokens?: number;
};

export function extractResponseText(payload: unknown) {
  if (!payload || typeof payload !== "object") return "";
  const value = payload as {
    output_text?: unknown;
    output?: Array<{ content?: Array<{ type?: string; text?: string }> }>;
    choices?: Array<{ message?: { content?: string | Array<{ text?: string }>; reasoning_content?: string } }>;
    content?: Array<{ text?: string }>;
  };
  if (typeof value.output_text === "string") return value.output_text;
  const responseText = value.output?.flatMap((item) => item.content ?? []).filter((item) => item.type === "output_text" && typeof item.text === "string").map((item) => item.text ?? "").join("\n");
  if (responseText) return responseText;
  const content = value.choices?.[0]?.message?.content;
  if (typeof content === "string") return content;
  if (Array.isArray(content)) return content.map((item) => item.text ?? "").join("\n");
  return Array.isArray(value.content) ? value.content.map((item) => item.text ?? "").join("\n") : "";
}

/** 返回脱敏的响应结构诊断，用于定位“模型返回空文本”来自模型、网关还是应用校验层。不包含任何正文或密钥。 */
export function responseDiagnostic(payload: unknown, fallback: string) {
  if (!payload || typeof payload !== "object") return fallback;
  const value = payload as Record<string, unknown>;
  const keys = Object.keys(value).join(",");
  const choices = Array.isArray(value.choices) ? value.choices : undefined;
  const message = choices?.[0] && typeof choices[0] === "object" ? (choices[0] as Record<string, unknown>).message as Record<string, unknown> | undefined : undefined;
  const content = message?.content;
  const reasoning = message?.reasoning_content;
  const length = typeof content === "string" ? content.length : Array.isArray(content) ? content.length : typeof content;
  return `keys=[${keys.slice(0, 200)}] choices=${choices?.length ?? 0} content_type=${typeof content} content_len=${length} reasoning=${typeof reasoning === "string" ? reasoning.length : typeof reasoning} error=${fallback}`;
}

export function parseJsonText(value: string) {
  const source = value.trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/i, "").trim();
  try {
    return JSON.parse(source) as unknown;
  } catch {
    // 模型偶尔会在 JSON 后追加说明文字或截断。按最外层花括号重新提取 JSON 主体。
    const start = source.indexOf("{");
    const end = source.lastIndexOf("}");
    if (start >= 0 && end > start) {
      return JSON.parse(source.slice(start, end + 1)) as unknown;
    }
    throw new Error("invalid_json");
  }
}

function completionUrl(baseUrl: string, provider: ModelProviderId) {
  return `${assertAllowedModelBaseUrl(provider, baseUrl).replace(/\/chat\/completions$/i, "")}/chat/completions`;
}

export function modelListUrl(baseUrl: string, provider: ModelProviderId) {
  return `${assertAllowedModelBaseUrl(provider, baseUrl).replace(/\/(chat\/completions|models)$/i, "")}/models`;
}

export async function requestModelText(apiKey: string, baseUrl: string, model: string, prompt: string, provider: ModelProviderId = "openai", maxTokens?: number) {
  const anthropic = provider === "anthropic";
  const allowedBaseUrl = assertAllowedModelBaseUrl(provider, baseUrl);
  const body: Record<string, unknown> = anthropic
    ? { model, max_tokens: maxTokens ?? 2048, temperature: 0.2, messages: [{ role: "user", content: prompt }] }
    : { model, messages: [{ role: "user", content: prompt }], temperature: 0.2, ...(maxTokens ? { max_tokens: maxTokens } : {}) };
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(new Error("upstream_timeout_模型响应超过 7 分钟仍未完成，请稍后重试或改用更快的模型")), 420_000);
  try {
    const startedAt = Date.now();
    const upstream = await fetch(anthropic ? `${allowedBaseUrl.replace(/\/messages$/i, "")}/messages` : completionUrl(allowedBaseUrl, provider), {
      method: "POST",
      headers: anthropic ? { "Content-Type": "application/json", "x-api-key": apiKey, "anthropic-version": "2023-06-01" } : { "Content-Type": "application/json", Authorization: `Bearer ${apiKey}` },
      body: JSON.stringify(body),
      signal: controller.signal,
    });
    const payload = await upstream.json().catch((error) => {
      if (controller.signal.aborted) throw new Error("upstream_timeout_模型响应超过 7 分钟仍未完成，请稍后重试或改用更快的模型");
      throw new Error(`upstream_body_read_${error instanceof Error ? error.message : "failed"}`);
    });
    if (!upstream.ok) throw new Error(`upstream_${upstream.status}`);
    const text = extractResponseText(payload);
    if (!text) {
      const diagnostic = responseDiagnostic(payload, `http=${upstream.status} elapsed_ms=${Date.now() - startedAt}`);
      console.error(`[ai-json] empty model response: ${diagnostic}`);
      throw new Error(`empty_model_response_${diagnostic}`);
    }
    return text;
  } finally {
    clearTimeout(timeout);
  }
}

export async function requestJsonWithOneRepair<T>({ apiKey, baseUrl, model, provider, prompt, schema, validate, maxTokens }: JsonModelInput<T>): Promise<JsonModelResult<T>> {
  let raw: string;
  try {
    raw = await requestModelText(apiKey, baseUrl, model, prompt, provider, maxTokens);
  } catch (error) {
    // 空响应或超时多为瞬时抖动：自动重试一次，避免偶发失败直接进入本地兜底。
    if (error instanceof Error && /empty_model_response|upstream_timeout|upstream_5/.test(error.message)) {
      console.error("[ai-json] transient model failure, retrying once:", error.message.slice(0, 200));
      raw = await requestModelText(apiKey, baseUrl, model, prompt, provider, maxTokens);
    } else {
      throw error;
    }
  }
  let firstError: unknown;
  try {
    return { value: validate(parseJsonText(raw)), repaired: false };
  } catch (error) {
    firstError = error;
  }
  console.error("[ai-json] first JSON parse/validate failed:", firstError instanceof Error ? firstError.message : String(firstError));
  const repairPrompt = `你是 JSON 格式修复器。将下方模型输出转换为符合指定 Schema 的有效 JSON。只能修复引号、逗号、代码围栏、字段名或 JSON 结构；不得添加、推测、改写任何事实内容。若原输出缺少必填信息或内容无法保留，请只返回空数组、空字符串或 null（以 Schema 允许的形式），不要补造内容。不要输出解释或 Markdown。\n\nSchema：${schema}\n\n原输出：\n${raw.slice(0, 50000)}`;
  const repaired = await requestModelText(apiKey, baseUrl, model, repairPrompt, provider, maxTokens);
  try {
    return { value: validate(parseJsonText(repaired)), repaired: true };
  } catch (error) {
    console.error("[ai-json] repair JSON parse/validate failed:", error instanceof Error ? error.message : String(error), "| first error:", firstError instanceof Error ? firstError.message : String(firstError));
    throw error;
  }
}
