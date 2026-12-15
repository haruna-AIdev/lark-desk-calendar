import type { CalendarViewMode, ParsedCalendarEvent, RawCalendarEvent } from "../types/calendar";

export const WEEKDAY_LABELS_SHORT = ["日", "一", "二", "三", "四", "五", "六"] as const;
export const WEEKDAY_LABELS_ZH = ["周日", "周一", "周二", "周三", "周四", "周五", "周六"] as const;

export function pad2(n: number): string {
  return n < 10 ? `0${n}` : String(n);
}

export function toDayKey(d: Date): string {
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

export function parseLocalDateKey(dateStr: string): Date {
  const [y, m, d] = dateStr.split("-").map(Number);
  return new Date(y, (m || 1) - 1, d || 1, 0, 0, 0, 0);
}

export function startOfDay(d: Date): Date {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate(), 0, 0, 0, 0);
}

export function addDays(d: Date, delta: number): Date {
  const copy = new Date(d.getFullYear(), d.getMonth(), d.getDate() + delta, 0, 0, 0, 0);
  return copy;
}

export function addMonths(d: Date, delta: number): Date {
  return new Date(d.getFullYear(), d.getMonth() + delta, 1, 0, 0, 0, 0);
}

export function isSameDay(a: Date, b: Date): boolean {
  return (
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate()
  );
}

export function isSameMonth(a: Date, b: Date): boolean {
  return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth();
}

/** Sunday-anchored week start matching Feishu Windows calendar reference screenshots */
export function startOfWeek(d: Date): Date {
  const base = startOfDay(d);
  return addDays(base, -base.getDay());
}

export function getWeekDays(anchor: Date): Date[] {
  const start = startOfWeek(anchor);
  return Array.from({ length: 7 }, (_, i) => addDays(start, i));
}

/** Generate 5- or 6-week month grid (Sunday..Saturday) matching Feishu Month View */
export function getMonthGridDays(anchor: Date, forceSixWeeks = false): Date[] {
  const firstOfMonth = new Date(anchor.getFullYear(), anchor.getMonth(), 1);
  const lastOfMonth = new Date(anchor.getFullYear(), anchor.getMonth() + 1, 0);
  const gridStart = startOfWeek(firstOfMonth);
  const gridEnd = addDays(startOfWeek(lastOfMonth), 6);

  const days: Date[] = [];
  let cursor = gridStart;
  while (cursor <= gridEnd) {
    days.push(cursor);
    cursor = addDays(cursor, 1);
  }

  if (forceSixWeeks) {
    while (days.length < 42) {
      days.push(addDays(days[days.length - 1], 1));
    }
  }
  return days;
}

/** Query window (unix seconds) covering current view plus buffer for instant navigation */
export function getFetchRangeForView(
  anchor: Date,
  view: CalendarViewMode
): { startSec: number; endSec: number; rangeKey: string } {
  let rangeStart: Date;
  let rangeEnd: Date;

  if (view === "month") {
    const grid = getMonthGridDays(anchor, false);
    rangeStart = grid[0];
    rangeEnd = addDays(grid[grid.length - 1], 1);
  } else {
    // For Day and Week views, fetch a 36-day single-call window centered on the week
    const ws = startOfWeek(anchor);
    rangeStart = addDays(ws, -14);
    rangeEnd = addDays(ws, 22);
  }

  const startSec = Math.floor(rangeStart.getTime() / 1000);
  const endSec = Math.floor(rangeEnd.getTime() / 1000);
  return {
    startSec,
    endSec,
    rangeKey: `${toDayKey(rangeStart)}_${toDayKey(rangeEnd)}`,
  };
}

