export type ModelProviderId = "openai" | "deepseek" | "moonshot" | "anthropic" | "google" | "qwen" | "zhipu" | "baichuan" | "openrouter" | "custom" | "local";

type ModelEndpointMode = "preset" | "custom_remote" | "local";

type ModelProvider = {
  id: ModelProviderId;
  label: string;
  baseUrl: string;
  defaultModel: string;
  presetModels: string[];
  protocol: "openai" | "anthropic";
  supportsModelDiscovery: boolean;
  endpointMode: ModelEndpointMode;
};

export type SessionModelConfig = {
  enabled: boolean;
  provider: ModelProviderId;
  baseUrl: string;
  model: string;
  apiKey: string;
};

export const modelProviders: ModelProvider[] = [
  { id: "openai", label: "OpenAI", baseUrl: "https://api.openai.com/v1", defaultModel: "gpt-4.1-mini", presetModels: ["gpt-4.1-mini", "gpt-4.1", "gpt-4o-mini", "gpt-4o", "o4-mini"], protocol: "openai", supportsModelDiscovery: true, endpointMode: "preset" },
  { id: "deepseek", label: "DeepSeek", baseUrl: "https://api.deepseek.com", defaultModel: "deepseek-v4-flash", presetModels: ["deepseek-v4-flash", "deepseek-v4-pro"], protocol: "openai", supportsModelDiscovery: true, endpointMode: "preset" },
  { id: "moonshot", label: "Moonshot / Kimi", baseUrl: "https://api.moonshot.cn/v1", defaultModel: "moonshot-v1-8k", presetModels: ["moonshot-v1-8k", "moonshot-v1-32k", "moonshot-v1-128k"], protocol: "openai", supportsModelDiscovery: true, endpointMode: "preset" },
  { id: "anthropic", label: "Anthropic Claude", baseUrl: "https://api.anthropic.com/v1", defaultModel: "claude-sonnet-4-20250514", presetModels: ["claude-sonnet-4-20250514", "claude-3-5-haiku-latest", "claude-opus-4-20250514"], protocol: "anthropic", supportsModelDiscovery: false, endpointMode: "preset" },
  { id: "google", label: "Google Gemini", baseUrl: "https://generativelanguage.googleapis.com/v1beta/openai", defaultModel: "gemini-2.0-flash", presetModels: ["gemini-2.0-flash", "gemini-2.0-flash-lite", "gemini-2.5-pro-exp-03-25"], protocol: "openai", supportsModelDiscovery: true, endpointMode: "preset" },
  { id: "qwen", label: "Qwen / 通义千问", baseUrl: "https://dashscope.aliyuncs.com/compatible-mode/v1", defaultModel: "qwen-plus", presetModels: ["qwen-plus", "qwen-turbo", "qwen-max", "qwen-plus-latest"], protocol: "openai", supportsModelDiscovery: true, endpointMode: "preset" },
  { id: "zhipu", label: "Zhipu / 智谱 GLM", baseUrl: "https://open.bigmodel.cn/api/paas/v4", defaultModel: "glm-4-flash", presetModels: ["glm-4-plus", "glm-4-air", "glm-4-flash", "glm-4-0520"], protocol: "openai", supportsModelDiscovery: true, endpointMode: "preset" },
  { id: "baichuan", label: "Baichuan / 百川", baseUrl: "https://api.baichuan-ai.com/v1", defaultModel: "Baichuan4", presetModels: ["Baichuan4", "Baichuan3-Turbo"], protocol: "openai", supportsModelDiscovery: true, endpointMode: "preset" },
  { id: "openrouter", label: "OpenRouter", baseUrl: "https://openrouter.ai/api/v1", defaultModel: "openrouter/auto", presetModels: ["openrouter/auto"], protocol: "openai", supportsModelDiscovery: true, endpointMode: "preset" },
  { id: "custom", label: "兼容 API / 自定义", baseUrl: "", defaultModel: "", presetModels: [], protocol: "openai", supportsModelDiscovery: true, endpointMode: "custom_remote" },
  { id: "local", label: "本地模型（Ollama / LM Studio）", baseUrl: "", defaultModel: "", presetModels: [], protocol: "openai", supportsModelDiscovery: true, endpointMode: "local" },
];

export const emptySessionModelConfig: SessionModelConfig = {
  enabled: false,
  provider: "deepseek",
  baseUrl: "https://api.deepseek.com",
  model: "deepseek-v4-flash",
  apiKey: "",
};

function normalizeBaseUrl(value: string) {
  try {
    const url = new URL(value.trim());
    if (url.protocol !== "https:" && url.protocol !== "http:") return null;
    url.hash = "";
    url.search = "";
    return url.toString().replace(/\/+$/, "");
  } catch {
    return null;
  }
}

export function isLoopbackModelUrl(value: string) {
  const url = normalizeBaseUrl(value);
  return Boolean(url && ["localhost", "127.0.0.1", "[::1]", "::1"].includes(new URL(url).hostname.toLowerCase()));
}

function isPublicHttpsModelUrl(value: string) {
  const url = normalizeBaseUrl(value);
  if (!url) return false;
  const parsed = new URL(url);
  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (parsed.protocol !== "https:") return false;
  if (["localhost", "0.0.0.0", "127.0.0.1", "::1"].includes(host)) return false;
  if (/^(10|127)\./.test(host) || /^192\.168\./.test(host) || /^169\.254\./.test(host)) return false;
  if (/^172\.(1[6-9]|2\d|3[01])\./.test(host) || /^100\.(6[4-9]|[7-9]\d|1\d\d|2[0-5])\./.test(host)) return false;
  if (host.startsWith("fc") || host.startsWith("fd") || host.startsWith("fe80:" )) return false;
  return true;
}

export function isAllowedModelBaseUrl(provider: ModelProviderId | undefined, value: string) {
  const normalized = normalizeBaseUrl(value);
  if (!normalized) return false;
  const selected = modelProviders.find((item) => item.id === provider);
  if (!selected) return false;
  if (selected.endpointMode === "custom_remote") {
    return isPublicHttpsModelUrl(normalized);
  }
  if (selected.endpointMode === "local") {
    return isLoopbackModelUrl(normalized);
  }
  const preset = normalizeBaseUrl(selected.baseUrl);
  return Boolean(preset && normalized === preset);
}

export function isValidModelBaseUrl(value: string, provider?: ModelProviderId) {
  return provider ? isAllowedModelBaseUrl(provider, value) : Boolean(normalizeBaseUrl(value));
}

export function assertAllowedModelBaseUrl(provider: ModelProviderId | undefined, value: string) {
  if (!isAllowedModelBaseUrl(provider, value)) throw new Error("model_endpoint_not_allowed");
  return normalizeBaseUrl(value)!;
}

export function isSessionModelConfigured(config: SessionModelConfig) {
  return config.enabled && Boolean(config.model.trim() && config.apiKey.trim() && isAllowedModelBaseUrl(config.provider, config.baseUrl));
}
