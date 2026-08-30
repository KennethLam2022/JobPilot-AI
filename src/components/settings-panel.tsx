"use client";

import { useEffect, useState } from "react";
import { emptySessionModelConfig, isSessionModelConfigured, modelProviders, SessionModelConfig } from "@/lib/ai-session";
import { createTaskRun, TaskRun } from "@/lib/domain";
import { loadTaskRuns, restoreUpgradeRecoveryPoint, saveTaskRuns, type ClearScope } from "@/lib/storage";

type Props = {
  jobCount: number;
  interviewCount: number;
  modelConfig: SessionModelConfig;
  onModelConfig: (config: SessionModelConfig) => void;
  onExport: () => void;
  onImport: (file: File) => void;
  onClear: (scope: ClearScope) => void;
  onRetryTask: (task: TaskRun) => Promise<boolean>;
};

type TestState = { kind: "idle" | "loading" | "success" | "error"; message: string };
type SystemHealth = {
  localOnlyMode: boolean;
  remoteAccessEnabled: boolean;
  nodeVersion: string;
  browser: { chromeInstalled: boolean; browserRunning: boolean; cdpBoundToLoopback: boolean; profileMode: "dedicated" };
};

export function SettingsPanel({ jobCount, interviewCount, modelConfig, onModelConfig, onExport, onImport, onClear, onRetryTask }: Props) {
  const [testState, setTestState] = useState<TestState>({ kind: "idle", message: "" });
  const [fetchedModels, setFetchedModels] = useState<string[] | null>(null);
  const [fetchingModels, setFetchingModels] = useState(false);
  const [clearScope, setClearScope] = useState<ClearScope>("all");
  const [taskRuns, setTaskRuns] = useState<TaskRun[]>([]);
  const [systemHealth, setSystemHealth] = useState<SystemHealth | null>(null);
  const [storageAvailable, setStorageAvailable] = useState<boolean | null>(null);
  const [clearingBrowserProfile, setClearingBrowserProfile] = useState(false);
  const configured = isSessionModelConfigured(modelConfig);
  const provider = modelProviders.find((item) => item.id === modelConfig.provider)!;
  const manualModel = provider.endpointMode !== "preset";
  const modelOptions = Array.from(new Set([...(fetchedModels ?? provider.presetModels), modelConfig.model].filter(Boolean)));

  async function refreshSystemHealth() {
    setStorageAvailable(Boolean(window.indexedDB && window.crypto?.subtle));
    try {
      const response = await fetch("/api/system/health", { cache: "no-store" });
      setSystemHealth(response.ok ? await response.json() as SystemHealth : null);
    } catch {
      setSystemHealth(null);
    }
  }

  function updateProvider(provider: SessionModelConfig["provider"]) {
    const preset = modelProviders.find((item) => item.id === provider)!;
    onModelConfig({ ...modelConfig, provider, baseUrl: preset.baseUrl, model: preset.defaultModel });
    setFetchedModels(null);
    setTestState({ kind: "idle", message: "" });
  }

  async function restoreUpgrade() {
    if (!window.confirm("将恢复应用启动时保存的上一份本地业务快照，是否继续？")) return;
    const restored = await restoreUpgradeRecoveryPoint();
    if (!restored) { setTestState({ kind: "error", message: "没有找到可恢复的升级前快照。" }); return; }
    window.location.reload();
  }

  function saveConfiguration() {
    if (!modelConfig.baseUrl.trim() || !modelConfig.apiKey.trim() || !modelConfig.model.trim()) {
      setTestState({ kind: "error", message: "请先填写 Base URL、API Key 和模型名，再保存配置。" });
      return;
    }
    onModelConfig({ ...modelConfig });
    setTestState({ kind: "success", message: "配置已加密保存到当前浏览器，重启页面或本地服务后会自动恢复。" });
  }

  async function refreshModels() {
    if (!modelConfig.apiKey.trim() || !modelConfig.baseUrl.trim()) {
      setTestState({ kind: "error", message: "请先填写 Base URL 和 API Key，再从官方刷新模型。" });
      return;
    }
    setFetchingModels(true);
    setTestState({ kind: "idle", message: "" });
    try {
      const response = await fetch("/api/ai/models", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ apiKey: modelConfig.apiKey, baseUrl: modelConfig.baseUrl, provider: modelConfig.provider }) });
      const result = await response.json() as { models?: string[]; error?: string };
      if (!response.ok || !result.models?.length) throw new Error(result.error || "服务未返回可用模型。");
      setFetchedModels(result.models);
      if (!result.models.includes(modelConfig.model)) onModelConfig({ ...modelConfig, model: result.models[0] });
      setTestState({ kind: "success", message: `已从服务商获取 ${result.models.length} 个可用模型。` });
    } catch (error) {
      setTestState({ kind: "error", message: error instanceof Error ? error.message : "获取模型列表失败。" });
    } finally { setFetchingModels(false); }
  }

  useEffect(() => {
    if (!provider.supportsModelDiscovery || modelConfig.apiKey.trim().length < 8 || !modelConfig.baseUrl.trim()) return;
    const timer = window.setTimeout(() => { void refreshModels(); }, 600);
    return () => window.clearTimeout(timer);
  }, [modelConfig.apiKey, modelConfig.baseUrl, modelConfig.provider]);

  useEffect(() => { void loadTaskRuns().then(setTaskRuns).catch(() => undefined); }, []);
  useEffect(() => { void refreshSystemHealth(); }, []);

  async function clearBrowserProfile() {
    if (!window.confirm("将关闭专用 Chrome 并清除其中的招聘网站登录状态。此操作无法恢复，是否继续？")) return;
    setClearingBrowserProfile(true);
    try {
      const response = await fetch("/api/portal/browser/profile", { method: "DELETE" });
      const result = await response.json() as { cleared?: boolean; message?: string };
      setTestState({ kind: response.ok && result.cleared ? "success" : "error", message: result.message || "专用 Chrome 资料清理失败。" });
      if (response.ok) setSystemHealth((current) => current ? { ...current, browser: { ...current.browser, browserRunning: false } } : current);
    } catch {
      setTestState({ kind: "error", message: "无法连接本机清理服务，请确认 JobPilot AI 正在运行。" });
    } finally {
      setClearingBrowserProfile(false);
    }
  }

  async function retryTask(task: TaskRun) {
    if (!window.confirm("仅恢复脱敏的任务条件，不会自动登录、投递或联系招聘方。确认创建待重试任务吗？")) return;
    if (task.type !== "portal_search") {
      const started = await onRetryTask(task);
      setTestState(started
        ? { kind: "success", message: "已按原任务的目标职位重新执行。" }
        : { kind: "error", message: "无法找到原任务对应的职位；请从候选库手动重新发起。" });
      return;
    }
    const next = createTaskRun(task.type, task.inputSummary, task.id, task.input);
    const updated = [next, ...taskRuns]; await saveTaskRuns(updated); setTaskRuns(updated);
    setTestState({ kind: "success", message: "已创建重试任务。回到招聘平台页时会恢复可复用的非敏感搜索条件。" });
  }

  async function testConnection() {
    if (!modelConfig.baseUrl.trim() || !modelConfig.apiKey.trim() || !modelConfig.model.trim()) {
      setTestState({ kind: "error", message: "请先填写 Base URL、API Key 和模型名。" });
      return;
    }
    setTestState({ kind: "loading", message: "正在测试连接…" });
    try {
      const response = await fetch("/api/ai/test", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ apiKey: modelConfig.apiKey, baseUrl: modelConfig.baseUrl, model: modelConfig.model, provider: modelConfig.provider }) });
      const result = await response.json() as { message?: string; error?: string };
      if (response.ok) onModelConfig({ ...modelConfig, enabled: true });
      setTestState(response.ok ? { kind: "success", message: result.message || "连接可用，已启用会话模型。" } : { kind: "error", message: result.error || "连接测试失败。" });
    } catch {
      setTestState({ kind: "error", message: "无法连接测试服务，请检查本地应用和网络。" });
    }
  }

  return <>
    <header className="topbar"><div><div className="eyebrow">AI 与本地数据</div><h1>设置工作台能力，<br />不打断求职节奏。</h1><p>模型配置会加密保存在当前浏览器；职位、材料和面试记录仍只保存在本机。</p></div><div className="status"><span className="dot" />本地优先</div></header>
    <section className="settings-layout">
      {systemHealth?.remoteAccessEnabled && <div className="callout" role="alert"><strong>高级风险提示：</strong>当前已启用远程 API 访问覆盖。JobPilot AI 的浏览器控制、模型调用和本地文件能力仅按本机单用户模式设计；请停止共享网络访问，或部署独立的认证与权限控制后再使用。</div>}
      <div className="card settings-model-card">
        <div className="card-head"><div><h2>模型连接</h2><span>可选增强；未配置时继续使用本地规则</span></div><span className={configured ? "availability online" : "availability"}>{configured ? "已就绪" : "未启用"}</span></div>
        <label className="switch-row"><input type="checkbox" checked={modelConfig.enabled} onChange={(event) => { onModelConfig({ ...modelConfig, enabled: event.target.checked }); setTestState({ kind: "idle", message: "" }); }} /><span>启用会话模型，用于 JD 分析、面试准备、材料建议和小助理</span></label>
        <div className="settings-connection-grid compact-form">
          <div className="field"><label htmlFor="model-provider">服务商</label><select id="model-provider" value={modelConfig.provider} onChange={(event) => updateProvider(event.target.value as SessionModelConfig["provider"])}>{modelProviders.map((provider) => <option value={provider.id} key={provider.id}>{provider.label}</option>)}</select></div>
          <div className="field"><div className="field-label-row"><label htmlFor="model-name">模型名</label>{provider.supportsModelDiscovery && <button className="text-button" type="button" disabled={fetchingModels || !modelConfig.apiKey.trim() || !modelConfig.baseUrl.trim()} onClick={() => void refreshModels()}>{fetchingModels ? "刷新中…" : "立即刷新"}</button>}</div>{manualModel ? <><input id="model-name" list="discovered-models" value={modelConfig.model} onChange={(event) => onModelConfig({ ...modelConfig, model: event.target.value })} placeholder={provider.id === "local" ? "例如：qwen2.5:7b" : "输入服务商提供的模型 ID"} autoComplete="off" /><datalist id="discovered-models">{modelOptions.map((model) => <option value={model} key={model} />)}</datalist></> : <select id="model-name" value={modelConfig.model} onChange={(event) => onModelConfig({ ...modelConfig, model: event.target.value })}>{modelOptions.map((model) => <option value={model} key={model}>{model}{fetchedModels ? "" : "（预设）"}</option>)}</select>}<small>{fetchedModels ? "已加载当前账号可用模型；也可手工输入其他模型 ID。" : provider.id === "custom" ? "兼容 API 使用 OpenAI Chat Completions 协议；可填写第三方平台提供的模型 ID。" : provider.id === "local" ? "本地模型使用 Ollama、LM Studio 等已启动的 OpenAI 兼容端点。" : provider.supportsModelDiscovery ? "填完 API Key 后会自动刷新；也可手动更新。" : "该服务商暂不提供统一的模型列表接口。"}</small></div>
          <div className="field full"><label htmlFor="model-base-url">Base URL</label><input id="model-base-url" type="url" value={modelConfig.baseUrl} readOnly={provider.endpointMode === "preset"} onChange={(event) => onModelConfig({ ...modelConfig, baseUrl: event.target.value })} placeholder={provider.id === "custom" ? "例如：https://example-provider.com/v1" : provider.id === "local" ? "例如：http://127.0.0.1:11434/v1" : "由所选官方服务商固定"} autoComplete="url" /><small>{provider.id === "custom" ? "支持第三方 OpenAI 兼容平台。仅允许 HTTPS 公网地址；应用会拒绝内网、回环和不可解析端点。" : provider.id === "local" ? "仅允许 localhost / 127.0.0.1 的本机端点，适用于 Ollama、LM Studio 等。" : "官方服务商使用固定 Base URL，避免误把 API Key 发送到错误服务。"}</small></div>
          <div className="field full"><label htmlFor="session-key">API Key</label><input id="session-key" type="password" value={modelConfig.apiKey} onChange={(event) => onModelConfig({ ...modelConfig, apiKey: event.target.value })} placeholder="加密保存在当前浏览器，不包含在备份中" autoComplete="off" /></div>
        </div>
        <div className="settings-actions"><button className="primary" type="button" onClick={saveConfiguration}>保存配置</button><button className="secondary" type="button" disabled={testState.kind === "loading"} onClick={() => void testConnection()}>{testState.kind === "loading" ? "测试中…" : "测试连接"}</button><button className="secondary" type="button" disabled={!modelConfig.apiKey && !modelConfig.baseUrl && !modelConfig.model && !modelConfig.enabled} onClick={() => { onModelConfig(emptySessionModelConfig); setTestState({ kind: "idle", message: "" }); }}>清除会话配置</button></div>
        {testState.kind !== "idle" && <p className={`connection-result ${testState.kind}`}>{testState.message}</p>}
        <details className="settings-details"><summary>隐私与接口说明</summary><p>API Key 使用当前浏览器 IndexedDB 中的不可导出本地加密密钥加密保存，以便关闭页面或重启本地服务后继续使用。它不会写入业务数据、备份、导出或日志；使用“清除会话配置”会同时删除密文和本地加密密钥。</p></details>
      </div>
      <aside className="card settings-data-card"><div className="card-head"><h2>本地数据与环境</h2><span>{systemHealth?.localOnlyMode ? "本机访问" : "远程覆盖已开启"}</span></div><div className="settings-metrics"><div><span>职位工作区</span><strong>{jobCount}</strong></div><div><span>面试准备包</span><strong>{interviewCount}</strong></div><div><span>浏览器存储</span><strong>{storageAvailable === null ? "检查中" : storageAvailable ? "可用" : "不可用"}</strong></div><div><span>Chrome</span><strong>{systemHealth ? systemHealth.browser.chromeInstalled ? "已检测" : "未检测到" : "检查中"}</strong></div><div><span>CDP</span><strong>{systemHealth ? systemHealth.browser.cdpBoundToLoopback ? "仅本机" : "需检查" : "检查中"}</strong></div><div><span>外部同步</span><strong>未启用</strong></div></div><p className="settings-help">画像、职位、材料和面试记录保存在当前浏览器的 IndexedDB。平台登录由专用 Chrome 保存；应用不读取、展示或导出 Cookie、密码、验证码与平台 Token。</p><div className="settings-actions"><button className="secondary" type="button" onClick={() => void refreshSystemHealth()}>重新检查环境</button><button className="secondary" type="button" disabled={clearingBrowserProfile} onClick={() => void clearBrowserProfile()}>{clearingBrowserProfile ? "清理中…" : "清理专用 Chrome 登录资料"}</button></div><p className="settings-help">此操作会关闭专用 Chrome 并删除其中的招聘网站登录状态；不会删除你的 JobPilot AI 画像、职位和材料。</p></aside>
      <div className="card settings-backup-card"><div className="card-head"><div><h2>备份与清理</h2><span>仅处理本地业务数据</span></div></div><div className="settings-actions"><button className="primary" onClick={onExport}>导出本地数据 JSON</button><label className="secondary file-button">导入备份 JSON<input type="file" accept="application/json,.json" onChange={(event) => { const file = event.target.files?.[0]; if (file) onImport(file); event.currentTarget.value = ""; }} /></label><button className="secondary" type="button" onClick={() => void restoreUpgrade()}>恢复上次升级前快照</button></div><div className="form-grid compact-form"><div className="field"><label htmlFor="clear-scope">清理范围预览</label><select id="clear-scope" value={clearScope} onChange={(event) => setClearScope(event.target.value as ClearScope)}><option value="profile">仅画像与导入来源</option><option value="jobs">仅职位候选库</option><option value="interviews">仅面试记录与定向材料</option><option value="all">全部本地业务数据</option></select><small>{clearScope === "profile" ? "会清理候选人画像、证据与来源记录；职位保留。" : clearScope === "jobs" ? "会清理职位、投递、验证和 HR 消息；画像保留。" : clearScope === "interviews" ? "会清理面试包、模拟回答和定向材料；画像与职位保留。" : "会清理画像、职位、材料、面试和小助理对话；建议先导出备份。"}</small></div></div><div className="settings-actions"><button className="danger" onClick={() => onClear(clearScope)}>按范围清理</button></div><p className="settings-help">升级恢复、导入与导出均不包含密码、验证码、Cookie、Token 或 API Key。</p></div>
      <div className="card settings-task-card"><div className="card-head"><h2>任务运行中心</h2><span>{taskRuns.length} 条本地记录</span></div><p className="settings-help">仅保存脱敏输入摘要、状态与失败信息；正在进行的浏览器搜索可在搜索页取消。</p>{taskRuns.length ? <ul className="plain-list">{taskRuns.slice(0, 8).map((task) => <li key={task.id}><strong>{task.type} · {task.status}</strong><br />{task.inputSummary}{task.errorSummary ? ` · ${task.errorSummary}` : ""}{["failed", "cancelled", "timed_out"].includes(task.status) && <button className="text-button" type="button" onClick={() => void retryTask(task)}>创建重试任务</button>}</li>)}</ul> : <div className="empty">尚无任务记录。</div>}</div>
    </section>
  </>;
}
