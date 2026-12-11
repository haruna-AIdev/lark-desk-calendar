import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { checkLarkCli, fetchCalendarEvents, listCalendars } from "../lib/tauri";
import { getFetchRangeForView, parseRawEvent } from "../lib/dateUtils";
import type {
  CalendarInfo,
  CalendarViewMode,
  LarkCliStatus,
  ParsedCalendarEvent,
  RawCalendarEvent,
} from "../types/calendar";

const AUTO_REFRESH_INTERVAL_MS = 5 * 60 * 1000;
const STORAGE_KEY_ENABLED_CALS_PREFIX = "lark_desk_enabled_cals_v2_";
const STORAGE_KEY_OFFLINE_CACHE_V2 = "lark_desk_offline_events_v2";
const LEGACY_OFFLINE_CACHE_KEY = "lark_desk_offline_events_v1";
const LEGACY_ENABLED_CALS_KEY = "lark_desk_enabled_calendars_v1";
const OFFLINE_CACHE_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000; // 7 days

interface OfflineCachePayload {
  accountKey: string;
  rangeKey: string;
  savedAt: number;
  rawEventsByCal: Record<string, RawCalendarEvent[]>;
}

interface UseCalendarDataResult {
  cliStatus: LarkCliStatus | null;
  calendars: CalendarInfo[];
  enabledCalendarIds: string[];
  toggleCalendar: (calendarId: string) => void;
  events: ParsedCalendarEvent[];
  isLoading: boolean;
  isSyncing: boolean;
  hasSyncedActiveRange: boolean;
  isOfflineCache: boolean;
  error: string | null;
  partialError: string | null;
  isAuthError: boolean;
  lastSyncedAt: Date | null;
  refreshNow: () => Promise<void>;
  clearLocalCache: () => void;
}

function looksLikeAuthError(msg: string | null): boolean {
  if (!msg) return false;
  const lower = msg.toLowerCase();
  return (
    lower.includes("auth") ||
    lower.includes("login") ||
    lower.includes("token") ||
    lower.includes("unauthorized") ||
    lower.includes("401") ||
    lower.includes("未登录") ||
    lower.includes("过期") ||
    lower.includes("失效")
  );
}

function loadOfflineCache(): OfflineCachePayload | null {
  try {
    // Purge legacy unscoped v1 cache so old single-account data never leaks across users
    localStorage.removeItem(LEGACY_OFFLINE_CACHE_KEY);
    const raw = localStorage.getItem(STORAGE_KEY_OFFLINE_CACHE_V2);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as OfflineCachePayload;
    if (
      parsed &&
      typeof parsed.accountKey === "string" &&
      parsed.accountKey.length > 0 &&
      typeof parsed.rangeKey === "string" &&
      parsed.rawEventsByCal &&
      typeof parsed.savedAt === "number" &&
      Date.now() - parsed.savedAt <= OFFLINE_CACHE_MAX_AGE_MS
    ) {
      return parsed;
    }
    localStorage.removeItem(STORAGE_KEY_OFFLINE_CACHE_V2);
  } catch {
    // ignore corrupted cache
  }
  return null;
}

function loadSavedEnabledIds(accountKey: string): string[] | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY_ENABLED_CALS_PREFIX + accountKey);
    if (raw !== null) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return parsed;
    }
    // Migrate legacy selection only once if valid
    const legacy = localStorage.getItem(LEGACY_ENABLED_CALS_KEY);
    if (legacy !== null) {
      const parsed = JSON.parse(legacy);
      if (Array.isArray(parsed)) return parsed;
    }
  } catch {
    // ignore
  }
  return null;
}

function saveEnabledIds(accountKey: string, ids: string[]) {
  try {
    localStorage.setItem(STORAGE_KEY_ENABLED_CALS_PREFIX + accountKey, JSON.stringify(ids));
    localStorage.removeItem(LEGACY_ENABLED_CALS_KEY);
  } catch {
    // ignore
  }
}

