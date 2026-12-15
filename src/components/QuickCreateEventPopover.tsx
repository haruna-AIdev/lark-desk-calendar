import {
  AlignLeft,
  Calendar,
  Clock,
  Loader2,
  Maximize2,
  Video,
  X,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { getPaletteForFeishuColor } from "../lib/colors";
import {
  addDays,
  computeDefaultDaySlotRange,
  formatLocalIsoWithOffset,
  formatTimeHM,
  parseLocalDateKey,
  toDayKey,
} from "../lib/dateUtils";
import { createManualEvent } from "../lib/tauri";
import type {
  CalendarInfo,
  QuickAddOutcome,
  QuickCreateDraftState,
} from "../types/calendar";

interface QuickCreateEventPopoverProps {
  draft: QuickCreateDraftState | null;
  calendars: CalendarInfo[];
  onUpdateDraft: (patch: Partial<Pick<QuickCreateDraftState, "start" | "end" | "isAllDay" | "summary">>) => void;
  onClose: (fromOutsidePointer?: boolean) => void;
  onCreated: (outcome: QuickAddOutcome) => void;
  onOpenMoreInFeishu: (start: Date, end: Date, summary: string) => void;
}

function createIdempotencyKey(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return `ldc_m_${crypto.randomUUID().replace(/-/g, "").slice(0, 26)}`;
  }
  return `ldc_m_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 12)}`;
}

function parseDateAndTime(dateKey: string, timeHM: string): Date | null {
  if (!dateKey || !timeHM) return null;
  const parts = dateKey.split("-").map(Number);
  const hm = timeHM.split(":").map(Number);
  if (parts.length !== 3 || hm.length < 2) return null;
  const [y, m, d] = parts;
  const [hh, mm] = hm;
  if (!Number.isFinite(y) || !Number.isFinite(m) || !Number.isFinite(d)) return null;
  if (!Number.isFinite(hh) || !Number.isFinite(mm)) return null;
  return new Date(y, m - 1, d, hh, mm, 0, 0);
}

