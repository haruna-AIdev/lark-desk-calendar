import { X } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { getPaletteForFeishuColor } from "../lib/colors";
import {
  formatTimeHM,
  getMonthGridDays,
  isSameDay,
  isSameMonth,
  toDayKey,
  WEEKDAY_LABELS_ZH,
} from "../lib/dateUtils";
import { getEventsForMonthDay } from "../lib/eventLayout";
import type {
  AnchorBox,
  ParsedCalendarEvent,
  QuickCreateDraftState,
  SurfaceMaterial,
} from "../types/calendar";

interface MonthViewProps {
  anchorDate: Date;
  today: Date;
  now: Date;
  events: ParsedCalendarEvent[];
  selectedEventUid: string | null;
  createDraft?: QuickCreateDraftState | null;
  onSelectEvent: (ev: ParsedCalendarEvent, rect: DOMRect) => void;
  onDoubleClickEvent: (ev: ParsedCalendarEvent) => void;
  onClickDaySlot?: (day: Date, anchorRect: AnchorBox) => void;
  onDoubleClickDaySlot?: (day: Date) => void;
  onJumpToDay?: (day: Date) => void;
  surface: SurfaceMaterial;
}

interface OverflowDayState {
  day: Date;
  events: ParsedCalendarEvent[];
  rect: DOMRect;
}

