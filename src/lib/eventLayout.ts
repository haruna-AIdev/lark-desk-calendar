import type { ParsedCalendarEvent } from "../types/calendar";
import { addDays, startOfDay, toDayKey } from "./dateUtils";

export const CLASSIC_HOUR_HEIGHT = 44;
export const MIN_FIT_HOUR_HEIGHT = 25; // Guarantees 08:00-24:00 stays crisp even in compact desktop sizes
export const WORKDAY_START_HOUR = 8;
export const WORKDAY_SPAN_HOURS = 16; // 08:00 -> 24:00 (16 full hours on one screen, zero scrolling)

export interface PositionedTimedEvent {
  event: ParsedCalendarEvent;
  topPx: number;
  heightPx: number;
  durationMinutes: number;
  col: number;
  totalCols: number;
  isPast: boolean;
  isOngoing: boolean;
}

/** Check if an event overlaps a given local day */
export function eventOccursOnDay(ev: ParsedCalendarEvent, day: Date): boolean {
  const dayStart = startOfDay(day).getTime();
  const dayEnd = addDays(day, 1).getTime();
  if (ev.isAllDay) {
    const key = toDayKey(day);
    return key >= ev.startDayKey && key <= ev.endDayKeyInclusive;
  }
  return ev.startMs < dayEnd && ev.endMs > dayStart;
}

/**
 * Lay out timed events for a single day column with non-overlapping cluster packing,
 * dynamically adapting to the active `hourHeight` (08:00-24:00 auto-fit or classic 44px/hr).
 */
export function layoutTimedEventsForDay(
  events: ParsedCalendarEvent[],
  day: Date,
  nowMs: number,
  hourHeight: number
): PositionedTimedEvent[] {
  const dayStartMs = startOfDay(day).getTime();
  const dayEndMs = addDays(day, 1).getTime();

  const timed = events
    .filter((ev) => !ev.isAllDay && ev.startMs < dayEndMs && ev.endMs > dayStartMs)
    .map((ev) => {
      const clampedStart = Math.max(ev.startMs, dayStartMs);
      const clampedEnd = Math.min(ev.endMs, dayEndMs);
      // Use local wall-clock hours/minutes so DST spring-forward / fall-back days never shift by ±60m
      const startMin =
        clampedStart <= dayStartMs
          ? 0
          : (() => {
              const d = new Date(clampedStart);
              return d.getHours() * 60 + d.getMinutes() + d.getSeconds() / 60;
            })();
      const rawEndMin =
        clampedEnd >= dayEndMs
          ? 24 * 60
          : (() => {
              const d = new Date(clampedEnd);
              return d.getHours() * 60 + d.getMinutes() + d.getSeconds() / 60;
            })();
      const endMin = Math.max(startMin + 20, rawEndMin);
      return {
        event: ev,
        startMin,
        endMin,
        durationMinutes: (ev.endMs - ev.startMs) / 60_000,
      };
    })
    .sort((a, b) => {
      if (a.startMin !== b.startMin) return a.startMin - b.startMin;
      return b.endMin - a.endMin;
    });

  if (timed.length === 0) return [];

  const clusters: (typeof timed)[] = [];
  let currentCluster: typeof timed = [];
  let clusterMaxEnd = -1;

  for (const item of timed) {
    if (currentCluster.length === 0 || item.startMin < clusterMaxEnd) {
      currentCluster.push(item);
      clusterMaxEnd = Math.max(clusterMaxEnd, item.endMin);
    } else {
      clusters.push(currentCluster);
      currentCluster = [item];
      clusterMaxEnd = item.endMin;
    }
  }
  if (currentCluster.length > 0) {
    clusters.push(currentCluster);
  }

  const minCardHeight = hourHeight < 32 ? 17 : 20;
  const positioned: PositionedTimedEvent[] = [];

  for (const cluster of clusters) {
    const colEndMins: number[] = [];
    const assigned: { item: (typeof timed)[number]; col: number }[] = [];

    for (const item of cluster) {
      let placedCol = -1;
      for (let c = 0; c < colEndMins.length; c++) {
        if (colEndMins[c] <= item.startMin) {
          placedCol = c;
          colEndMins[c] = item.endMin;
          break;
        }
      }
      if (placedCol === -1) {
        placedCol = colEndMins.length;
        colEndMins.push(item.endMin);
      }
      assigned.push({ item, col: placedCol });
    }

    const totalCols = Math.max(1, colEndMins.length);
    for (const { item, col } of assigned) {
      const topPx = (item.startMin / 60) * hourHeight;
      const rawHeight = ((item.endMin - item.startMin) / 60) * hourHeight;
      const heightPx = Math.max(minCardHeight, rawHeight - 1.5);
      positioned.push({
        event: item.event,
        topPx,
        heightPx,
        durationMinutes: item.durationMinutes,
        col,
        totalCols,
        isPast: item.event.endMs <= nowMs,
        isOngoing: item.event.startMs <= nowMs && item.event.endMs > nowMs,
      });
    }
  }

  return positioned;
}

/** Count how many timed events in the visible days start before 08:00 */
export function countEarlyMorningEvents(events: ParsedCalendarEvent[], days: Date[]): number {
  let count = 0;
  for (const day of days) {
    const d0 = startOfDay(day).getTime();
    const d8 = new Date(
      day.getFullYear(),
      day.getMonth(),
      day.getDate(),
      WORKDAY_START_HOUR,
      0,
      0,
      0
    ).getTime();
    for (const ev of events) {
      if (!ev.isAllDay && ev.startMs < d8 && ev.endMs > d0) {
        count++;
      }
    }
  }
  return count;
}

/** Sort events within a Month view day cell: all-day first, then chronological */
export function getEventsForMonthDay(
  events: ParsedCalendarEvent[],
  day: Date
): ParsedCalendarEvent[] {
  return events
    .filter((ev) => eventOccursOnDay(ev, day))
    .sort((a, b) => {
      if (a.isAllDay !== b.isAllDay) return a.isAllDay ? -1 : 1;
      return a.startMs - b.startMs;
    });
}