export function formatTimeHM(dateOrMs: Date | number): string {
  const d = typeof dateOrMs === "number" ? new Date(dateOrMs) : dateOrMs;
  return `${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

export function formatTimeRange(startMs: number, endMs: number): string {
  return `${formatTimeHM(startMs)} - ${formatTimeHM(endMs)}`;
}

/** Exact Feishu toolbar date title matching native Windows screenshots */
export function formatToolbarTitle(anchor: Date, view: CalendarViewMode): string {
  if (view === "month") {
    return `${anchor.getFullYear()}年${anchor.getMonth() + 1}月`;
  }
  if (view === "day") {
    return `${anchor.getFullYear()}年${anchor.getMonth() + 1}月${anchor.getDate()}日 ${WEEKDAY_LABELS_ZH[anchor.getDay()]}`;
  }
  // Week view: e.g. "2026年12月6日 - 12日" / "2026年11月29日 - 12月5日"
  const start = startOfWeek(anchor);
  const end = addDays(start, 6);
  if (start.getFullYear() === end.getFullYear()) {
    if (start.getMonth() === end.getMonth()) {
      return `${start.getFullYear()}年${start.getMonth() + 1}月${start.getDate()}日 - ${end.getDate()}日`;
    }
    return `${start.getFullYear()}年${start.getMonth() + 1}月${start.getDate()}日 - ${end.getMonth() + 1}月${end.getDate()}日`;
  }
  return `${start.getFullYear()}年${start.getMonth() + 1}月${start.getDate()}日 - ${end.getFullYear()}年${end.getMonth() + 1}月${end.getDate()}日`;
}

/** Format detail popover date-time line in Feishu style */
export function formatEventDetailTime(ev: ParsedCalendarEvent): string {
  const start = new Date(ev.startMs);
  const end = new Date(ev.endMs);
  const startWeekday = WEEKDAY_LABELS_ZH[start.getDay()];

  if (ev.isAllDay) {
    const inclusiveEnd = parseLocalDateKey(ev.endDayKeyInclusive);
    if (ev.startDayKey === ev.endDayKeyInclusive) {
      return `${start.getMonth() + 1}月${start.getDate()}日 (${startWeekday}) · 全天`;
    }
    const endWeekday = WEEKDAY_LABELS_ZH[inclusiveEnd.getDay()];
    return `${start.getMonth() + 1}月${start.getDate()}日 (${startWeekday}) - ${inclusiveEnd.getMonth() + 1}月${inclusiveEnd.getDate()}日 (${endWeekday}) · 全天`;
  }

  if (isSameDay(start, end)) {
    return `${start.getMonth() + 1}月${start.getDate()}日 (${startWeekday})  ${formatTimeHM(start)} - ${formatTimeHM(end)}`;
  }

  const endWeekday = WEEKDAY_LABELS_ZH[end.getDay()];
  return `${start.getMonth() + 1}月${start.getDate()}日 (${startWeekday}) ${formatTimeHM(start)} - ${end.getMonth() + 1}月${end.getDate()}日 (${endWeekday}) ${formatTimeHM(end)}`;
}

/** Local timezone short label for Week/Day left gutter (e.g. "GMT+8") */
export function getGmtOffsetLabel(): string {
  const offsetMin = -new Date().getTimezoneOffset();
  const sign = offsetMin >= 0 ? "+" : "-";
  const absMin = Math.abs(offsetMin);
  const hours = Math.floor(absMin / 60);
  const mins = absMin % 60;
  return mins === 0 ? `GMT${sign}${hours}` : `GMT${sign}${hours}:${pad2(mins)}`;
}

/** ISO-8601 local timestamp with explicit numeric timezone offset (e.g. 2026-12-09T16:05:00+08:00) */
export function formatLocalIsoWithOffset(d: Date): string {
  const offsetMin = -d.getTimezoneOffset();
  const sign = offsetMin >= 0 ? "+" : "-";
  const absMin = Math.abs(offsetMin);
  const oh = pad2(Math.floor(absMin / 60));
  const om = pad2(absMin % 60);
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}T${pad2(d.getHours())}:${pad2(d.getMinutes())}:${pad2(d.getSeconds())}${sign}${oh}:${om}`;
}

/** Pre-computed 14-day calendar table so LLMs never miscalculate "下周三 / 本周五" */
export function buildFourteenDayCalendarContext(now: Date): string {
  const today = startOfDay(now);
  const lines: string[] = [];
  for (let i = 0; i < 14; i++) {
    const d = addDays(today, i);
    const wd = WEEKDAY_LABELS_ZH[d.getDay()];
    const rel =
      i === 0 ? "今天" : i === 1 ? "明天" : i === 2 ? "后天" : `+${i}天`;
    lines.push(`${rel}: ${toDayKey(d)} (${wd})`);
  }
  return lines.join("\n");
}