export function MonthView({
  anchorDate,
  today,
  now,
  events,
  selectedEventUid,
  createDraft = null,
  onSelectEvent,
  onDoubleClickEvent,
  onClickDaySlot,
  onDoubleClickDaySlot,
  onJumpToDay,
  surface,
}: MonthViewProps) {
  const gridRef = useRef<HTMLDivElement>(null);
  const overflowRef = useRef<HTMLDivElement>(null);
  const singleClickTimerRef = useRef<number | null>(null);
  const [maxVisibleRows, setMaxVisibleRows] = useState<number>(4);
  const [overflowDay, setOverflowDay] = useState<OverflowDayState | null>(null);

  useEffect(() => {
    return () => {
      if (singleClickTimerRef.current !== null) {
        window.clearTimeout(singleClickTimerRef.current);
      }
    };
  }, []);

  const scheduleDayClick = (fn: () => void) => {
    if (singleClickTimerRef.current !== null) {
      window.clearTimeout(singleClickTimerRef.current);
    }
    singleClickTimerRef.current = window.setTimeout(() => {
      singleClickTimerRef.current = null;
      fn();
    }, 210);
  };

  const cancelPendingDayClick = () => {
    if (singleClickTimerRef.current !== null) {
      window.clearTimeout(singleClickTimerRef.current);
      singleClickTimerRef.current = null;
    }
  };

  const days = useMemo(() => getMonthGridDays(anchorDate, false), [anchorDate]);
  const weekCount = Math.max(5, Math.ceil(days.length / 7));
  const nowMs = now.getTime();
  const todayWeekday = today.getDay();
  const isViewingTodayMonth = isSameMonth(anchorDate, today);

  useEffect(() => {
    const el = gridRef.current;
    if (!el) return;

    const computeBudget = () => {
      const rowHeight = el.clientHeight / weekCount;
      const usable = rowHeight - 30;
      const slots = Math.max(1, Math.floor(usable / 19));
      setMaxVisibleRows(slots);
    };

    computeBudget();
    const ro = new ResizeObserver(computeBudget);
    ro.observe(el);
    return () => ro.disconnect();
  }, [weekCount]);

  useEffect(() => {
    if (!overflowDay) return;
    const handleDown = (e: MouseEvent) => {
      if (overflowRef.current && !overflowRef.current.contains(e.target as Node)) {
        setOverflowDay(null);
      }
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOverflowDay(null);
    };
    document.addEventListener("mousedown", handleDown);
    document.addEventListener("keydown", handleEsc);
    return () => {
      document.removeEventListener("mousedown", handleDown);
      document.removeEventListener("keydown", handleEsc);
    };
  }, [overflowDay]);

  const eventsByDay = useMemo(() => {
    return days.map((day) => getEventsForMonthDay(events, day));
  }, [days, events]);

  const borderClass =
    surface === "feishu_solid" ? "border-[#EEF0F3]" : "border-[#1F2329]/[0.09]";
  const headerBorderClass =
    surface === "feishu_solid" ? "border-[#E5E6EB]" : "border-[#1F2329]/[0.10]";
  const todayCellBg =
    surface === "feishu_solid"
      ? "bg-[#F5F6F7]"
      : surface === "acrylic"
        ? "bg-[#3370FF]/[0.08]"
        : "bg-[#3370FF]/[0.11]";

  const renderEventRow = (ev: ParsedCalendarEvent, inPopover = false) => {
    const palette = getPaletteForFeishuColor(ev.resolvedColor);
    const isPast = ev.endMs <= nowMs;
    const isNeedsAction = ev.self_rsvp_status === "needs_action";
    const isDeclined = ev.self_rsvp_status === "decline";
    const isSelected = selectedEventUid === ev.uid;

    if (ev.isAllDay) {
      return (
        <button
          key={ev.uid}
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            cancelPendingDayClick();
            onSelectEvent(ev, e.currentTarget.getBoundingClientRect());
          }}
          onDoubleClick={(e) => {
            e.stopPropagation();
            cancelPendingDayClick();
            onDoubleClickEvent(ev);
          }}
          className={`w-full h-[18px] rounded-[3px] px-1.5 flex items-center text-left text-[11px] font-medium truncate cursor-pointer transition-colors ${
            isSelected ? "ring-1 ring-[#3370FF]" : ""
          } ${isDeclined ? "line-through opacity-60" : ""}`}
          style={{
            backgroundColor: isPast ? palette.pastBg : palette.bg,
            borderLeft: `2.5px solid ${isPast ? palette.pastBar : palette.bar}`,
            color: isPast ? palette.pastTitle : palette.title,
          }}
          title={ev.summary}
        >
          <span className="truncate">{ev.summary}</span>
        </button>
      );
    }

    const dotColor = isPast ? palette.pastDot : palette.dot;
    const textColor = isPast
      ? surface === "wallpaper_blend"
        ? "#646A73"
        : "#8F959E"
      : "#1F2329";

    return (
      <button
        key={ev.uid}
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          cancelPendingDayClick();
          onSelectEvent(ev, e.currentTarget.getBoundingClientRect());
        }}
        onDoubleClick={(e) => {
          e.stopPropagation();
          cancelPendingDayClick();
          onDoubleClickEvent(ev);
        }}
        className={`w-full ${
          inPopover ? "h-[24px] px-1.5" : "h-[18px] px-1"
        } rounded-[3px] flex items-center gap-[5px] text-left transition-colors cursor-pointer ${
          isSelected ? "bg-[#E8F0FE]" : "hover:bg-black/[0.05]"
        } ${isDeclined ? "line-through opacity-60" : ""}`}
        title={`${formatTimeHM(ev.startMs)} ${ev.summary}`}
      >
        <span
          className="w-[5.5px] h-[5.5px] rounded-full shrink-0"
          style={
            isNeedsAction
              ? {
                  border: `1.5px solid ${dotColor}`,
                  backgroundColor: "transparent",
                }
              : {
                  backgroundColor: dotColor,
                }
          }
        />
        <span
          className="text-[11px] font-semibold leading-none shrink-0"
          style={{ color: textColor }}
        >
          {formatTimeHM(ev.startMs)}
        </span>
        <span
          className="text-[11px] leading-none truncate flex-1"
          style={{ color: textColor }}
        >
          {ev.summary}
        </span>
      </button>
    );
  };

  const overflowStyle = useMemo(() => {
    if (!overflowDay) return undefined;
    const cardW = 248;
    const cardH = Math.min(300, 44 + overflowDay.events.length * 26);
    const left = Math.min(
      Math.max(12, overflowDay.rect.left),
      window.innerWidth - cardW - 12
    );
    const top = Math.min(
      Math.max(48, overflowDay.rect.top - 10),
      window.innerHeight - cardH - 12
    );
    return { left, top, width: cardW };
  }, [overflowDay]);

  return (
    <div className="flex-1 min-h-0 flex flex-col bg-transparent overflow-hidden relative">
      {/* Weekday Header Row */}
      <div className={`shrink-0 grid grid-cols-7 h-[28px] border-b ${headerBorderClass}`}>
        {WEEKDAY_LABELS_ZH.map((label, idx) => {
          const highlight = isViewingTodayMonth && idx === todayWeekday;
          return (
            <div
              key={label}
              className={`px-2 flex items-center text-[11.5px] ${
                highlight ? "text-[#3370FF] font-semibold" : "text-[#646A73]"
              }`}
            >
              {label}
            </div>
          );
        })}
      </div>

      {/* 7-column Month Grid */}
      <div
        ref={gridRef}
        className="flex-1 min-h-0 grid grid-cols-7"
        style={{ gridTemplateRows: `repeat(${weekCount}, minmax(0, 1fr))` }}
      >
        {days.map((day, idx) => {
          const inMonth = isSameMonth(day, anchorDate);
          const isToday = isSameDay(day, today);
          const dayEvents = eventsByDay[idx];
          const isFirstOfMonth = day.getDate() === 1;
          const showMonthPrefix = isFirstOfMonth || (idx === 0 && !inMonth);

          const needsOverflow = dayEvents.length > maxVisibleRows;
          const visibleCount = needsOverflow
            ? Math.max(0, maxVisibleRows - 1)
            : dayEvents.length;
          const visibleEvents = dayEvents.slice(0, visibleCount);
          const hiddenCount = dayEvents.length - visibleEvents.length;

          const dayKey = toDayKey(day);
          const draftStartKey = createDraft ? toDayKey(createDraft.start) : null;
          const draftEndDate =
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
          const draftEndKey = createDraft
            ? createDraft.isAllDay && draftEndDate
              ? toDayKey(draftEndDate >= createDraft.start ? draftEndDate : createDraft.start)
              : toDayKey(createDraft.start)
            : null;
          const isDraftDay = Boolean(
            draftStartKey && draftEndKey && dayKey >= draftStartKey && dayKey <= draftEndKey
          );

          return (
            <div
              key={toDayKey(day)}
              onClick={(e) => {
                const rect = e.currentTarget.getBoundingClientRect();
                const anchor: AnchorBox = {
                  top: rect.top,
                  left: rect.left,
                  right: rect.right,
                  bottom: rect.bottom,
                  width: rect.width,
                  height: rect.height,
                };
                scheduleDayClick(() => onClickDaySlot?.(day, anchor));
              }}
              onDoubleClick={() => {
                cancelPendingDayClick();
                onDoubleClickDaySlot?.(day);
              }}
              className={`border-r border-b ${borderClass} px-1.5 pt-1 pb-0.5 flex flex-col min-h-0 overflow-hidden select-none ${
                isDraftDay
                  ? "bg-[#3370FF]/[0.07] ring-1 ring-inset ring-[#3370FF]/60"
                  : isToday
                    ? todayCellBg
                    : "bg-transparent"
              }`}
            >
              <div className="h-[22px] mb-[1px] flex items-center shrink-0">
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    cancelPendingDayClick();
                    onJumpToDay?.(day);
                  }}
                  onDoubleClick={(e) => {
                    e.stopPropagation();
                    cancelPendingDayClick();
                  }}
                  className="cursor-pointer rounded-full focus:outline-none"
                  title={`查看 ${day.getMonth() + 1}月${day.getDate()}日 日视图`}
                >
                  {isToday ? (
                    <span className="w-[22px] h-[22px] rounded-full bg-[#3370FF] text-white text-[12px] font-semibold flex items-center justify-center leading-none hover:brightness-95">
                      {day.getDate()}
                    </span>
                  ) : (
                    <span
                      className={`px-1 text-[12.5px] leading-[20px] rounded hover:bg-black/[0.06] inline-block ${
                        inMonth
                          ? isFirstOfMonth
                            ? "text-[#1F2329] font-medium"
                            : "text-[#1F2329]"
                          : "text-[#646A73]/75"
                      }`}
                    >
                      {showMonthPrefix
                        ? `${day.getMonth() + 1}月${day.getDate()}日`
                        : day.getDate()}
                    </span>
                  )}
                </button>
              </div>

              <div className="flex-1 min-h-0 flex flex-col gap-[1px] overflow-hidden">
                {visibleEvents.map((ev) => renderEventRow(ev))}

                {hiddenCount > 0 && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      const cellRect =
                        e.currentTarget.parentElement?.parentElement?.getBoundingClientRect() ||
                        e.currentTarget.getBoundingClientRect();
                      setOverflowDay({
                        day,
                        events: dayEvents,
                        rect: cellRect,
                      });
                    }}
                    onDoubleClick={(e) => e.stopPropagation()}
                    className="h-[18px] px-1.5 rounded-[3px] text-left text-[11px] text-[#646A73] hover:text-[#3370FF] hover:bg-black/[0.05] transition-colors cursor-pointer shrink-0"
                  >
                    还有 {hiddenCount} 项
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {/* Floating Day Overflow Popover ("还有 N 项") */}
      {overflowDay && overflowStyle && (
        <div
          ref={overflowRef}
          style={{
            left: `${overflowStyle.left}px`,
            top: `${overflowStyle.top}px`,
            width: `${overflowStyle.width}px`,
          }}
          className="fixed z-50 rounded-[10px] bg-white/96 backdrop-blur-md border border-[#DEE0E3] shadow-[0_8px_24px_rgba(31,35,41,0.16)] p-2.5 flex flex-col max-h-[300px]"
        >
          <div className="flex items-center justify-between mb-2 pl-1">
            <span className="text-[13px] font-semibold text-[#1F2329]">
              {overflowDay.day.getMonth() + 1}月{overflowDay.day.getDate()}日{" "}
              <span className="text-[#646A73] font-normal">
                {WEEKDAY_LABELS_ZH[overflowDay.day.getDay()]}
              </span>
            </span>
            <button
              type="button"
              onClick={() => setOverflowDay(null)}
              className="w-6 h-6 rounded-[4px] flex items-center justify-center text-[#646A73] hover:bg-[#F2F3F5] cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
          <div className="flex-1 overflow-y-auto feishu-scroll flex flex-col gap-0.5">
            {overflowDay.events.map((ev) => renderEventRow(ev, true))}
          </div>
        </div>
      )}
    </div>
  );
}
