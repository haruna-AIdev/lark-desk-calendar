import { CheckCircle2, Eye, EyeOff, Loader2, ShieldCheck, Sparkles, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { loadAiApiKey, saveAiApiKey, testLlmConnection } from "../lib/tauri";
import type { AiProviderPreset, AiQuickAddConfig } from "../types/calendar";

interface AiSettingsModalProps {
  open: boolean;
  config: AiQuickAddConfig;
  onSave: (next: AiQuickAddConfig) => void;
  onClose: () => void;
}

const PRESET_DEFAULTS: Record<
  AiProviderPreset,
  { label: string; baseUrl: string; model: string; keyOptional?: boolean }
> = {
  openai: {
    label: "OpenAI",
    baseUrl: "https://api.openai.com/v1",
    model: "gpt-4o-mini",
  },
  deepseek: {
    label: "DeepSeek",
    baseUrl: "https://api.deepseek.com/v1",
    model: "deepseek-chat",
  },
  ollama: {
    label: "本地 Ollama",
    baseUrl: "http://localhost:11434/v1",
    model: "qwen2.5:7b",
    keyOptional: true,
  },
  custom: {
    label: "兼容 API",
    baseUrl: "",
    model: "",
  },
};

function extractHostInfo(rawUrl: string): { host: string; protocol: string; isLocal: boolean } | null {
  try {
    const u = new URL(rawUrl.trim());
    const host = u.hostname.toLowerCase();
    const isLocal = host === "localhost" || host === "127.0.0.1" || host === "[::1]" || host === "::1";
    return { host: u.host.toLowerCase(), protocol: u.protocol, isLocal };
  } catch {
    return null;
  }
}

export function AiSettingsModal({
  open,
  config,
  onSave,
  onClose,
}: AiSettingsModalProps) {
  const [draft, setDraft] = useState<AiQuickAddConfig>(config);
  const [showKey, setShowKey] = useState(false);
  const [testing, setTesting] = useState(false);
  const [saving, setSaving] = useState(false);
  const [testResult, setTestResult] = useState<{ ok: boolean; msg: string } | null>(null);
  const [validationError, setValidationError] = useState<string | null>(null);

  const lastHostRef = useRef<string>("");
  const keyLoadSeqRef = useRef<number>(0);

  // Reset draft to last saved config and load that host's encrypted key from Windows Credential Manager every time modal opens
  useEffect(() => {
    if (!open) return;
    setDraft({ ...config, apiKey: "" });
    setShowKey(false);
    setTestResult(null);
    setValidationError(null);
    const info = extractHostInfo(config.baseUrl);
    lastHostRef.current = info?.host ?? "";

    const seq = ++keyLoadSeqRef.current;
    if (config.baseUrl.trim()) {
      loadAiApiKey(config.baseUrl)
        .then((storedKey) => {
          if (seq !== keyLoadSeqRef.current) return;
          setDraft((prev) => ({ ...prev, apiKey: storedKey || config.apiKey || "" }));
        })
        .catch(() => {});
    }
  }, [open, config]);

  if (!open) return null;

  const loadKeyForNewHost = (nextBaseUrl: string) => {
    const seq = ++keyLoadSeqRef.current;
    if (!nextBaseUrl.trim()) return;
    loadAiApiKey(nextBaseUrl)
      .then((storedKey) => {
        if (seq !== keyLoadSeqRef.current) return;
        setDraft((prev) => ({ ...prev, apiKey: storedKey }));
      })
      .catch(() => {});
  };

  const handlePreset = (preset: AiProviderPreset) => {
    const def = PRESET_DEFAULTS[preset];
    const nextBaseUrl = preset === "custom" ? "" : def.baseUrl;
    const nextInfo = extractHostInfo(nextBaseUrl);
    const nextHost = nextInfo?.host ?? "";
    const hostChanged = nextHost !== lastHostRef.current;
    lastHostRef.current = nextHost;

    setTestResult(null);
    setValidationError(null);
    setDraft((prev) => ({
      ...prev,
      preset,
      baseUrl: nextBaseUrl,
      model: preset === "custom" ? "" : def.model,
      // Security: NEVER carry Provider A's API key over to Provider B
      apiKey: hostChanged ? "" : prev.apiKey,
    }));

    if (hostChanged && nextBaseUrl) {
      loadKeyForNewHost(nextBaseUrl);
    }
  };

  const handleBaseUrlChange = (nextUrl: string) => {
    const nextInfo = extractHostInfo(nextUrl);
    const nextHost = nextInfo?.host ?? "";
    const hostChanged = nextHost !== lastHostRef.current;
    lastHostRef.current = nextHost;

    setValidationError(null);
    setTestResult(null);
    setDraft((prev) => ({
      ...prev,
      baseUrl: nextUrl,
      // Clear key immediately whenever user switches the target host/domain
      apiKey: hostChanged ? "" : prev.apiKey,
    }));

    if (hostChanged && nextInfo) {
      loadKeyForNewHost(nextUrl);
    }
  };

  const hostInfo = extractHostInfo(draft.baseUrl);

  const validateDraft = (): string | null => {
    const url = draft.baseUrl.trim();
    const model = draft.model.trim();
    const key = draft.apiKey.trim();

    if (!url) return "请填写 API Base URL";
    const parsed = extractHostInfo(url);
    if (!parsed || (parsed.protocol !== "https:" && parsed.protocol !== "http:")) {
      return "API 地址格式无效，需以 https:// 开头（本机 Ollama 可用 http://localhost）";
    }
    if (parsed.protocol === "http:" && !parsed.isLocal) {
      return "远程模型服务必须使用 https:// 加密传输（仅本机 localhost / 127.0.0.1 允许 http://）";
    }
    if (!model) return "请填写模型名称（例如 gpt-4o-mini / deepseek-chat / qwen2.5:7b）";
    if (!parsed.isLocal && !key) {
      return `请填写 ${parsed.host} 的 API Key`;
    }
    return null;
  };

  const handleTest = async () => {
    const err = validateDraft();
    if (err) {
      setValidationError(err);
      return;
    }
    setValidationError(null);
    setTesting(true);
    setTestResult(null);
    try {
      const msg = await testLlmConnection({
        baseUrl: draft.baseUrl.trim(),
        apiKey: draft.apiKey.trim(),
        model: draft.model.trim(),
      });
      setTestResult({ ok: true, msg });
    } catch (e) {
      setTestResult({ ok: false, msg: e instanceof Error ? e.message : String(e) });
    } finally {
      setTesting(false);
    }
  };

  const handleSave = async () => {
    if (draft.enabled) {
      const err = validateDraft();
      if (err) {
        setValidationError(err);
        return;
      }
    }

    setSaving(true);
    setValidationError(null);
    try {
      const cleanUrl = draft.baseUrl.trim();
      const cleanKey = draft.apiKey.trim();
      const cleanModel = draft.model.trim();

      if (cleanUrl && extractHostInfo(cleanUrl)) {
        await saveAiApiKey(cleanUrl, cleanKey);
      }

      // Persist only non-secret config in localStorage; keep key securely in Windows Credential Manager
      onSave({
        enabled: draft.enabled,
        preset: draft.preset,
        baseUrl: cleanUrl,
        apiKey: "",
        model: cleanModel,
      });
      onClose();
    } catch (e) {
      setValidationError(e instanceof Error ? e.message : String(e));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/25 backdrop-blur-[2px] flex items-center justify-center p-4"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-[392px] rounded-[12px] bg-white border border-[#DEE0E3] shadow-[0_14px_36px_rgba(31,35,41,0.18)] overflow-hidden text-[12.5px] text-[#1F2329]">
        {/* Header */}
        <div className="px-4 py-3 border-b border-[#EEF0F3] flex items-center justify-between">
          <div className="flex items-center gap-1.5 font-semibold text-[14px]">
            <Sparkles className="w-4 h-4 text-[#3370FF]" />
            <span>自然语言快录（可选功能）</span>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-6 h-6 rounded-[5px] flex items-center justify-center text-[#646A73] hover:bg-[#F2F3F5] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-4 space-y-3 max-h-[75vh] overflow-y-auto feishu-scroll">
          {/* Master opt-in switch */}
          <button
            type="button"
            onClick={() => {
              setValidationError(null);
              setDraft((p) => ({ ...p, enabled: !p.enabled }));
            }}
            className="w-full flex items-center justify-between p-2.5 rounded-[8px] bg-[#F8F9FA] border border-[#EEF0F3] cursor-pointer text-left"
          >
            <div>
              <div className="font-medium text-[#1F2329]">启用自然语言快录</div>
              <div className="text-[11px] text-[#646A73] mt-0.5">
                关闭时为 100% 经典纯净版；开启后按 Ctrl+K 可口述写入个人日程并支持 8 秒撤回
              </div>
            </div>
            <span
              className={`ml-3 w-[34px] h-[19px] rounded-full p-[2px] shrink-0 transition-colors flex items-center ${
                draft.enabled ? "bg-[#3370FF] justify-end" : "bg-[#C9CDD4] justify-start"
              }`}
            >
              <span className="w-[15px] h-[15px] rounded-full bg-white shadow-sm" />
            </span>
          </button>

          {draft.enabled && (
            <>
              {/* Provider presets */}
              <div>
                <label className="block text-[11px] font-medium text-[#646A73] mb-1.5">
                  模型接口预设（切换厂商会自动隔离各自的 Key）
                </label>
                <div className="grid grid-cols-4 gap-1">
                  {(["openai", "deepseek", "ollama", "custom"] as const).map((p) => (
                    <button
                      key={p}
                      type="button"
                      onClick={() => handlePreset(p)}
                      className={`h-[27px] rounded-[6px] text-[11.5px] transition-colors cursor-pointer ${
                        draft.preset === p
                          ? "bg-[#E8F0FE] text-[#3370FF] font-medium"
                          : "bg-[#F5F6F7] text-[#646A73] hover:bg-[#EBEDF0]"
                      }`}
                    >
                      {PRESET_DEFAULTS[p].label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Base URL */}
              <div>
                <label className="block text-[11px] font-medium text-[#646A73] mb-1">
                  API Base URL
                </label>
                <input
                  type="text"
                  value={draft.baseUrl}
                  onChange={(e) => handleBaseUrlChange(e.target.value)}
                  placeholder="https://api.openai.com/v1 或 http://localhost:11434/v1"
                  className="w-full h-[32px] px-2.5 rounded-[6px] border border-[#DEE0E3] focus:border-[#3370FF] focus:outline-none text-[12px] select-text"
                />
              </div>

              {/* Model */}
              <div>
                <label className="block text-[11px] font-medium text-[#646A73] mb-1">
                  模型名称（Model）
                </label>
                <input
                  type="text"
                  value={draft.model}
                  onChange={(e) => {
                    setValidationError(null);
                    setDraft((p) => ({ ...p, model: e.target.value }));
                  }}
                  placeholder="gpt-4o-mini / deepseek-chat / qwen2.5:7b"
                  className="w-full h-[32px] px-2.5 rounded-[6px] border border-[#DEE0E3] focus:border-[#3370FF] focus:outline-none text-[12px] select-text"
                />
              </div>

              {/* API Key */}
              <div>
                <label className="block text-[11px] font-medium text-[#646A73] mb-1">
                  API Key{" "}
                  <span className="font-normal text-[#8F959E]">
                    （{hostInfo?.isLocal ? "本机 Ollama 可留空" : "按域名隔离，加密存于 Windows 凭据管理器"}）
                  </span>
                </label>
                <div className="relative">
                  <input
                    type={showKey ? "text" : "password"}
                    value={draft.apiKey}
                    onChange={(e) => {
                      setValidationError(null);
                      setDraft((p) => ({ ...p, apiKey: e.target.value }));
                    }}
                    placeholder={hostInfo?.isLocal ? "可留空" : "sk-..."}
                    className="w-full h-[32px] pl-2.5 pr-8 rounded-[6px] border border-[#DEE0E3] focus:border-[#3370FF] focus:outline-none text-[12px] select-text"
                  />
                  <button
                    type="button"
                    onClick={() => setShowKey((v) => !v)}
                    className="absolute right-2 top-1/2 -translate-y-1/2 text-[#8F959E] hover:text-[#1F2329] cursor-pointer"
                  >
                    {showKey ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                  </button>
                </div>
              </div>

              {/* Validation or Test connection status */}
              {validationError && (
                <div className="px-2.5 py-1.5 rounded-[6px] text-[11.5px] bg-[#FEF5F4] text-[#C22723]">
                  {validationError}
                </div>
              )}

              {testResult && (
                <div
                  className={`px-2.5 py-1.5 rounded-[6px] text-[11.5px] flex items-start gap-1.5 ${
                    testResult.ok
                      ? "bg-[#E3F6EC] text-[#1E6F16]"
                      : "bg-[#FEF5F4] text-[#C22723]"
                  }`}
                >
                  {testResult.ok && <CheckCircle2 className="w-3.5 h-3.5 mt-[1px] shrink-0" />}
                  <span className="break-words">{testResult.msg}</span>
                </div>
              )}

              <div className="flex items-start gap-1.5 text-[11px] text-[#646A73] leading-[16px] bg-[#F8F9FA] rounded-[6px] px-2.5 py-2">
                <ShieldCheck className="w-3.5 h-3.5 text-[#3370FF] shrink-0 mt-[1px]" />
                <span>
                  发送给模型的内容仅含你这次输入的一句话和空白 14 天日期对照表，不包含你已有的会议。仅写入个人主日历（不发参会通知）。
                </span>
              </div>
            </>
          )}
        </div>

        {/* Footer */}
        <div className="px-4 py-2.5 bg-[#F8F9FA] border-t border-[#EEF0F3] flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            {draft.enabled && (
              <>
                <button
                  type="button"
                  onClick={handleTest}
                  disabled={testing || !draft.baseUrl.trim() || !draft.model.trim()}
                  className="h-[30px] px-2.5 shrink-0 rounded-[6px] border border-[#DEE0E3] bg-white hover:bg-[#F2F3F5] disabled:opacity-50 text-[12px] text-[#1F2329] inline-flex items-center gap-1.5 cursor-pointer"
                >
                  {testing && <Loader2 className="w-3.5 h-3.5 animate-spin text-[#3370FF]" />}
                  <span>测试连接</span>
                </button>
                {hostInfo && (
                  <span className="text-[10.5px] text-[#8F959E] truncate" title={`将发送至 ${hostInfo.host}`}>
                    → {hostInfo.host}
                  </span>
                )}
              </>
            )}
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={onClose}
              className="h-[30px] px-2.5 rounded-[6px] text-[12px] text-[#646A73] hover:bg-[#EBEDF0] cursor-pointer"
            >
              取消
            </button>
            <button
              type="button"
              onClick={handleSave}
              disabled={saving}
              className="h-[30px] px-3.5 rounded-[6px] bg-[#3370FF] hover:bg-[#245BDB] disabled:opacity-50 text-white text-[12px] font-medium cursor-pointer"
            >
              {saving ? "保存中..." : "保存设置"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
