import { ArrowUp } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { getPaletteForFeishuColor } from "../lib/colors";
import {
  computeDefaultDaySlotRange,
  computeSlotRangeFromRatio,
  formatTimeHM,
  formatTimeRange,
  getGmtOffsetLabel,
  getWeekDays,
  isSameDay,
  toDayKey,
  WEEKDAY_LABELS_ZH,
} from "../lib/dateUtils";
import {
  countEarlyMorningEvents,
  eventOccursOnDay,
  layoutTimedEventsForDay,
  MIN_FIT_HOUR_HEIGHT,
  WORKDAY_SPAN_HOURS,
  WORKDAY_START_HOUR,
} from "../lib/eventLayout";
import type {
  AnchorBox,
  ParsedCalendarEvent,
  QuickCreateDraftState,
  SurfaceMaterial,
} from "../types/calendar";

interface PendingRescheduleOverlay {
  uid: string;
  startMs: number;
  endMs: number;
}

interface WeekDayViewProps {
  mode: "week" | "day";
  anchorDate: Date;
  today: Date;
  now: Date;
  events: ParsedCalendarEvent[];
  writableCalendarIds?: Set<string>;
  selectedEventUid: string | null;
  createDraft?: QuickCreateDraftState | null;
  pendingReschedule?: PendingRescheduleOverlay | null;
  onSelectEvent: (ev: ParsedCalendarEvent, rect: DOMRect) => void;
  onDoubleClickEvent: (ev: ParsedCalendarEvent) => void;
  onClickTimeSlot?: (start: Date, end: Date, anchorRect: AnchorBox, isAllDay?: boolean) => void;
  onDoubleClickTimeSlot?: (start: Date, end: Date) => void;
  onRescheduleEvent?: (ev: ParsedCalendarEvent, nextStart: Date, nextEnd: Date) => void;
  onDragBlockedHint?: (message: string) => void;
  scrollResetToken: number;
  surface: SurfaceMaterial;
}

type EventDragMode = "move" | "resize-start" | "resize-end";

interface ActiveEventDrag {
  event: ParsedCalendarEvent;
  mode: EventDragMode;
  targetDayIdx: number;
  startMin: number;
  endMin: number;
}

interface ActiveSlotDrag {
  dayIdx: number;
  startMin: number;
  endMin: number;
}

const HOURS = Array.from({ length: 24 }, (_, i) => i);
const SNAP_MINUTES = 15;
const MIN_DURATION_MINUTES = 15;

function snapMinutes(rawMin: number): number {
  return Math.round(rawMin / SNAP_MINUTES) * SNAP_MINUTES;
}

function clamp(v: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, v));
}

function makeDayTime(day: Date, minutesFromMidnight: number): Date {
  const safeMin = clamp(minutesFromMidnight, 0, 1440);
  if (safeMin >= 1440) {
    return new Date(day.getFullYear(), day.getMonth(), day.getDate() + 1, 0, 0, 0, 0);
  }
  return new Date(
    day.getFullYear(),
    day.getMonth(),
    day.getDate(),
    Math.floor(safeMin / 60),
    safeMin % 60,
    0,
    0
  );
}

