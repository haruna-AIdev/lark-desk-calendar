import { CornerDownLeft, Loader2, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import {
  buildFourteenDayCalendarContext,
  formatLocalIsoWithOffset,
} from "../lib/dateUtils";
import { quickAddEventWithLlm } from "../lib/tauri";
import type { AiQuickAddConfig, QuickAddBatchOutcome } from "../types/calendar";

interface AiQuickAddBarProps {
  open: boolean;
  config: AiQuickAddConfig;
  onClose: () => void;
  onCreated: (outcome: QuickAddBatchOutcome) => void;
}

function createIdempotencyKey(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return `ldc_${crypto.randomUUID().replace(/-/g, "").slice(0, 28)}`;
  }
  return `ldc_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 12)}`;
}

export function AiQuickAddBar({
  open,
  config,
  onClose,
  onCreated,
}: AiQuickAddBarProps) {
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const [text, setText] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Reuse the same idempotency key when retrying an identical prompt after a timeout so Feishu never creates duplicates
  const draftIdempRef = useRef<{ prompt: string; key: string } | null>(null);

  useEffect(() => {
    if (open) {
      setError(null);
      setTimeout(() => textareaRef.current?.focus(), 20);
    }
  }, [open]);

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 96)}px`;
  }, [text, open]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !submitting) {
        onClose();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, submitting, onClose]);

  if (!open) return null;

  const submitPrompt = async () => {
    const prompt = text.trim();
    if (!prompt || submitting) return;

    if (!draftIdempRef.current || draftIdempRef.current.prompt !== prompt) {
      draftIdempRef.current = { prompt, key: createIdempotencyKey() };
    }
    const idempotencyKey = draftIdempRef.current.key;

    setSubmitting(true);
    setError(null);
    try {
      const now = new Date();
      const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || "Asia/Shanghai";
      const outcome = await quickAddEventWithLlm({
        prompt,
        nowIso: formatLocalIsoWithOffset(now),
        timezone: tz,
        calendarContext: buildFourteenDayCalendarContext(now),
        idempotencyKey,
        cfg: config,
      });
      if (outcome.created.length === 0) {
        setError("未能写入任何日程，请检查内容后重试");
        return;
      }
      draftIdempRef.current = null;
      setText("");
      onClose();
      onCreated(outcome);
    } catch (err) {
      const rawMsg = err instanceof Error ? err.message : String(err);
      if (rawMsg.includes("超时")) {
        setError(`${rawMsg}（直接再次点「添加」将自动防重提交，不会重复建会）`);
      } else {
        setError(rawMsg);
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    void submitPrompt();
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey) {
      // Never submit mid-composition when using Chinese IME or voice dictation
      if (e.nativeEvent.isComposing || e.keyCode === 229) return;
      e.preventDefault();
      void submitPrompt();
    }
  };

  return (
    <div className="fixed inset-x-0 top-[46px] z-50 flex justify-center px-4 pointer-events-none">
      <div className="w-full max-w-[560px] pointer-events-auto rounded-[10px] bg-white/98 backdrop-blur-md border border-[#3370FF]/35 shadow-[0_12px_32px_rgba(31,35,41,0.16)] overflow-hidden">
        <form onSubmit={handleSubmit} className="flex items-end gap-2 px-3 py-2">
          <textarea
            ref={textareaRef}
            rows={1}
            value={text}
            onChange={(e) => {
              setText(e.target.value);
              if (error) setError(null);
            }}
            onKeyDown={handleKeyDown}
            disabled={submitting}
            placeholder="说出或输入 1 条或多条日程，如「明天10点评审，下午3点半1-on-1，晚上8点健身」…"
            className="flex-1 min-w-0 max-h-[96px] overflow-y-auto resize-none bg-transparent py-[3px] text-[13px] leading-[20px] text-[#1F2329] placeholder:text-[#8F959E] focus:outline-none select-text"
          />
          <button
            type="submit"
            disabled={submitting || !text.trim()}
            className="h-[28px] px-2.5 shrink-0 rounded-[6px] bg-[#3370FF] hover:bg-[#245BDB] disabled:opacity-45 text-white text-[12px] font-medium inline-flex items-center gap-1 transition-colors cursor-pointer"
          >
            {submitting ? (
              <>
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                <span>写入中</span>
              </>
            ) : (
              <>
                <span>添加</span>
                <CornerDownLeft className="w-3 h-3" />
              </>
            )}
          </button>
          <button
            type="button"
            disabled={submitting}
            onClick={onClose}
            className="w-[26px] h-[28px] shrink-0 rounded-[6px] flex items-center justify-center text-[#646A73] hover:bg-[#F2F3F5] cursor-pointer"
            title="关闭 (Esc)"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </form>
        {error && (
          <div className="px-3 py-1.5 bg-[#FEF5F4] border-t border-[#FBDCD9] text-[11.5px] text-[#C22723] break-words">
            {error}
          </div>
        )}
      </div>
    </div>
  );
}