export function parseRawEvent(
  raw: RawCalendarEvent,
  calendarColorMap: Map<string, number>
): ParsedCalendarEvent | null {
  if (raw.status === "cancelled") {
    return null;
  }

  const isAllDay = Boolean(raw.start_time?.date && !raw.start_time?.timestamp);
  let startMs: number;
  let endMs: number;
  let startDayKey: string;
  let endDayKeyInclusive: string;

  if (isAllDay && raw.start_time.date) {
    const startDate = parseLocalDateKey(raw.start_time.date);
    const rawEndDate = raw.end_time?.date
      ? parseLocalDateKey(raw.end_time.date)
      : addDays(startDate, 1);
    const safeEndDate = rawEndDate > startDate ? rawEndDate : addDays(startDate, 1);

    startMs = startDate.getTime();
    endMs = safeEndDate.getTime();
    startDayKey = toDayKey(startDate);
    endDayKeyInclusive = toDayKey(addDays(safeEndDate, -1));
  } else if (raw.start_time?.timestamp) {
    startMs = Number(raw.start_time.timestamp) * 1000;
    const parsedEnd = raw.end_time?.timestamp
      ? Number(raw.end_time.timestamp) * 1000
      : startMs + 30 * 60_000;
    endMs = parsedEnd > startMs ? parsedEnd : startMs + 30 * 60_000;

    const startDate = new Date(startMs);
    const inclusiveEndDate = new Date(Math.max(startMs, endMs - 1));
    startDayKey = toDayKey(startDate);
    endDayKeyInclusive = toDayKey(inclusiveEndDate);
  } else {
    return null;
  }

  const fallbackCalColor = calendarColorMap.get(raw.calendar_id) ?? -11034625;
  const resolvedColor = raw.color !== -1 && raw.color !== 0 ? raw.color : fallbackCalColor;

  const meetingUrl = raw.vchat?.meeting_url?.trim() || "";
  const hasMeeting = Boolean(meetingUrl && raw.vchat?.vc_type !== "no_meeting");

  return {
    ...raw,
    uid: `${raw.calendar_id}::${raw.event_id}::${startMs}`,
    isAllDay,
    startMs,
    endMs,
    startDayKey,
    endDayKeyInclusive,
    resolvedColor,
    hasMeeting,
  };
}

/** Snap a vertical click ratio [0, 1) within a 24h day column to a 30-min slot (default 1h duration). */
export function computeSlotRangeFromRatio(
  day: Date,
  ratio: number
): { start: Date; end: Date } {
  const clamped = Math.min(0.9999, Math.max(0, Number.isFinite(ratio) ? ratio : 0));
  const rawMinutes = clamped * 24 * 60;
  const slotMinutes = Math.min(23 * 60 + 30, Math.max(0, Math.floor(rawMinutes / 30) * 30));
  const start = new Date(
    day.getFullYear(),
    day.getMonth(),
    day.getDate(),
    Math.floor(slotMinutes / 60),
    slotMinutes % 60,
    0,
    0
  );
  const durationMin = slotMinutes >= 23 * 60 + 30 ? 30 : 60;
  const end = new Date(start.getTime() + durationMin * 60_000);
  return { start, end };
}

/** Default 1-hour slot when double-clicking a day header, all-day row, or month cell. */
export function computeDefaultDaySlotRange(
  day: Date,
  now: Date
): { start: Date; end: Date } {
  if (isSameDay(day, now)) {
    const nowMinutes = now.getHours() * 60 + now.getMinutes();
    const nextHalfHour = Math.min(23 * 60 + 30, Math.ceil((nowMinutes + 1) / 30) * 30);
    const start = new Date(
      day.getFullYear(),
      day.getMonth(),
      day.getDate(),
      Math.floor(nextHalfHour / 60),
      nextHalfHour % 60,
      0,
      0
    );
    const durationMin = nextHalfHour >= 23 * 60 + 30 ? 30 : 60;
    return { start, end: new Date(start.getTime() + durationMin * 60_000) };
  }

  const start = new Date(day.getFullYear(), day.getMonth(), day.getDate(), 9, 0, 0, 0);
  return { start, end: new Date(start.getTime() + 60 * 60_000) };
}

/** Official Feishu / Lark AppLink URL opening the Create Event view pre-filled with start/end unix seconds (and optional summary). */
export function buildFeishuCreateEventUrl(
  start: Date,
  end: Date,
  preferLark = false,
  summary?: string
): string {
  const host = preferLark ? "https://applink.larksuite.com" : "https://applink.feishu.cn";
  const startSec = Math.floor(start.getTime() / 1000);
  const rawEndSec = Math.floor(end.getTime() / 1000);
  const endSec = rawEndSec > startSec ? rawEndSec : startSec + 3600;
  const params = new URLSearchParams({
    startTime: String(startSec),
    endTime: String(endSec),
  });
  const trimmedSummary = summary?.trim();
  if (trimmedSummary) {
    params.set("summary", trimmedSummary);
  }
  return `${host}/client/calendar/event/create?${params.toString()}`;
}
