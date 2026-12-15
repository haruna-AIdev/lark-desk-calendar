import { AlertTriangle, CheckCircle2, ExternalLink, Loader2, RotateCcw, X } from "lucide-react";
import { useEffect, useState } from "react";
import { deletePrimaryEvent, openExternalUrl } from "../lib/tauri";
import type { QuickAddBatchOutcome } from "../types/calendar";

interface QuickAddUndoToastProps {
  outcome: QuickAddBatchOutcome | null;
  onDismiss: () => void;
  onUndone: () => void;
}

const SINGLE_DISMISS_MS = 8000;
const BATCH_DISMISS_MS = 12000;
const UNDONE_DISMISS_MS = 1800;

export function QuickAddUndoToast({
  outcome,
  onDismiss,
  onUndone,
}: QuickAddUndoToastProps) {
  const [paused, setPaused] = useState(false);
  const [undoneIds, setUndoneIds] = useState<Set<string>>(() => new Set());
  const [undoingIds, setUndoingIds] = useState<Set<string>>(() => new Set());
  const [undoAllRunning, setUndoAllRunning] = useState(false);
  const [undoError, setUndoError] = useState<string | null>(null);

  useEffect(() => {
    setUndoneIds(new Set());
    setUndoingIds(new Set());
    setUndoAllRunning(false);
    setUndoError(null);
  }, [outcome]);

  const createdCount = outcome?.created.length ?? 0;
  const failedCount = outcome?.failed.length ?? 0;
  const remainingItems = outcome
    ? outcome.created.filter((item) => !undoneIds.has(item.event_id))
    : [];
  const allUndone = createdCount > 0 && remainingItems.length === 0 && failedCount === 0;
  const busy = undoAllRunning || undoingIds.size > 0;
  const isSinglePure = createdCount === 1 && failedCount === 0;

  useEffect(() => {
    if (!outcome || (createdCount === 0 && failedCount === 0) || paused || busy) return;
    const delay = allUndone
      ? UNDONE_DISMISS_MS
      : isSinglePure
        ? SINGLE_DISMISS_MS
        : BATCH_DISMISS_MS;
    const timer = setTimeout(onDismiss, delay);
    return () => clearTimeout(timer);
  }, [outcome, createdCount, failedCount, paused, busy, allUndone, isSinglePure, onDismiss]);

  if (!outcome || (createdCount === 0 && failedCount === 0)) return null;

  const handleUndoOne = async (eventId: string) => {
    if (undoAllRunning || undoingIds.has(eventId) || undoneIds.has(eventId)) return;
    setUndoError(null);
    setUndoingIds((prev) => {
      const next = new Set(prev);
      next.add(eventId);
      return next;
    });
    try {
      await deletePrimaryEvent(eventId);
      setUndoneIds((prev) => {
        const next = new Set(prev);
        next.add(eventId);
        return next;
      });
      onUndone();
    } catch (err) {
      setUndoError(err instanceof Error ? err.message : String(err));
    } finally {
      setUndoingIds((prev) => {
        const next = new Set(prev);
        next.delete(eventId);
        return next;
      });
    }
  };

  const handleUndoAll = async () => {
    if (undoAllRunning || undoingIds.size > 0 || remainingItems.length === 0) return;
    setUndoAllRunning(true);
    setUndoError(null);
    let deletedAny = false;
    try {
      for (const item of remainingItems) {
        setUndoingIds((prev) => {
          const next = new Set(prev);
          next.add(item.event_id);
          return next;
        });
        try {
          await deletePrimaryEvent(item.event_id);
          deletedAny = true;
          setUndoneIds((prev) => {
            const next = new Set(prev);
            next.add(item.event_id);
            return next;
          });
        } catch (err) {
          setUndoError(
            `撤回「${item.summary}」失败：${err instanceof Error ? err.message : String(err)}`
          );
        } finally {
          setUndoingIds((prev) => {
            const next = new Set(prev);
            next.delete(item.event_id);
            return next;
          });
        }
      }
      if (deletedAny) {
        onUndone();
      }
    } finally {
      setUndoAllRunning(false);
    }
  };

  // Single-event fast path preserves the compact one-row UX
  if (isSinglePure) {
    const single = outcome.created[0];
    const singleUndone = undoneIds.has(single.event_id);
    const singleUndoing = undoingIds.has(single.event_id);

    return (
      <div
        onMouseEnter={() => setPaused(true)}
        onMouseLeave={() => setPaused(false)}
        className="fixed bottom-3 left-1/2 -translate-x-1/2 z-50 max-w-[92%] rounded-[10px] bg-[#1F2329]/92 text-white shadow-[0_10px_28px_rgba(0,0,0,0.24)] backdrop-blur-md px-3.5 py-2.5 flex items-center gap-3 text-[12px]"
      >
        {singleUndone ? (
          <div className="flex items-center gap-1.5 text-[#7AE582]">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>已撤回并从飞书日历删除「{single.summary}」</span>
          </div>
        ) : (
          <>
            <CheckCircle2 className="w-4 h-4 text-[#52C41A] shrink-0" />
            <div className="min-w-0">
              <div className="font-medium truncate">
                已写入飞书日历：{single.summary}
              </div>
              <div className="text-[11px] text-white/75 truncate">
                {single.display_time}
                {undoError ? ` · 撤回失败：${undoError}` : ""}
              </div>
            </div>

            <div className="flex items-center gap-1.5 shrink-0 pl-1 border-l border-white/15">
              <button
                type="button"
                onClick={() => void handleUndoOne(single.event_id)}
                disabled={singleUndoing}
                className="h-[26px] px-2.5 rounded-[5px] bg-white/15 hover:bg-white/25 text-white text-[11.5px] font-medium inline-flex items-center gap-1 cursor-pointer transition-colors"
              >
                {singleUndoing ? (
                  <Loader2 className="w-3 h-3 animate-spin" />
                ) : (
                  <RotateCcw className="w-3 h-3" />
                )}
                <span>撤回</span>
              </button>

              {single.app_link && (
                <button
                  type="button"
                  onClick={() => single.app_link && openExternalUrl(single.app_link)}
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
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </>
        )}
      </div>
    );
  }

  return (
    <div
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      className="fixed bottom-3 left-1/2 -translate-x-1/2 z-50 w-[min(92vw,500px)] max-w-[92%] rounded-[10px] bg-[#1F2329]/94 text-white shadow-[0_12px_32px_rgba(0,0,0,0.28)] backdrop-blur-md px-3.5 py-2.5 text-[12px]"
    >
      <div className="flex items-center justify-between gap-2 pb-2 border-b border-white/12">
        <div className="flex items-center gap-1.5 min-w-0">
          {failedCount > 0 ? (
            <AlertTriangle className="w-4 h-4 text-[#FAAD14] shrink-0" />
          ) : (
            <CheckCircle2 className="w-4 h-4 text-[#52C41A] shrink-0" />
          )}
          <span className="font-medium truncate">
            {allUndone
              ? `已全部撤回（${createdCount} 条）`
              : failedCount > 0
                ? `已写入 ${createdCount} 条，${failedCount} 条未写入`
                : `已写入飞书日历（共 ${createdCount} 条）`}
          </span>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {remainingItems.length > 0 && (
            <button
              type="button"
              onClick={() => void handleUndoAll()}
              disabled={busy}
              className="h-[24px] px-2.5 rounded-[5px] bg-white/15 hover:bg-white/25 disabled:opacity-50 text-white text-[11.5px] font-medium inline-flex items-center gap-1 cursor-pointer transition-colors"
            >
              {undoAllRunning ? (
                <Loader2 className="w-3 h-3 animate-spin" />
              ) : (
                <RotateCcw className="w-3 h-3" />
              )}
              <span>全部撤回</span>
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
      </div>

      <div className="mt-1.5 max-h-[156px] overflow-y-auto space-y-1.5 pr-0.5">
        {outcome.created.map((item) => {
          const itemUndone = undoneIds.has(item.event_id);
          const itemUndoing = undoingIds.has(item.event_id);
          return (
            <div
              key={item.event_id}
              className="flex items-center justify-between gap-2 rounded-[6px] bg-white/6 px-2.5 py-1.5"
            >
              <div className="min-w-0">
                <div
                  className={`font-medium truncate ${
                    itemUndone ? "line-through text-white/50" : "text-white"
                  }`}
                >
                  {item.summary}
                </div>
                <div className="text-[11px] text-white/65 truncate">
                  {item.display_time}
                </div>
              </div>

              <div className="flex items-center gap-1 shrink-0">
                {itemUndone ? (
                  <span className="px-2 py-0.5 rounded-[4px] bg-[#52C41A]/20 text-[#7AE582] text-[11px]">
                    已撤回
                  </span>
                ) : (
                  <>
                    <button
                      type="button"
                      onClick={() => void handleUndoOne(item.event_id)}
                      disabled={busy}
                      className="h-[22px] px-2 rounded-[4px] bg-white/12 hover:bg-white/22 disabled:opacity-50 text-white text-[11px] inline-flex items-center gap-1 cursor-pointer transition-colors"
                    >
                      {itemUndoing ? (
                        <Loader2 className="w-3 h-3 animate-spin" />
                      ) : (
                        <RotateCcw className="w-2.5 h-2.5" />
                      )}
                      <span>撤回</span>
                    </button>
                    {item.app_link && (
                      <button
                        type="button"
                        onClick={() => item.app_link && openExternalUrl(item.app_link)}
                        className="w-[22px] h-[22px] rounded-[4px] hover:bg-white/15 text-white/75 hover:text-white flex items-center justify-center cursor-pointer"
                        title="在飞书客户端查看"
                      >
                        <ExternalLink className="w-3 h-3" />
                      </button>
                    )}
                  </>
                )}
              </div>
            </div>
          );
        })}

        {outcome.failed.map((item, idx) => (
          <div
            key={`${item.summary}-${idx}`}
            className="rounded-[6px] bg-[#F54A45]/16 border border-[#F54A45]/30 px-2.5 py-1.5 text-[11px] text-[#FFD8D6]"
          >
            未写入：{item.summary}（{item.error}）
          </div>
        ))}
      </div>

      {undoError && (
        <div className="mt-1.5 text-[11px] text-[#FCA5A5] truncate">
          {undoError}
        </div>
      )}
    </div>
  );
}
