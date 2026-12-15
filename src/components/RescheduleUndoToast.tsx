import { CheckCircle2, ExternalLink, Loader2, RotateCcw, X } from "lucide-react";
import { useEffect, useState } from "react";
import { formatLocalIsoWithOffset } from "../lib/dateUtils";
import { openExternalUrl, updateEventTime } from "../lib/tauri";
import type { RescheduleUndoState } from "../types/calendar";

interface RescheduleUndoToastProps {
  state: RescheduleUndoState | null;
  onDismiss: () => void;
  onUndone: () => void;
}

const DISMISS_MS = 8000;
const UNDONE_DISMISS_MS = 1800;

export function RescheduleUndoToast({
  state,
  onDismiss,
  onUndone,
}: RescheduleUndoToastProps) {
  const [paused, setPaused] = useState(false);
  const [undoing, setUndoing] = useState(false);
  const [undone, setUndone] = useState(false);
  const [undoError, setUndoError] = useState<string | null>(null);

  useEffect(() => {
    setUndoing(false);
    setUndone(false);
    setUndoError(null);
  }, [state]);

  useEffect(() => {
    if (!state || paused || undoing) return;
    const timer = setTimeout(onDismiss, undone ? UNDONE_DISMISS_MS : DISMISS_MS);
    return () => clearTimeout(timer);
  }, [state, paused, undoing, undone, onDismiss]);

  if (!state) return null;

  const handleUndo = async () => {
    if (undoing || undone) return;
    setUndoing(true);
    setUndoError(null);
    try {
      const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || "Asia/Shanghai";
      await updateEventTime({
        calendarId: state.calendarId,
        eventId: state.eventId,
        startIso: formatLocalIsoWithOffset(new Date(state.prevStartMs)),
        endIso: formatLocalIsoWithOffset(new Date(state.prevEndMs)),
        timezone: tz,
      });
      setUndone(true);
      onUndone();
    } catch (err) {
      setUndoError(err instanceof Error ? err.message : String(err));
    } finally {
      setUndoing(false);
    }
  };

  return (
    <div
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      className="fixed bottom-3 left-1/2 -translate-x-1/2 z-50 max-w-[92%] rounded-[10px] bg-[#1F2329]/92 text-white shadow-[0_10px_28px_rgba(0,0,0,0.24)] backdrop-blur-md px-3.5 py-2.5 flex items-center gap-3 text-[12px]"
    >
      {undone ? (
        <div className="flex items-center gap-1.5 text-[#7AE582]">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>已恢复原时间：「{state.summary}」</span>
        </div>
      ) : (
        <>
          <CheckCircle2 className="w-4 h-4 text-[#52C41A] shrink-0" />
          <div className="min-w-0">
            <div className="font-medium truncate">
              已调整日程时间：{state.summary}
            </div>
            <div className="text-[11px] text-white/75 truncate">
              {state.newDisplayTime}
              {undoError ? ` · 撤回失败：${undoError}` : ""}
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0 pl-1 border-l border-white/15">
            <button
              type="button"
              onClick={() => void handleUndo()}
              disabled={undoing}
              className="h-[26px] px-2.5 rounded-[5px] bg-white/15 hover:bg-white/25 text-white text-[11.5px] font-medium inline-flex items-center gap-1 cursor-pointer transition-colors"
            >
              {undoing ? (
                <Loader2 className="w-3 h-3 animate-spin" />
              ) : (
                <RotateCcw className="w-3 h-3" />
              )}
              <span>撤回</span>
            </button>

            {state.appLink && (
              <button
                type="button"
                onClick={() => state.appLink && openExternalUrl(state.appLink)}
                className="w-[26px] h-[26px] rounded-[5px] hover:bg-white/15 text-white/80 hover:text-white flex items-center justify-center cursor-pointer"
                title="在飞书客户端查看"
              >
                <ExternalLink className="w-3.5 h-3.5" />
              </button>
            )}

            <button
              type="button"
              onClick={onDismiss}
              className="w-[22px] h-[22px] rounded-[4px] hover:bg-white/15 text-white/65 hover:text-white flex items-center justify-center cursor-pointer"
              title="关闭"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </>
      )}
    </div>
  );
}