export function useCalendarData(
  anchorDate: Date,
  viewMode: CalendarViewMode
): UseCalendarDataResult {
  const [cliStatus, setCliStatus] = useState<LarkCliStatus | null>(null);
  const [calendars, setCalendars] = useState<CalendarInfo[]>([]);
  const [accountKey, setAccountKey] = useState<string | null>(null);
  // `null` means not initialized yet; `[]` means user intentionally unchecked every calendar!
  const [enabledCalendarIds, setEnabledCalendarIds] = useState<string[] | null>(null);
  const [rawEventsByCal, setRawEventsByCal] = useState<Record<string, RawCalendarEvent[]>>({});
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [isSyncing, setIsSyncing] = useState<boolean>(false);
  const [isOfflineCache, setIsOfflineCache] = useState<boolean>(false);
  const [syncedRangeKey, setSyncedRangeKey] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [partialError, setPartialError] = useState<string | null>(null);
  const [lastSyncedAt, setLastSyncedAt] = useState<Date | null>(null);

  const range = useMemo(
    () => getFetchRangeForView(anchorDate, viewMode),
    [anchorDate, viewMode]
  );

  // In-memory cache keyed by `${accountKey}::${rangeKey}::${calId}`
  const rangeCacheRef = useRef<Map<string, RawCalendarEvent[]>>(new Map());
  const fetchSeqRef = useRef<number>(0);
  const rawEventsRef = useRef<Record<string, RawCalendarEvent[]>>(rawEventsByCal);
  rawEventsRef.current = rawEventsByCal;

  const fetchParamsRef = useRef({
    accountKey,
    calendars,
    enabledCalendarIds,
    startSec: range.startSec,
    endSec: range.endSec,
    rangeKey: range.rangeKey,
  });
  fetchParamsRef.current = {
    accountKey,
    calendars,
    enabledCalendarIds,
    startSec: range.startSec,
    endSec: range.endSec,
    rangeKey: range.rangeKey,
  };

  const clearLocalCache = useCallback(() => {
    rangeCacheRef.current.clear();
    setRawEventsByCal({});
    setIsOfflineCache(false);
    setSyncedRangeKey(null);
    setLastSyncedAt(null);
    setPartialError(null);
    try {
      localStorage.removeItem(STORAGE_KEY_OFFLINE_CACHE_V2);
      localStorage.removeItem(LEGACY_OFFLINE_CACHE_KEY);
    } catch {
      // ignore
    }
  }, []);

  const runInit = useCallback(async (): Promise<boolean> => {
    setIsLoading(true);
    const status = await checkLarkCli();
    setCliStatus(status);

    if (!status.available) {
      setCalendars([]);
      setAccountKey(null);
      setRawEventsByCal({});
      setIsOfflineCache(false);
      setError(status.error || "未检测到 lark-cli");
      setIsLoading(false);
      return false;
    }

    try {
      const list = await listCalendars();
      setCalendars(list);
      setError(null);

      const primaryCal =
        list.find((c) => c.type === "primary" && c.role === "owner") || list[0];
      const nextAccountKey = primaryCal ? primaryCal.calendar_id : "unknown_account";

      // Account switch check: if offline cache belongs to a DIFFERENT Feishu account, purge immediately!
      const cached = loadOfflineCache();
      if (cached && cached.accountKey !== nextAccountKey) {
        rangeCacheRef.current.clear();
        setRawEventsByCal({});
        setIsOfflineCache(false);
        setLastSyncedAt(null);
        try {
          localStorage.removeItem(STORAGE_KEY_OFFLINE_CACHE_V2);
        } catch {
          // ignore
        }
      } else if (cached && cached.accountKey === nextAccountKey) {
        // Hydrate cached events only after verifying account identity matches
        setRawEventsByCal(cached.rawEventsByCal);
        setLastSyncedAt(new Date(cached.savedAt));
        setIsOfflineCache(true);
      }

      setAccountKey(nextAccountKey);

      const savedIds = loadSavedEnabledIds(nextAccountKey);
      if (savedIds !== null) {
        // Respect empty array `[]` when user explicitly unchecked all calendars
        const validExisting = savedIds.filter((id) =>
          list.some((c) => c.calendar_id === id)
        );
        setEnabledCalendarIds(savedIds.length === 0 ? [] : validExisting);
      } else if (primaryCal) {
        const initialIds = [primaryCal.calendar_id];
        saveEnabledIds(nextAccountKey, initialIds);
        setEnabledCalendarIds(initialIds);
      } else {
        setEnabledCalendarIds([]);
      }
      return true;
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      setError(msg);
      if (looksLikeAuthError(msg)) {
        // Security: auth expired or logged out — immediately clear any visible old events!
        rangeCacheRef.current.clear();
        setRawEventsByCal({});
        setIsOfflineCache(false);
        setSyncedRangeKey(null);
        setCalendars([]);
        setAccountKey(null);
      } else {
        // Offline / transient network error: do NOT show unverified cross-account cache when account is unknown
        setRawEventsByCal((prev) => prev);
      }
      setIsLoading(false);
      return false;
    }
  }, []);

  useEffect(() => {
    void runInit();
  }, [runInit]);

  const fetchAllEnabled = useCallback(async (isInitial = false) => {
    const {
      accountKey: acct,
      enabledCalendarIds: ids,
      calendars: cals,
      startSec,
      endSec,
      rangeKey,
    } = fetchParamsRef.current;

    if (!acct || ids === null) return;

    // Respect user unchecking every calendar: never secretly fall back to fetching primary
    if (ids.length === 0) {
      setRawEventsByCal({});
      setSyncedRangeKey(rangeKey);
      setPartialError(null);
      setError(null);
      setIsLoading(false);
      setIsSyncing(false);
      setIsOfflineCache(false);
      return;
    }

    const seq = ++fetchSeqRef.current;

    // Show range memory cache immediately when navigating back to an already-fetched month/week
    const cachedHit: Record<string, RawCalendarEvent[]> = {};
    let allCached = true;
    for (const calId of ids) {
      const cached = rangeCacheRef.current.get(`${acct}::${rangeKey}::${calId}`);
      if (cached) {
        cachedHit[calId] = cached;
      } else {
        allCached = false;
      }
    }
    if (allCached && Object.keys(cachedHit).length > 0) {
      setRawEventsByCal(cachedHit);
      setSyncedRangeKey(rangeKey);
    } else if (isInitial) {
      setIsLoading(true);
    }

    setIsSyncing(true);

    try {
      const primaryCal = cals.find((c) => c.type === "primary" && c.role === "owner");
      const succeededByCal: Record<string, RawCalendarEvent[]> = {};
      const failedCalNames: string[] = [];
      let firstError: string | null = null;
      let anyAuthFailure = false;

      await Promise.all(
        ids.map(async (calId) => {
          try {
            const apiId = primaryCal && calId === primaryCal.calendar_id ? "primary" : calId;
            const list = await fetchCalendarEvents(apiId, startSec, endSec);
            const tagged = list.map((ev) => ({ ...ev, calendar_id: calId }));
            succeededByCal[calId] = tagged;
            rangeCacheRef.current.set(`${acct}::${rangeKey}::${calId}`, tagged);
          } catch (err) {
            const msg = err instanceof Error ? err.message : String(err);
            if (!firstError) firstError = msg;
            if (looksLikeAuthError(msg)) anyAuthFailure = true;
            const calObj = cals.find((c) => c.calendar_id === calId);
            failedCalNames.push(calObj?.summary_alias || calObj?.summary || "部分日历");
          }
        })
      );

      if (seq !== fetchSeqRef.current) return;

      if (anyAuthFailure) {
        // Logged out / token expired -> immediately clear cached screen so stale data cannot linger
        rangeCacheRef.current.clear();
        setRawEventsByCal({});
        setIsOfflineCache(false);
        setSyncedRangeKey(null);
        setPartialError(null);
        setError(firstError);
        return;
      }

      const succeededCount = Object.keys(succeededByCal).length;
      if (succeededCount > 0) {
        // Per-calendar merge: preserve last synced events for any calendar that failed this round!
        const prevMap = rawEventsRef.current;
        const mergedByCal: Record<string, RawCalendarEvent[]> = {};
        for (const calId of ids) {
          if (calId in succeededByCal) {
            mergedByCal[calId] = succeededByCal[calId];
          } else {
            const memPrev = rangeCacheRef.current.get(`${acct}::${rangeKey}::${calId}`);
            if (memPrev) {
              mergedByCal[calId] = memPrev;
            } else if (prevMap[calId]) {
              mergedByCal[calId] = prevMap[calId];
            }
          }
        }

        setRawEventsByCal(mergedByCal);
        const syncedNow = new Date();
        setLastSyncedAt(syncedNow);
        setSyncedRangeKey(rangeKey);
        setIsOfflineCache(false);

        if (failedCalNames.length > 0) {
          const namesLabel = failedCalNames.slice(0, 2).join("、");
          setPartialError(`「${namesLabel}」暂未更新，仍保留上次同步内容`);
          setError(null);
        } else {
          setPartialError(null);
          setError(null);
        }

        try {
          const payload: OfflineCachePayload = {
            accountKey: acct,
            rangeKey,
            savedAt: syncedNow.getTime(),
            rawEventsByCal: mergedByCal,
          };
          localStorage.setItem(STORAGE_KEY_OFFLINE_CACHE_V2, JSON.stringify(payload));
        } catch {
          // ignore storage quota errors
        }
      } else if (firstError) {
        setError(firstError);
        setPartialError(null);
        if (Object.keys(rawEventsRef.current).length > 0) {
          setIsOfflineCache(true);
        }
      }
    } catch (err) {
      if (seq === fetchSeqRef.current) {
        setError(err instanceof Error ? err.message : String(err));
      }
    } finally {
      if (seq === fetchSeqRef.current) {
        setIsLoading(false);
        setIsSyncing(false);
      }
    }
  }, []);

  const enabledKey = enabledCalendarIds ? enabledCalendarIds.join(",") : "__uninit__";

  useEffect(() => {
    if (!cliStatus?.available || !accountKey || enabledCalendarIds === null) return;
    fetchAllEnabled(lastSyncedAt === null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cliStatus?.available, accountKey, range.rangeKey, enabledKey]);

  useEffect(() => {
    if (!cliStatus?.available || !accountKey) return;
    const timer = setInterval(() => {
      fetchAllEnabled(false);
    }, AUTO_REFRESH_INTERVAL_MS);
    return () => clearInterval(timer);
  }, [cliStatus?.available, accountKey, fetchAllEnabled]);

  const toggleCalendar = useCallback(
    (calendarId: string) => {
      setEnabledCalendarIds((prev) => {
        const current = prev ?? [];
        const next = current.includes(calendarId)
          ? current.filter((id) => id !== calendarId)
          : [...current, calendarId];
        if (accountKey) {
          saveEnabledIds(accountKey, next);
        }
        return next;
      });
    },
    [accountKey]
  );

  const safeEnabledIds = enabledCalendarIds ?? [];

  const events = useMemo(() => {
    const colorMap = new Map<string, number>();
    const readerCalIds = new Set<string>();
    for (const cal of calendars) {
      colorMap.set(cal.calendar_id, cal.color);
      if (cal.role === "reader" || cal.role === "free_busy_reader") {
        readerCalIds.add(cal.calendar_id);
      }
    }

    const parsed: ParsedCalendarEvent[] = [];
    const seenUids = new Set<string>();

    for (const calId of safeEnabledIds) {
      const list = rawEventsByCal[calId] || [];
      const isReaderCal = readerCalIds.has(calId);
      for (const raw of list) {
        const normalizedRaw: RawCalendarEvent = raw.summary.trim()
          ? raw
          : { ...raw, summary: isReaderCal ? "忙碌" : "（无标题）" };
        const item = parseRawEvent(normalizedRaw, colorMap);
        if (item && !seenUids.has(item.uid)) {
          seenUids.add(item.uid);
          parsed.push(item);
        }
      }
    }

    parsed.sort((a, b) => a.startMs - b.startMs);
    return parsed;
  }, [calendars, safeEnabledIds, rawEventsByCal]);

  // Retry cleanly re-runs full init (CLI check + calendar list) when startup failed or auth recovered!
  const refreshNow = useCallback(async () => {
    if (!cliStatus?.available || !accountKey || calendars.length === 0) {
      const ok = await runInit();
      if (!ok) return;
    }
    await fetchAllEnabled(false);
  }, [cliStatus?.available, accountKey, calendars.length, runInit, fetchAllEnabled]);

  return {
    cliStatus,
    calendars,
    enabledCalendarIds: safeEnabledIds,
    toggleCalendar,
    events,
    isLoading,
    isSyncing,
    hasSyncedActiveRange: syncedRangeKey === range.rangeKey,
    isOfflineCache,
    error,
    partialError,
    isAuthError: looksLikeAuthError(error),
    lastSyncedAt,
    refreshNow,
    clearLocalCache,
  };
}