export function WeekDayView({
  mode,
  anchorDate,
  today,
  now,
  events,
  writableCalendarIds,
  selectedEventUid,
  createDraft = null,
  pendingReschedule = null,
  onSelectEvent,
  onDoubleClickEvent,
  onClickTimeSlot,
  onDoubleClickTimeSlot,
  onRescheduleEvent,
  onDragBlockedHint,
  scrollResetToken,
  surface,
}: WeekDayViewProps) {
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const gridColsRef = useRef<HTMLDivElement>(null);
  const singleClickTimerRef = useRef<number | null>(null);
  const suppressClickUntilRef = useRef<number>(0);

  const [viewportH, setViewportH] = useState<number>(520);
  const [activeEventDrag, setActiveEventDrag] = useState<ActiveEventDrag | null>(null);
  const [activeSlotDrag, setActiveSlotDrag] = useState<ActiveSlotDrag | null>(null);

  useEffect(() => {
    return () => {
      if (singleClickTimerRef.current !== null) {
        window.clearTimeout(singleClickTimerRef.current);
      }
    };
  }, []);

  const scheduleSlotClick = (fn: () => void) => {
    if (singleClickTimerRef.current !== null) {
      window.clearTimeout(singleClickTimerRef.current);
    }
    singleClickTimerRef.current = window.setTimeout(() => {
      singleClickTimerRef.current = null;
      fn();
    }, 210);
  };

  const cancelPendingSlotClick = () => {
    if (singleClickTimerRef.current !== null) {
      window.clearTimeout(singleClickTimerRef.current);
      singleClickTimerRef.current = null;
    }
  };

  const days = useMemo(
    () => (mode === "week" ? getWeekDays(anchorDate) : [anchorDate]),
    [mode, anchorDate]
  );

  // Merge optimistic pending reschedule overlay so dropped cards stay put while CLI patch completes
  const effectiveEvents = useMemo(() => {
    if (!pendingReschedule) return events;
    return events.map((ev) => {
      if (ev.uid !== pendingReschedule.uid) return ev;
      const sDate = new Date(pendingReschedule.startMs);
      const eInc = new Date(Math.max(pendingReschedule.startMs, pendingReschedule.endMs - 1));
      return {
        ...ev,
        startMs: pendingReschedule.startMs,
        endMs: pendingReschedule.endMs,
        startDayKey: toDayKey(sDate),
        endDayKeyInclusive: toDayKey(eInc),
      };
    });
  }, [events, pendingReschedule]);

  // Always auto-fit 08:00 - 24:00 (16 full hours) into the live viewport height with zero scrolling needed
  useEffect(() => {
    const el = scrollContainerRef.current;
    if (!el) return;
    const update = () => {
      if (el.clientHeight > 100) {
        setViewportH(el.clientHeight);
      }
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const hourHeight = useMemo(() => {
    const fit = (viewportH - 12) / WORKDAY_SPAN_HOURS;
    return Math.max(MIN_FIT_HOUR_HEIGHT, Math.min(56, fit));
  }, [viewportH]);

  const totalGridHeight = hourHeight * 24;
  const gmtLabel = useMemo(() => getGmtOffsetLabel(), []);
  const nowMs = now.getTime();
  const nowMinutes = now.getHours() * 60 + now.getMinutes();
  const nowTopPx = (nowMinutes / 60) * hourHeight;

  const todayColIdx = useMemo(
    () => days.findIndex((d) => isSameDay(d, today)),
    [days, today]
  );

  const earlyMorningCount = useMemo(
    () => countEarlyMorningEvents(effectiveEvents, days),
    [effectiveEvents, days]
  );

  useEffect(() => {
    const el = scrollContainerRef.current;
    if (!el) return;
    el.scrollTop = Math.max(0, WORKDAY_START_HOUR * hourHeight - 9);
  }, [mode, hourHeight, scrollResetToken]);

  const allDayByDay = useMemo(() => {
    return days.map((day) =>
      effectiveEvents.filter((ev) => ev.isAllDay && eventOccursOnDay(ev, day))
    );
  }, [days, effectiveEvents]);

  const hasAnyAllDay = useMemo(
    () => allDayByDay.some((list) => list.length > 0),
    [allDayByDay]
  );

  const timedByDay = useMemo(() => {
    return days.map((day) => layoutTimedEventsForDay(effectiveEvents, day, nowMs, hourHeight));
  }, [days, effectiveEvents, nowMs, hourHeight]);

  const colCount = days.length;
  const isGlass = surface !== "feishu_solid";
  const borderClass =
    surface === "wallpaper_blend"
      ? "border-[#1F2329]/[0.10]"
      : surface === "acrylic"
        ? "border-[#1F2329]/[0.08]"
        : "border-[#EEF0F3]";
  const headerBorderClass =
    surface === "feishu_solid" ? "border-[#E5E6EB]" : "border-[#1F2329]/[0.10]";
  const axisBgClass = surface === "feishu_solid" ? "bg-white" : "bg-transparent";
  const nowChipBg =
    surface === "feishu_solid"
      ? "bg-white"
      : surface === "acrylic"
        ? "bg-white/85 rounded-[3px]"
        : "bg-white/75 rounded-[3px]";

  const canDragResizeEvent = (ev: ParsedCalendarEvent): boolean => {
    if (ev.isAllDay) return false;
    if (ev.recurring_event_id || ev.is_exception) return false;
    if (writableCalendarIds && !writableCalendarIds.has(ev.calendar_id)) return false;
    if (ev.organizer_calendar_id && ev.organizer_calendar_id !== ev.calendar_id) return false;
    // Multi-day spanning timed events keep Feishu editor for safety
    if (ev.startDayKey !== ev.endDayKeyInclusive) return false;
    return true;
  };

  const getBlockedReason = (ev: ParsedCalendarEvent): string => {
    if (ev.recurring_event_id || ev.is_exception) {
      return "重复日程暂不支持直接拖拽改期，请双击前往飞书客户端修改";
    }
    if (writableCalendarIds && !writableCalendarIds.has(ev.calendar_id)) {
      return "只读订阅日历无法直接拖拽修改";
    }
    if (ev.organizer_calendar_id && ev.organizer_calendar_id !== ev.calendar_id) {
      return "他人组织的日程请双击前往飞书客户端协调改期";
    }
    return "跨天日程请双击前往飞书客户端修改";
  };

  const startEventPointerGesture = (
    e: React.PointerEvent,
    ev: ParsedCalendarEvent,
    origDayIdx: number,
    dragMode: EventDragMode
  ) => {
    if (e.button !== 0 || !onRescheduleEvent || pendingReschedule) return;
    e.stopPropagation();

    const editable = canDragResizeEvent(ev);
    const startClientX = e.clientX;
    const startClientY = e.clientY;
    const origStartDate = new Date(ev.startMs);
    const origStartMin = origStartDate.getHours() * 60 + origStartDate.getMinutes();
    const rawDurMin = Math.max(MIN_DURATION_MINUTES, Math.round((ev.endMs - ev.startMs) / 60_000));
    const origEndMin = Math.min(1440, origStartMin + rawDurMin);

    let active = false;
    let blockedNotified = false;
    let latestDrag: ActiveEventDrag | null = null;

    const cleanup = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onCancel);
      window.removeEventListener("keydown", onKey);
    };

    const onKey = (ke: KeyboardEvent) => {
      if (ke.key === "Escape") {
        cleanup();
        setActiveEventDrag(null);
      }
    };

    const onMove = (me: PointerEvent) => {
      const dx = me.clientX - startClientX;
      const dy = me.clientY - startClientY;
      if (!active) {
        if (Math.hypot(dx, dy) < 6) return;
        if (!editable) {
          if (!blockedNotified) {
            blockedNotified = true;
            suppressClickUntilRef.current = Date.now() + 260;
            onDragBlockedHint?.(getBlockedReason(ev));
          }
          cleanup();
          return;
        }
        active = true;
        cancelPendingSlotClick();
      }

      const gridEl = gridColsRef.current;
      if (!gridEl) return;
      const gridRect = gridEl.getBoundingClientRect();
      if (gridRect.height <= 0 || gridRect.width <= 0) return;

      const deltaMin = snapMinutes(((me.clientY - startClientY) / gridRect.height) * 1440);
      let targetDayIdx = origDayIdx;
      let nextStartMin = origStartMin;
      let nextEndMin = origEndMin;

      if (dragMode === "move") {
        targetDayIdx = clamp(
          Math.floor(((me.clientX - gridRect.left) / gridRect.width) * colCount),
          0,
          colCount - 1
        );
        const dur = origEndMin - origStartMin;
        nextStartMin = clamp(origStartMin + deltaMin, 0, Math.max(0, 1440 - dur));
        nextEndMin = nextStartMin + dur;
      } else if (dragMode === "resize-end") {
        nextEndMin = clamp(origEndMin + deltaMin, origStartMin + MIN_DURATION_MINUTES, 1440);
      } else {
        nextStartMin = clamp(origStartMin + deltaMin, 0, origEndMin - MIN_DURATION_MINUTES);
      }

      latestDrag = {
        event: ev,
        mode: dragMode,
        targetDayIdx,
        startMin: nextStartMin,
        endMin: nextEndMin,
      };
      setActiveEventDrag(latestDrag);
    };

    const onUp = () => {
      cleanup();
      if (!active || !latestDrag) {
        setActiveEventDrag(null);
        return;
      }
      suppressClickUntilRef.current = Date.now() + 280;
      const committed = latestDrag;
      setActiveEventDrag(null);

      const targetDay = days[committed.targetDayIdx];
      const nextStart = makeDayTime(targetDay, committed.startMin);
      const nextEnd = makeDayTime(targetDay, committed.endMin);

      if (
        nextStart.getTime() !== ev.startMs ||
        nextEnd.getTime() !== ev.endMs
      ) {
        onRescheduleEvent(ev, nextStart, nextEnd);
      }
    };

    const onCancel = () => {
      cleanup();
      setActiveEventDrag(null);
    };

    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onCancel);
    window.addEventListener("keydown", onKey);
  };

  const startEmptyColumnDragGesture = (
    e: React.PointerEvent<HTMLDivElement>,
    day: Date,
    dayIdx: number
  ) => {
    if (e.button !== 0 || !onClickTimeSlot) return;
    if ((e.target as HTMLElement).closest("button")) return;

    const colEl = e.currentTarget;
    const colRect = colEl.getBoundingClientRect();
    if (colRect.height <= 0) return;

    const startClientY = e.clientY;
    const startRatio = clamp((startClientY - colRect.top) / colRect.height, 0, 0.9999);
    const anchorMin = clamp(
      Math.floor((startRatio * 1440) / SNAP_MINUTES) * SNAP_MINUTES,
      0,
      1440 - SNAP_MINUTES
    );

    let dragging = false;
    let latestSlot: ActiveSlotDrag | null = null;

    const cleanup = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onCancel);
      window.removeEventListener("keydown", onKey);
    };

    const onKey = (ke: KeyboardEvent) => {
      if (ke.key === "Escape") {
        cleanup();
        setActiveSlotDrag(null);
      }
    };

    const onMove = (me: PointerEvent) => {
      if (!dragging) {
        if (Math.abs(me.clientY - startClientY) < 10) return;
        dragging = true;
        cancelPendingSlotClick();
      }

      const liveRect = colEl.getBoundingClientRect();
      const ratio = clamp((me.clientY - liveRect.top) / liveRect.height, 0, 1);
      const currMin = clamp(snapMinutes(ratio * 1440), 0, 1440);

      let sMin = anchorMin;
      let eMin = currMin;
      if (eMin < sMin) {
        sMin = Math.min(currMin, anchorMin);
        eMin = Math.max(anchorMin + SNAP_MINUTES, sMin + SNAP_MINUTES);
      } else {
        eMin = Math.max(sMin + SNAP_MINUTES, currMin);
      }
      eMin = Math.min(1440, eMin);
      if (eMin <= sMin) {
        sMin = Math.max(0, eMin - SNAP_MINUTES);
      }

      latestSlot = { dayIdx, startMin: sMin, endMin: eMin };
      setActiveSlotDrag(latestSlot);
    };

    const onUp = () => {
      cleanup();
      if (!dragging || !latestSlot) {
        setActiveSlotDrag(null);
        return;
      }
      suppressClickUntilRef.current = Date.now() + 280;
      const finalSlot = latestSlot;
      setActiveSlotDrag(null);

      const liveRect = colEl.getBoundingClientRect();
      const start = makeDayTime(day, finalSlot.startMin);
      const end = makeDayTime(day, finalSlot.endMin);
      const slotTop = liveRect.top + (finalSlot.startMin / 1440) * liveRect.height;
      const slotH = Math.max(
        24,
        ((finalSlot.endMin - finalSlot.startMin) / 1440) * liveRect.height
      );
      const anchor: AnchorBox = {
        top: slotTop,
        left: liveRect.left,
        right: liveRect.right,
        bottom: slotTop + slotH,
        width: liveRect.width,
        height: slotH,
      };
      onClickTimeSlot(start, end, anchor, false);
    };

    const onCancel = () => {
      cleanup();
      setActiveSlotDrag(null);
    };

    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onCancel);
    window.addEventListener("keydown", onKey);
  };

  const handleScrollEarlyMorning = () => {
    const el = scrollContainerRef.current;
    if (el) {
      el.scrollTo({ top: 0, behavior: "smooth" });
    }
  };

  return (
    <div className="flex-1 min-h-0 flex flex-col bg-transparent overflow-hidden">
      {/* Sticky Day Column Headers */}
      <div className={`shrink-0 flex border-b ${headerBorderClass}`}>
        <div className="w-[52px] shrink-0 flex flex-col items-end justify-end pr-2 pb-1">
          {earlyMorningCount > 0 && (
            <button
              type="button"
              onClick={handleScrollEarlyMorning}
              className="mb-0.5 inline-flex items-center gap-0.5 text-[9.5px] text-[#3370FF] hover:underline cursor-pointer"
              title="00:00 - 08:00 有日程，点击滚到顶部查看"
            >
              <ArrowUp className="w-2.5 h-2.5" />
              <span>凌晨{earlyMorningCount}</span>
            </button>
          )}
          <span className="text-[10px] text-[#646A73] leading-none">{gmtLabel}</span>
        </div>

        <div
          className="flex-1 grid pr-[5px]"
          style={{ gridTemplateColumns: `repeat(${colCount}, minmax(0, 1fr))` }}
        >
          {days.map((day) => {
            const isToday = isSameDay(day, today);
            return (
              <div
                key={toDayKey(day)}
                onClick={(e) => {
                  if (Date.now() < suppressClickUntilRef.current) return;
                  const rect = e.currentTarget.getBoundingClientRect();
                  const anchor: AnchorBox = {
                    top: rect.top,
                    left: rect.left,
                    right: rect.right,
                    bottom: rect.bottom,
                    width: rect.width,
                    height: rect.height,
                  };
                  scheduleSlotClick(() => {
                    const s = new Date(
                      day.getFullYear(),
                      day.getMonth(),
                      day.getDate(),
                      0,
                      0,
                      0,
                      0
                    );
                    const endAllDay = new Date(
                      day.getFullYear(),
                      day.getMonth(),
                      day.getDate() + 1,
                      0,
                      0,
                      0,
                      0
                    );
                    onClickTimeSlot?.(s, endAllDay, anchor, true);
                  });
                }}
                onDoubleClick={() => {
                  cancelPendingSlotClick();
                  const { start, end } = computeDefaultDaySlotRange(day, now);
                  onDoubleClickTimeSlot?.(start, end);
                }}
                title="单击添加全天日程，双击前往飞书新建"
                className={`border-l ${borderClass} px-2 pt-1 pb-1 flex flex-col select-none cursor-pointer hover:bg-[#1F2329]/[0.03] transition-colors`}
              >
                <span
                  className={`text-[11.5px] leading-[15px] ${
                    isToday ? "text-[#3370FF] font-medium" : "text-[#646A73]"
                  }`}
                >
                  {WEEKDAY_LABELS_ZH[day.getDay()]}
                </span>
                <span
                  className={`text-[18px] leading-[23px] tracking-[-0.01em] ${
                    isToday ? "text-[#3370FF] font-semibold" : "text-[#1F2329] font-medium"
                  }`}
                >
                  {day.getDate()}
                </span>
              </div>
            );
          })}
        </div>
      </div>

      {/* Optional All-Day Strip (auto-appears when week has all-day events OR user is drafting an all-day event) */}
      {(() => {
        const allDayDraftStartKey =
          createDraft && createDraft.isAllDay ? toDayKey(createDraft.start) : null;
        const allDayDraftEndDate =
          createDraft && createDraft.isAllDay
            ? new Date(
                createDraft.end.getFullYear(),
                createDraft.end.getMonth(),
                createDraft.end.getDate() - 1,
                0,
                0,
                0,
                0
              )
            : null;
        const allDayDraftEndKey =
          createDraft && createDraft.isAllDay && allDayDraftEndDate
            ? toDayKey(
                allDayDraftEndDate >= createDraft.start
                  ? allDayDraftEndDate
                  : createDraft.start
              )
            : null;
        const hasAllDayDraftInView = Boolean(
          allDayDraftStartKey &&
            allDayDraftEndKey &&
            days.some((d) => {
              const dk = toDayKey(d);
              return dk >= allDayDraftStartKey && dk <= allDayDraftEndKey;
            })
        );

        if (!hasAnyAllDay && !hasAllDayDraftInView) return null;

        return (
          <div className={`shrink-0 flex border-b ${headerBorderClass} max-h-[82px] overflow-y-auto feishu-scroll`}>
            <div className="w-[52px] shrink-0 flex items-start justify-end pr-2 pt-1">
              <span className="text-[10px] text-[#646A73]">全天</span>
            </div>
            <div
              className="flex-1 grid pr-[5px]"
              style={{ gridTemplateColumns: `repeat(${colCount}, minmax(0, 1fr))` }}
            >
              {days.map((day, idx) => {
                const items = allDayByDay[idx];
                const dayKey = toDayKey(day);
                const showAllDayDraft = Boolean(
                  allDayDraftStartKey &&
                    allDayDraftEndKey &&
                    dayKey >= allDayDraftStartKey &&
                    dayKey <= allDayDraftEndKey
                );
                return (
                  <div
                    key={dayKey}
                    onClick={(e) => {
                      if (Date.now() < suppressClickUntilRef.current) return;
                      const rect = e.currentTarget.getBoundingClientRect();
                      const anchor: AnchorBox = {
                        top: rect.top,
                        left: rect.left,
                        right: rect.right,
                        bottom: rect.bottom,
                        width: rect.width,
                        height: rect.height,
                      };
                      scheduleSlotClick(() => {
                        const s = new Date(day.getFullYear(), day.getMonth(), day.getDate(), 0, 0, 0, 0);
                        const endAllDay = new Date(day.getFullYear(), day.getMonth(), day.getDate() + 1, 0, 0, 0, 0);
                        onClickTimeSlot?.(s, endAllDay, anchor, true);
                      });
                    }}
                    onDoubleClick={() => {
                      cancelPendingSlotClick();
                      const { start, end } = computeDefaultDaySlotRange(day, now);
                      onDoubleClickTimeSlot?.(start, end);
                    }}
                    title="单击添加全天日程"
                    className={`border-l ${borderClass} px-1 py-0.5 flex flex-col gap-0.5 min-h-[24px] select-none cursor-pointer`}
                  >
                    {items.map((ev) => {
                      const palette = getPaletteForFeishuColor(ev.resolvedColor);
                      const isPast = ev.endMs <= nowMs;
                      const isSelected = selectedEventUid === ev.uid;
                      return (
                        <button
                          key={ev.uid}
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            cancelPendingSlotClick();
                            onSelectEvent(ev, e.currentTarget.getBoundingClientRect());
                          }}
                          onDoubleClick={(e) => {
                            e.stopPropagation();
                            cancelPendingSlotClick();
                            onDoubleClickEvent(ev);
                          }}
                          className={`w-full h-[19px] rounded-[4px] px-1.5 flex items-center text-left text-[11px] font-medium truncate transition-shadow cursor-pointer ${
                            isSelected ? "ring-1 ring-[#3370FF] shadow-sm" : ""
                          }`}
                          style={{
                            backgroundColor: isPast ? palette.pastBg : palette.bg,
                            borderLeft: `3px solid ${isPast ? palette.pastBar : palette.bar}`,
                            color: isPast ? palette.pastTitle : palette.title,
                          }}
                          title={ev.summary}
                        >
                          <span className="truncate">{ev.summary}</span>
                        </button>
                      );
                    })}

                    {showAllDayDraft && (
                      <div className="w-full h-[19px] rounded-[4px] bg-[#E1ECFF]/95 border border-[#3370FF] border-l-[3px] px-1.5 flex items-center text-left text-[11px] font-medium text-[#1456F0] shadow-[0_1px_4px_rgba(51,112,255,0.22)] truncate pointer-events-none">
                        <span className="truncate">
                          {createDraft?.summary.trim() || "添加日程"}
                        </span>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        );
      })()}

      {/* 24-hour Timeline Grid (auto-fitted to 08:00-24:00) */}
      <div
        ref={scrollContainerRef}
        className="flex-1 min-h-0 overflow-y-auto overflow-x-hidden feishu-scroll relative"
      >
        <div className="flex relative" style={{ height: `${totalGridHeight}px` }}>
          <div className={`w-[52px] shrink-0 relative ${axisBgClass} select-none`}>
            {HOURS.slice(1).map((hour) => {
              const topPx = hour * hourHeight;
              const collidesWithNow =
                todayColIdx !== -1 && Math.abs(topPx - nowTopPx) < 10;
              if (collidesWithNow) return null;
              return (
                <div
                  key={hour}
                  className="absolute right-2 -translate-y-1/2 text-[10px] text-[#646A73] leading-none"
                  style={{ top: `${topPx}px` }}
                >
                  {hour < 10 ? `0${hour}:00` : `${hour}:00`}
                </div>
              );
            })}

            {todayColIdx !== -1 && (
              <div
                className={`absolute right-1.5 -translate-y-1/2 text-[10px] font-semibold text-[#F54A45] px-1 leading-none z-20 ${nowChipBg}`}
                style={{ top: `${nowTopPx}px` }}
              >
                {formatTimeHM(now)}
              </div>
            )}
          </div>

          <div className="flex-1 relative">
            <div className="absolute inset-0 pointer-events-none">
              {HOURS.map((hour) => (
                <div
                  key={hour}
                  className={`absolute left-0 right-0 border-t ${borderClass}`}
                  style={{ top: `${hour * hourHeight}px` }}
                />
              ))}
            </div>

            <div
              ref={gridColsRef}
              className="relative h-full grid"
              style={{ gridTemplateColumns: `repeat(${colCount}, minmax(0, 1fr))` }}
            >
              {days.map((day, dayIdx) => {
                const dayEvents = timedByDay[dayIdx];
                const showDraftBlock =
                  !activeSlotDrag &&
                  createDraft &&
                  !createDraft.isAllDay &&
                  isSameDay(createDraft.start, day);
                const draftTopPx = showDraftBlock
                  ? ((createDraft.start.getHours() * 60 + createDraft.start.getMinutes()) / 60) *
                    hourHeight
                  : 0;
                const draftDurHours = showDraftBlock
                  ? Math.max(
                      0.5,
                      Math.min(
                        24 - (createDraft.start.getHours() + createDraft.start.getMinutes() / 60),
                        (createDraft.end.getTime() - createDraft.start.getTime()) / 3600_000
                      )
                    )
                  : 0;
                const draftHeightPx = Math.max(20, draftDurHours * hourHeight);

                const showSlotDrag = activeSlotDrag && activeSlotDrag.dayIdx === dayIdx;
                const showEventGhost = activeEventDrag && activeEventDrag.targetDayIdx === dayIdx;

                return (
                  <div
                    key={toDayKey(day)}
                    onPointerDown={(e) => startEmptyColumnDragGesture(e, day, dayIdx)}
                    onClick={(e) => {
                      if (Date.now() < suppressClickUntilRef.current) return;
                      const rect = e.currentTarget.getBoundingClientRect();
                      if (rect.height <= 0) return;
                      const clickY = e.clientY;
                      const ratio = (clickY - rect.top) / rect.height;
                      const { start, end } = computeSlotRangeFromRatio(day, ratio);
                      const slotStartMin = start.getHours() * 60 + start.getMinutes();
                      const slotTop = rect.top + (slotStartMin / 1440) * rect.height;
                      const slotH = Math.max(
                        24,
                        ((end.getTime() - start.getTime()) / 86400_000) * rect.height
                      );
                      const anchor: AnchorBox = {
                        top: slotTop,
                        left: rect.left,
                        right: rect.right,
                        bottom: slotTop + slotH,
                        width: rect.width,
                        height: slotH,
                      };
                      scheduleSlotClick(() => {
                        onClickTimeSlot?.(start, end, anchor, false);
                      });
                    }}
                    onDoubleClick={(e) => {
                      cancelPendingSlotClick();
                      const rect = e.currentTarget.getBoundingClientRect();
                      if (rect.height <= 0) return;
                      const ratio = (e.clientY - rect.top) / rect.height;
                      const { start, end } = computeSlotRangeFromRatio(day, ratio);
                      onDoubleClickTimeSlot?.(start, end);
                    }}
                    className={`relative h-full border-l ${borderClass} select-none`}
                  >
                    {/* Live Empty-Slot Drag Selection Preview */}
                    {showSlotDrag && activeSlotDrag && (
                      <div
                        className="absolute left-[2px] right-[6px] rounded-[4px] bg-[#E1ECFF]/95 border border-[#3370FF] border-l-[3px] px-1.5 py-0.5 text-[11px] font-medium text-[#1456F0] shadow-[0_3px_10px_rgba(51,112,255,0.24)] z-25 pointer-events-none overflow-hidden"
                        style={{
                          top: `${(activeSlotDrag.startMin / 60) * hourHeight + 0.5}px`,
                          height: `${Math.max(18, ((activeSlotDrag.endMin - activeSlotDrag.startMin) / 60) * hourHeight)}px`,
                        }}
                      >
                        <div className="truncate leading-[15px]">
                          添加日程,{" "}
                          {formatTimeRange(
                            makeDayTime(day, activeSlotDrag.startMin).getTime(),
                            makeDayTime(day, activeSlotDrag.endMin).getTime()
                          )}
                        </div>
                      </div>
                    )}

                    {/* Live Create Popover Draft Preview */}
                    {showDraftBlock && createDraft && (
                      <div
                        className="absolute left-[2px] right-[6px] rounded-[4px] bg-[#E1ECFF]/95 border border-[#3370FF] border-l-[3px] px-1.5 py-0.5 text-[11px] font-medium text-[#1456F0] shadow-[0_2px_8px_rgba(51,112,255,0.22)] z-20 pointer-events-none overflow-hidden"
                        style={{
                          top: `${draftTopPx + 0.5}px`,
                          height: `${draftHeightPx}px`,
                        }}
                      >
                        <div className="truncate leading-[15px]">
                          {createDraft.summary.trim() || "添加日程"},{" "}
                          {formatTimeRange(
                            createDraft.start.getTime(),
                            createDraft.end.getTime()
                          )}
                        </div>
                      </div>
                    )}

                    {/* Live Event Drag / Resize Floating Ghost */}
                    {showEventGhost && activeEventDrag && (() => {
                      const ghostPal = getPaletteForFeishuColor(
                        activeEventDrag.event.resolvedColor
                      );
                      const ghostStartMs = makeDayTime(day, activeEventDrag.startMin).getTime();
                      const ghostEndMs = makeDayTime(day, activeEventDrag.endMin).getTime();
                      return (
                        <div
                          className="absolute left-[2px] right-[6px] rounded-[4px] px-1.5 py-0.5 ring-[1.5px] ring-[#3370FF] shadow-[0_8px_20px_rgba(51,112,255,0.28)] z-30 pointer-events-none overflow-hidden"
                          style={{
                            top: `${(activeEventDrag.startMin / 60) * hourHeight + 0.5}px`,
                            height: `${Math.max(18, ((activeEventDrag.endMin - activeEventDrag.startMin) / 60) * hourHeight)}px`,
                            backgroundColor: ghostPal.bg,
                            borderLeft: `3px solid ${ghostPal.bar}`,
                            color: ghostPal.title,
                          }}
                        >
                          <div className="truncate text-[11px] font-semibold leading-[15px]">
                            {activeEventDrag.event.summary}
                          </div>
                          <div
                            className="truncate text-[10px] leading-[13px]"
                            style={{ color: ghostPal.time }}
                          >
                            {formatTimeRange(ghostStartMs, ghostEndMs)}
                          </div>
                        </div>
                      );
                    })()}

                    {dayEvents.map((item) => {
                      const { event, topPx, heightPx, col, totalCols, isPast } = item;
                      const palette = getPaletteForFeishuColor(event.resolvedColor);
                      const isNeedsAction = event.self_rsvp_status === "needs_action";
                      const isDeclined = event.self_rsvp_status === "decline";
                      const isUltraCompact = heightPx <= 22;
                      const isSingleLine = heightPx <= 33;
                      const isSelected = selectedEventUid === event.uid;
                      const isBeingDragged = activeEventDrag?.event.uid === event.uid;
                      const isPendingSave = pendingReschedule?.uid === event.uid;
                      const isEditable = canDragResizeEvent(event);

                      const rawBg = isNeedsAction
                        ? "#FFFFFF"
                        : isPast
                          ? palette.pastBg
                          : palette.bg;
                      const bgColor = isGlass
                        ? isPast
                          ? `${rawBg}CC`
                          : `${rawBg}EB`
                        : rawBg;

                      const barColor = isPast ? palette.pastBar : palette.bar;
                      const titleColor = isPast ? palette.pastTitle : palette.title;
                      const timeColor = isPast ? palette.pastTime : palette.time;

                      const leftPct = (col / totalCols) * 100;
                      const widthPct = (1 / totalCols) * 100;
                      const rightInset = col === totalCols - 1 ? 6 : 2;

                      return (
                        <button
                          key={event.uid}
                          type="button"
                          onPointerDown={(e) =>
                            startEventPointerGesture(e, event, dayIdx, "move")
                          }
                          onClick={(e) => {
                            e.stopPropagation();
                            cancelPendingSlotClick();
                            if (Date.now() < suppressClickUntilRef.current) return;
                            onSelectEvent(event, e.currentTarget.getBoundingClientRect());
                          }}
                          onDoubleClick={(e) => {
                            e.stopPropagation();
                            cancelPendingSlotClick();
                            onDoubleClickEvent(event);
                          }}
                          className={`group absolute rounded-[4px] text-left overflow-hidden transition-shadow ${
                            isEditable ? "cursor-grab active:cursor-grabbing" : "cursor-pointer"
                          } ${
                            isBeingDragged
                              ? "opacity-35 z-10"
                              : isPendingSave
                                ? "ring-[1.5px] ring-[#3370FF]/70 opacity-85 z-15"
                                : isSelected
                                  ? "ring-[1.5px] ring-[#3370FF] shadow-md z-15"
                                  : "z-10 hover:brightness-[0.97]"
                          }`}
                          style={{
                            top: `${topPx + 0.5}px`,
                            height: `${heightPx}px`,
                            left: `calc(${leftPct}% + 2px)`,
                            width: `calc(${widthPct}% - ${rightInset + 2}px)`,
                            backgroundColor: bgColor,
                            border: isNeedsAction ? `1px solid ${barColor}` : undefined,
                          }}
                          title={`${event.summary} (${formatTimeRange(event.startMs, event.endMs)})`}
                        >
                          <span
                            className={`absolute left-0 top-0 bottom-0 w-[3px] ${
                              isNeedsAction ? "feishu-bar-tentative" : ""
                            }`}
                            style={{
                              backgroundColor: isNeedsAction ? undefined : barColor,
                              color: barColor,
                            }}
                          />

                          {/* Top & Bottom Edge Resize Handles for Editable Personal Events */}
                          {isEditable && heightPx >= 22 && (
                            <span
                              onPointerDown={(e) =>
                                startEventPointerGesture(e, event, dayIdx, "resize-start")
                              }
                              onClick={(e) => e.stopPropagation()}
                              onDoubleClick={(e) => e.stopPropagation()}
                              className="absolute top-0 left-[4px] right-0 h-[5px] cursor-ns-resize z-20"
                            />
                          )}
                          {isEditable && (
                            <span
                              onPointerDown={(e) =>
                                startEventPointerGesture(e, event, dayIdx, "resize-end")
                              }
                              onClick={(e) => e.stopPropagation()}
                              onDoubleClick={(e) => e.stopPropagation()}
                              className="absolute bottom-0 left-[4px] right-0 h-[6px] cursor-ns-resize z-20"
                            />
                          )}

                          {isSingleLine ? (
                            <div
                              className={`h-full pl-[6px] pr-1 flex items-center leading-none overflow-hidden ${
                                isUltraCompact ? "text-[10.5px]" : "text-[11px]"
                              } ${isDeclined ? "line-through opacity-65" : ""}`}
                              style={{ color: titleColor }}
                            >
                              <div className="truncate w-full">
                                <span className={isPast ? "font-medium" : "font-semibold"}>
                                  {event.summary}
                                </span>
                                <span className="font-normal" style={{ color: timeColor }}>
                                  , {formatTimeRange(event.startMs, event.endMs)}
                                </span>
                              </div>
                            </div>
                          ) : (
                            <div
                              className={`h-full pl-[6px] pr-1 py-[2px] flex flex-col overflow-hidden ${
                                isDeclined ? "line-through opacity-65" : ""
                              }`}
                            >
                              <div
                                className={`text-[11.5px] ${
                                  isPast ? "font-medium" : "font-semibold"
                                } leading-[15px] break-words overflow-hidden`}
                                style={{
                                  color: titleColor,
                                  display: "-webkit-box",
                                  WebkitBoxOrient: "vertical",
                                  WebkitLineClamp: heightPx >= 52 ? 2 : 1,
                                }}
                              >
                                {event.summary}
                              </div>
                              <div
                                className="text-[10.5px] leading-[14px] truncate"
                                style={{ color: timeColor }}
                              >
                                {formatTimeRange(event.startMs, event.endMs)}
                              </div>
                            </div>
                          )}
                        </button>
                      );
                    })}
                  </div>
                );
              })}
            </div>

            {todayColIdx !== -1 && (
              <div
                className="absolute left-0 right-0 pointer-events-none z-20"
                style={{ top: `${nowTopPx}px` }}
              >
                <div className="w-full h-[1px] bg-[#F54A45]" />
                <div
                  className="absolute top-0 w-[6.5px] h-[6.5px] rounded-full bg-[#F54A45] -translate-x-1/2 -translate-y-[2.75px]"
                  style={{ left: `${(todayColIdx / colCount) * 100}%` }}
                />
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
