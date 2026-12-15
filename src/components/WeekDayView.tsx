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
import type { ParsedCalendarEvent, SurfaceMaterial } from "../types/calendar";

interface WeekDayViewProps {
  mode: "week" | "day";
  anchorDate: Date;
  today: Date;
  now: Date;
  events: ParsedCalendarEvent[];
  selectedEventUid: string | null;
  onSelectEvent: (ev: ParsedCalendarEvent, rect: DOMRect) => void;
  onDoubleClickEvent: (ev: ParsedCalendarEvent) => void;
  onDoubleClickTimeSlot?: (start: Date, end: Date) => void;
  scrollResetToken: number;
  surface: SurfaceMaterial;
}

const HOURS = Array.from({ length: 24 }, (_, i) => i);

export function WeekDayView({
  mode,
  anchorDate,
  today,
  now,
  events,
  selectedEventUid,
  onSelectEvent,
  onDoubleClickEvent,
  onDoubleClickTimeSlot,
  scrollResetToken,
  surface,
}: WeekDayViewProps) {
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const [viewportH, setViewportH] = useState<number>(520);

  const days = useMemo(
    () => (mode === "week" ? getWeekDays(anchorDate) : [anchorDate]),
    [mode, anchorDate]
  );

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
    () => countEarlyMorningEvents(events, days),
    [events, days]
  );

  useEffect(() => {
    const el = scrollContainerRef.current;
    if (!el) return;
    el.scrollTop = Math.max(0, WORKDAY_START_HOUR * hourHeight - 9);
  }, [mode, hourHeight, scrollResetToken]);

  const allDayByDay = useMemo(() => {
    return days.map((day) =>
      events.filter((ev) => ev.isAllDay && eventOccursOnDay(ev, day))
    );
  }, [days, events]);

  const hasAnyAllDay = useMemo(
    () => allDayByDay.some((list) => list.length > 0),
    [allDayByDay]
  );

  const timedByDay = useMemo(() => {
    return days.map((day) => layoutTimedEventsForDay(events, day, nowMs, hourHeight));
  }, [days, events, nowMs, hourHeight]);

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
                onDoubleClick={() => {
                  const { start, end } = computeDefaultDaySlotRange(day, now);
                  onDoubleClickTimeSlot?.(start, end);
                }}
                className={`border-l ${borderClass} px-2 pt-1 pb-1 flex flex-col select-none`}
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

      {/* Optional All-Day Strip (capped height so dense all-day rows never crush the 08:00-24:00 grid) */}
      {hasAnyAllDay && (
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
              return (
                <div
                  key={toDayKey(day)}
                  onDoubleClick={() => {
                    const { start, end } = computeDefaultDaySlotRange(day, now);
                    onDoubleClickTimeSlot?.(start, end);
                  }}
                  className={`border-l ${borderClass} px-1 py-0.5 flex flex-col gap-0.5 min-h-[24px] select-none`}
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
                          onSelectEvent(ev, e.currentTarget.getBoundingClientRect());
                        }}
                        onDoubleClick={(e) => {
                          e.stopPropagation();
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
                </div>
              );
            })}
          </div>
        </div>
      )}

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
              className="relative h-full grid"
              style={{ gridTemplateColumns: `repeat(${colCount}, minmax(0, 1fr))` }}
            >
              {days.map((day, dayIdx) => {
                const dayEvents = timedByDay[dayIdx];
                return (
                  <div
                    key={toDayKey(day)}
                    onDoubleClick={(e) => {
                      const rect = e.currentTarget.getBoundingClientRect();
                      if (rect.height <= 0) return;
                      const ratio = (e.clientY - rect.top) / rect.height;
                      const { start, end } = computeSlotRangeFromRatio(day, ratio);
                      onDoubleClickTimeSlot?.(start, end);
                    }}
                    className={`relative h-full border-l ${borderClass} select-none`}
                  >
                    {dayEvents.map((item) => {
                      const { event, topPx, heightPx, col, totalCols, isPast } = item;
                      const palette = getPaletteForFeishuColor(event.resolvedColor);
                      const isNeedsAction = event.self_rsvp_status === "needs_action";
                      const isDeclined = event.self_rsvp_status === "decline";
                      const isUltraCompact = heightPx <= 22;
                      const isSingleLine = heightPx <= 33;
                      const isSelected = selectedEventUid === event.uid;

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
                          onClick={(e) => {
                            e.stopPropagation();
                            onSelectEvent(event, e.currentTarget.getBoundingClientRect());
                          }}
                          onDoubleClick={(e) => {
                            e.stopPropagation();
                            onDoubleClickEvent(event);
                          }}
                          className={`absolute rounded-[4px] text-left overflow-hidden transition-shadow cursor-pointer ${
                            isSelected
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