export function QuickCreateEventPopover({
  draft,
  calendars,
  onUpdateDraft,
  onClose,
  onCreated,
  onOpenMoreInFeishu,
}: QuickCreateEventPopoverProps) {
  const cardRef = useRef<HTMLDivElement>(null);
  const titleRef = useRef<HTMLInputElement>(null);

  const writableCalendars = useMemo(() => {
    const list = calendars.filter((c) => c.role === "owner" || c.role === "writer");
    return list.length > 0 ? list : calendars.slice(0, 1);
  }, [calendars]);

  const defaultCalendarId = useMemo(() => {
    const primary = writableCalendars.find((c) => c.type === "primary");
    return primary?.calendar_id || writableCalendars[0]?.calendar_id || "primary";
  }, [writableCalendars]);

  const [summary, setSummary] = useState("");
  const [startDateKey, setStartDateKey] = useState("");
  const [startTimeHM, setStartTimeHM] = useState("09:00");
  const [endDateKey, setEndDateKey] = useState("");
  const [endTimeHM, setEndTimeHM] = useState("10:00");
  const [isAllDay, setIsAllDay] = useState(false);
  const [needVideoMeeting, setNeedVideoMeeting] = useState(false);
  const [description, setDescription] = useState("");
  const [calendarId, setCalendarId] = useState(defaultCalendarId);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const draftIdempRef = useRef<{ sig: string; key: string } | null>(null);
  const draftSessionKey = draft
    ? `${draft.anchorRect.left}_${draft.anchorRect.top}_${draft.anchorRect.width}_${draft.anchorRect.height}`
    : "";

  // Re-initialize form whenever a fresh slot popover opens
  useEffect(() => {
    if (!draft) return;
    setSummary(draft.summary || "");
    setStartDateKey(toDayKey(draft.start));
    if (draft.isAllDay) {
      const inclusiveEnd = addDays(draft.end, -1);
      const fallbackTimed = computeDefaultDaySlotRange(draft.start, new Date());
      setStartTimeHM(formatTimeHM(fallbackTimed.start));
      setEndDateKey(toDayKey(inclusiveEnd >= draft.start ? inclusiveEnd : draft.start));
      setEndTimeHM(formatTimeHM(fallbackTimed.end));
    } else {
      setStartTimeHM(formatTimeHM(draft.start));
      setEndDateKey(toDayKey(draft.end));
      setEndTimeHM(formatTimeHM(draft.end));
    }
    setIsAllDay(draft.isAllDay);
    setNeedVideoMeeting(false);
    setDescription("");
    setCalendarId(defaultCalendarId);
    setError(null);
    draftIdempRef.current = null;
    setTimeout(() => titleRef.current?.focus(), 20);
    // Only reset when a new anchor box opens, not when live-updating draft time/summary
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draftSessionKey, defaultCalendarId]);

  useEffect(() => {
    if (!draft) return;
    const handleMouseDown = (e: MouseEvent) => {
      if (submitting) return;
      if (cardRef.current && !cardRef.current.contains(e.target as Node)) {
        onClose(true);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !submitting) {
        onClose(false);
      }
    };
    document.addEventListener("mousedown", handleMouseDown, true);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handleMouseDown, true);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [draft, submitting, onClose]);

  const positionStyle = useMemo(() => {
    if (!draft) return undefined;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const margin = 10;
    const cardWidth = Math.min(352, vw - margin * 2);
    const estimatedHeight = 320;
    const { anchorRect } = draft;

    let left = anchorRect.right + 10;
    let centeredHorizontally = false;
    if (left + cardWidth > vw - margin) {
      left = anchorRect.left - cardWidth - 10;
    }
    if (left < margin) {
      left = Math.max(margin, Math.round((vw - cardWidth) / 2));
      centeredHorizontally = true;
    }

    let top =
      centeredHorizontally && anchorRect.height <= 64
        ? anchorRect.bottom + (draft.isAllDay ? 32 : 10)
        : anchorRect.top - 16;
    if (top + estimatedHeight > vh - margin) {
      top = Math.max(margin + 36, vh - estimatedHeight - margin);
    }
    if (top < margin + 36) {
      top = margin + 36;
    }

    return { left, top, width: cardWidth, maxHeight: vh - 48 };
  }, [draft]);

  if (!draft || !positionStyle) return null;

  const selectedCal = writableCalendars.find((c) => c.calendar_id === calendarId);
  const calColor = getPaletteForFeishuColor(selectedCal?.color ?? -11034625).bar;

  const syncStartTime = (nextDateKey: string, nextTimeHM: string) => {
    const prevStart = parseDateAndTime(startDateKey, startTimeHM);
    const prevEnd = parseDateAndTime(endDateKey, endTimeHM);
    const prevDurationMs =
      prevStart && prevEnd && prevEnd > prevStart
        ? prevEnd.getTime() - prevStart.getTime()
        : 60 * 60_000;

    setStartDateKey(nextDateKey);
    setStartTimeHM(nextTimeHM);
    setError(null);

    const nextStart = parseDateAndTime(nextDateKey, nextTimeHM);
    if (nextStart) {
      const nextEnd = new Date(nextStart.getTime() + prevDurationMs);
      setEndDateKey(toDayKey(nextEnd));
      setEndTimeHM(formatTimeHM(nextEnd));
      onUpdateDraft({ start: nextStart, end: nextEnd });
    }
  };

  const syncEndTime = (nextDateKey: string, nextTimeHM: string) => {
    setEndDateKey(nextDateKey);
    setEndTimeHM(nextTimeHM);
    setError(null);
    const curStart = parseDateAndTime(startDateKey, startTimeHM);
    const nextEnd = parseDateAndTime(nextDateKey, nextTimeHM);
    if (curStart && nextEnd && nextEnd > curStart) {
      onUpdateDraft({ start: curStart, end: nextEnd });
    }
  };

  const handleToggleAllDay = (checked: boolean) => {
    setIsAllDay(checked);
    setError(null);
    if (checked) {
      const s = parseLocalDateKey(startDateKey);
      const e = parseLocalDateKey(endDateKey);
      const safeEnd = e >= s ? e : s;
      setEndDateKey(toDayKey(safeEnd));
      onUpdateDraft({ isAllDay: true, start: s, end: addDays(safeEnd, 1) });
    } else {
      const s = parseDateAndTime(startDateKey, startTimeHM) || draft.start;
      const e = parseDateAndTime(endDateKey, endTimeHM);
      const safeEnd = e && e > s ? e : new Date(s.getTime() + 60 * 60_000);
      setEndDateKey(toDayKey(safeEnd));
      setEndTimeHM(formatTimeHM(safeEnd));
      onUpdateDraft({ isAllDay: false, start: s, end: safeEnd });
    }
  };

  const computeCurrentRange = (): { start: Date; end: Date } | null => {
    if (isAllDay) {
      const s = parseLocalDateKey(startDateKey);
      const eInc = parseLocalDateKey(endDateKey);
      if (eInc < s) return null;
      return { start: s, end: addDays(eInc, 1) };
    }
    const s = parseDateAndTime(startDateKey, startTimeHM);
    const e = parseDateAndTime(endDateKey, endTimeHM);
    if (!s || !e || e <= s) return null;
    return { start: s, end: e };
  };

  const handleOpenMore = () => {
    const range = computeCurrentRange();
    const fallbackStart = draft.start;
    const fallbackEnd = draft.end;
    const s = range ? range.start : fallbackStart;
    const e = range ? range.end : fallbackEnd;
    onOpenMoreInFeishu(s, e, summary);
    onClose(false);
  };

  const handleSave = async () => {
    if (submitting) return;
    const trimmedTitle = summary.trim();
    if (!trimmedTitle) {
      setError("请输入日程主题");
      titleRef.current?.focus();
      return;
    }

    const range = computeCurrentRange();
    if (!range) {
      setError(isAllDay ? "结束日期不能早于开始日期" : "结束时间必须晚于开始时间");
      return;
    }

    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || "Asia/Shanghai";
    const startIso = isAllDay ? undefined : formatLocalIsoWithOffset(range.start);
    const endIso = isAllDay ? undefined : formatLocalIsoWithOffset(range.end);
    const startDate = isAllDay ? toDayKey(range.start) : undefined;
    const endDate = isAllDay ? toDayKey(range.end) : undefined;

    const sig = `${calendarId}|${trimmedTitle}|${isAllDay}|${startIso || startDate}|${endIso || endDate}|${needVideoMeeting}|${description.trim()}`;
    if (!draftIdempRef.current || draftIdempRef.current.sig !== sig) {
      draftIdempRef.current = { sig, key: createIdempotencyKey() };
    }

    setSubmitting(true);
    setError(null);
    try {
      const isPrimary =
        calendarId === "primary" ||
        writableCalendars.find((c) => c.calendar_id === calendarId)?.type === "primary";

      const outcome = await createManualEvent({
        calendarId: isPrimary ? "primary" : calendarId,
        summary: trimmedTitle,
        description: description.trim(),
        isAllDay,
        startIso,
        endIso,
        startDate,
        endDate,
        timezone: tz,
        needVideoMeeting,
        idempotencyKey: draftIdempRef.current.key,
      });
      draftIdempRef.current = null;
      onClose(false);
      onCreated(outcome);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.includes("超时")) {
        setError(`${msg}（再次点「保存」将自动防重提交）`);
      } else {
        setError(msg);
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleTitleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter") {
      if (e.nativeEvent.isComposing || e.keyCode === 229) return;
      e.preventDefault();
      void handleSave();
    }
  };

  return (
    <div
      ref={cardRef}
      style={{
        left: `${positionStyle.left}px`,
        top: `${positionStyle.top}px`,
        width: `${positionStyle.width}px`,
        maxHeight: `${positionStyle.maxHeight}px`,
      }}
      onClick={(e) => e.stopPropagation()}
      onDoubleClick={(e) => e.stopPropagation()}
      className="fixed z-50 rounded-[10px] bg-white/98 backdrop-blur-md border border-[#DEE0E3] shadow-[0_12px_34px_rgba(31,35,41,0.18)] overflow-hidden flex flex-col"
    >
      {/* Top-right expand & close actions matching native Feishu inline popover */}
      <div className="px-3 pt-2 pb-0.5 flex items-center justify-end gap-1 shrink-0">
        <button
          type="button"
          onClick={handleOpenMore}
          disabled={submitting}
          className="w-[24px] h-[24px] rounded-[5px] flex items-center justify-center text-[#646A73] hover:bg-[#F2F3F5] hover:text-[#3370FF] transition-colors cursor-pointer"
          title="在飞书客户端打开完整创建页（添加参会人、会议室等）"
        >
          <Maximize2 className="w-[13px] h-[13px]" />
        </button>
        <button
          type="button"
          onClick={() => onClose(false)}
          disabled={submitting}
          className="w-[24px] h-[24px] rounded-[5px] flex items-center justify-center text-[#646A73] hover:bg-[#F2F3F5] hover:text-[#1F2329] transition-colors cursor-pointer"
          title="关闭 (Esc)"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Form Body */}
      <div className="px-4 pb-3 pt-0.5 flex flex-col gap-3 overflow-y-auto feishu-scroll">
        {/* Title Input */}
        <div>
          <input
            ref={titleRef}
            type="text"
            value={summary}
            disabled={submitting}
            onChange={(e) => {
              const val = e.target.value;
              setSummary(val);
              setError(null);
              onUpdateDraft({ summary: val });
            }}
            onKeyDown={handleTitleKeyDown}
            placeholder="添加主题"
            className="w-full pb-1.5 border-b border-[#E5E6EB] focus:border-[#3370FF] bg-transparent text-[15px] font-medium text-[#1F2329] placeholder:text-[#8F959E] focus:outline-none transition-colors select-text"
          />
        </div>

        {/* Date & Time Row */}
        <div className="flex items-start gap-2.5">
          <Clock className="w-[14px] h-[14px] text-[#646A73] mt-[6px] shrink-0" />
          <div className="flex-1 min-w-0 flex flex-col gap-1.5">
            <div className="flex items-center flex-wrap gap-1.5 text-[12px] text-[#1F2329]">
              <input
                type="date"
                value={startDateKey}
                disabled={submitting}
                onChange={(e) => {
                  const val = e.target.value;
                  if (!val) return;
                  if (isAllDay) {
                    setStartDateKey(val);
                    const s = parseLocalDateKey(val);
                    const eInc = parseLocalDateKey(endDateKey);
                    const safeEnd = eInc >= s ? eInc : s;
                    setEndDateKey(toDayKey(safeEnd));
                    onUpdateDraft({ start: s, end: addDays(safeEnd, 1) });
                  } else {
                    syncStartTime(val, startTimeHM);
                  }
                }}
                className="h-[26px] px-1.5 rounded-[5px] border border-transparent hover:border-[#DEE0E3] focus:border-[#3370FF] bg-[#F5F6F7] text-[12px] text-[#1F2329] focus:bg-white focus:outline-none"
              />

              {!isAllDay && (
                <input
                  type="time"
                  value={startTimeHM}
                  disabled={submitting}
                  onChange={(e) => {
                    if (e.target.value) syncStartTime(startDateKey, e.target.value);
                  }}
                  className="h-[26px] px-1.5 rounded-[5px] border border-transparent hover:border-[#DEE0E3] focus:border-[#3370FF] bg-[#F5F6F7] text-[12px] text-[#1F2329] focus:bg-white focus:outline-none"
                />
              )}

              <span className="text-[#8F959E] px-0.5">-</span>

              {!isAllDay && (
                <input
                  type="time"
                  value={endTimeHM}
                  disabled={submitting}
                  onChange={(e) => {
                    if (e.target.value) syncEndTime(endDateKey, e.target.value);
                  }}
                  className="h-[26px] px-1.5 rounded-[5px] border border-transparent hover:border-[#DEE0E3] focus:border-[#3370FF] bg-[#F5F6F7] text-[12px] text-[#1F2329] focus:bg-white focus:outline-none"
                />
              )}

              {(isAllDay || endDateKey !== startDateKey) && (
                <input
                  type="date"
                  value={endDateKey}
                  disabled={submitting}
                  onChange={(e) => {
                    const val = e.target.value;
                    if (!val) return;
                    if (isAllDay) {
                      setEndDateKey(val);
                      const s = parseLocalDateKey(startDateKey);
                      const eInc = parseLocalDateKey(val);
                      if (eInc >= s) {
                        onUpdateDraft({ start: s, end: addDays(eInc, 1) });
                      }
                    } else {
                      syncEndTime(val, endTimeHM);
                    }
                  }}
                  className="h-[26px] px-1.5 rounded-[5px] border border-transparent hover:border-[#DEE0E3] focus:border-[#3370FF] bg-[#F5F6F7] text-[12px] text-[#1F2329] focus:bg-white focus:outline-none"
                />
              )}
            </div>

            <label className="inline-flex items-center gap-1.5 text-[11.5px] text-[#646A73] w-fit cursor-pointer select-none">
              <input
                type="checkbox"
                checked={isAllDay}
                disabled={submitting}
                onChange={(e) => handleToggleAllDay(e.target.checked)}
                className="accent-[#3370FF] w-3.5 h-3.5 cursor-pointer"
              />
              <span>全天</span>
            </label>
          </div>
        </div>

        {/* Feishu Video Conference Toggle */}
        <div className="flex items-center gap-2.5">
          <Video
            className={`w-[14px] h-[14px] shrink-0 ${
              needVideoMeeting ? "text-[#3370FF]" : "text-[#646A73]"
            }`}
          />
          <button
            type="button"
            disabled={submitting}
            onClick={() => setNeedVideoMeeting((v) => !v)}
            className={`h-[26px] px-2.5 rounded-[5px] text-[12px] transition-colors cursor-pointer inline-flex items-center gap-1.5 border ${
              needVideoMeeting
                ? "bg-[#EBF2FF] border-[#3370FF]/35 text-[#3370FF] font-medium"
                : "bg-[#F5F6F7] border-transparent text-[#646A73] hover:bg-[#EBEDF0]"
            }`}
          >
            <span>{needVideoMeeting ? "已开启飞书视频会议" : "添加飞书视频会议"}</span>
          </button>
        </div>

        {/* Description Input */}
        <div className="flex items-start gap-2.5">
          <AlignLeft className="w-[14px] h-[14px] text-[#646A73] mt-[6px] shrink-0" />
          <textarea
            rows={2}
            value={description}
            disabled={submitting}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="添加描述（选填）"
            className="flex-1 min-w-0 px-2 py-1 rounded-[5px] bg-[#F5F6F7] focus:bg-white border border-transparent focus:border-[#3370FF] text-[12px] leading-[17px] text-[#1F2329] placeholder:text-[#8F959E] resize-none focus:outline-none select-text"
          />
        </div>

        {/* Writable Calendar Selector */}
        {writableCalendars.length > 0 && (
          <div className="flex items-center gap-2.5">
            <Calendar className="w-[14px] h-[14px] text-[#646A73] shrink-0" />
            <div className="flex items-center gap-1.5 flex-1 min-w-0">
              <span
                className="w-[9px] h-[9px] rounded-[2px] shrink-0"
                style={{ backgroundColor: calColor }}
              />
              {writableCalendars.length === 1 ? (
                <span className="text-[12px] text-[#1F2329] truncate">
                  {writableCalendars[0].summary_alias || writableCalendars[0].summary}
                  {writableCalendars[0].type === "primary" ? "（我）" : ""}
                </span>
              ) : (
                <select
                  value={calendarId}
                  disabled={submitting}
                  onChange={(e) => setCalendarId(e.target.value)}
                  className="h-[26px] max-w-full pr-5 pl-1.5 rounded-[5px] bg-[#F5F6F7] hover:bg-[#EBEDF0] text-[12px] text-[#1F2329] focus:outline-none focus:ring-1 focus:ring-[#3370FF] cursor-pointer truncate"
                >
                  {writableCalendars.map((cal) => (
                    <option key={cal.calendar_id} value={cal.calendar_id}>
                      {cal.summary_alias || cal.summary}
                      {cal.type === "primary" ? "（我）" : ""}
                    </option>
                  ))}
                </select>
              )}
            </div>
          </div>
        )}

        {error && (
          <div className="px-2.5 py-1.5 rounded-[5px] bg-[#FEF5F4] border border-[#FBDCD9] text-[11.5px] text-[#C22723] break-words">
            {error}
          </div>
        )}
      </div>

      {/* Footer Bar: Left "更多选项" -> Feishu Client, Right "取消" / "保存" */}
      <div className="px-4 py-2.5 bg-[#FAFBFC] border-t border-[#EEF0F3] flex items-center justify-between gap-2 shrink-0">
        <button
          type="button"
          onClick={handleOpenMore}
          disabled={submitting}
          className="text-[12px] text-[#3370FF] hover:text-[#245BDB] hover:underline cursor-pointer transition-colors"
          title="在飞书客户端打开完整创建页（添加参会人、群、会议室或会议设置）"
        >
          更多选项
        </button>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => onClose(false)}
            disabled={submitting}
            className="h-[28px] px-3 rounded-[6px] border border-[#DEE0E3] bg-white hover:bg-[#F2F3F5] text-[12px] text-[#1F2329] cursor-pointer transition-colors"
          >
            取消
          </button>
          <button
            type="button"
            onClick={() => void handleSave()}
            disabled={submitting || !summary.trim()}
            className="h-[28px] px-3.5 rounded-[6px] bg-[#3370FF] hover:bg-[#245BDB] active:bg-[#1456F0] disabled:opacity-45 text-white text-[12px] font-medium inline-flex items-center gap-1 cursor-pointer transition-colors"
          >
            {submitting ? (
              <>
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                <span>保存中</span>
              </>
            ) : (
              <span>保存</span>
            )}
          </button>
        </div>
      </div>
    </div>
  );
}
