import { AlertCircle, Check, Copy, RefreshCw } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AiQuickAddBar } from "./components/AiQuickAddBar";
import { AiSettingsModal } from "./components/AiSettingsModal";
import { CompactWidgetView } from "./components/CompactWidgetView";
import { EventDetailPopover } from "./components/EventDetailPopover";
import { LeftSidebar } from "./components/LeftSidebar";
import { MonthView } from "./components/MonthView";
import { QuickAddUndoToast } from "./components/QuickAddUndoToast";
import { QuickCreateEventPopover } from "./components/QuickCreateEventPopover";
import { RescheduleUndoToast } from "./components/RescheduleUndoToast";
import { TopToolbar } from "./components/TopToolbar";
import { WeekDayView } from "./components/WeekDayView";
import { WindowResizeHandles } from "./components/WindowResizeHandles";
import { useCalendarData } from "./hooks/useCalendarData";
import { useNow } from "./hooks/useNow";
import {
  addDays,
  addMonths,
  buildFeishuCreateEventUrl,
  computeDefaultDaySlotRange,
  formatLocalIsoWithOffset,
  formatTimeHM,
  isSameDay,
  isSameMonth,
  startOfDay,
  startOfWeek,
  toDayKey,
} from "./lib/dateUtils";
import {
  getSavedWindowBounds,
  hideWindowToTray,
  openExternalUrl,
  quitApplication,
  resizeMainWindow,
  restoreSavedWindowBounds,
  saveAiApiKey,
  setSurfaceMaterial as applyNativeSurface,
  setWebviewZoom as applyNativeZoom,
  setWindowMode as applyNativeWindowMode,
  subscribeTrayEvents,
  syncTrayOpacity,
  updateEventTime,
} from "./lib/tauri";
import type {
  AiQuickAddConfig,
  AnchorBox,
  CalendarViewMode,
  CardPreset,
  ParsedCalendarEvent,
  QuickAddBatchOutcome,
  QuickCreateDraftState,
  RescheduleUndoState,
  SelectedEventState,
  SurfaceMaterial,
  WindowBounds,
  WindowLayerMode,
} from "./types/calendar";

const COMPACT_WIDTH_THRESHOLD = 450;
const CARD_4X2_SIZE = { width: 410, height: 196 };
const CARD_4X4_SIZE = { width: 332, height: 404 };
const CALENDAR_DEFAULT_SIZE = { width: 840, height: 540 };
const DEFAULT_CALENDAR_ZOOM = 0.8;
const DEFAULT_CARD_ZOOM = 0.95;

const STORAGE_VIEW = "lark_desk_view_mode_v3";
const STORAGE_CARD_MODE = "lark_desk_card_mode_v3";
const STORAGE_CARD_PRESET = "lark_desk_card_preset_v3";
const STORAGE_SURFACE = "lark_desk_surface_v3";
const STORAGE_ZOOM = "lark_desk_zoom_v3";
const STORAGE_OPACITY = "lark_desk_opacity_v3";
const STORAGE_WIN_MODE = "lark_desk_window_mode_v3";
const STORAGE_WIN_BOUNDS = "lark_desk_window_bounds_v3";
const STORAGE_AI_CONFIG = "lark_desk_ai_config_v1";

const DEFAULT_AI_CONFIG: AiQuickAddConfig = {
  enabled: false,
  preset: "openai",
  baseUrl: "https://api.openai.com/v1",
  apiKey: "",
  model: "gpt-4o-mini",
};

function loadAiConfig(): AiQuickAddConfig {
  try {
    const raw = localStorage.getItem(STORAGE_AI_CONFIG);
    if (!raw) return DEFAULT_AI_CONFIG;
    const parsed = JSON.parse(raw) as Partial<AiQuickAddConfig>;
    return {
      enabled: Boolean(parsed.enabled),
      preset:
        parsed.preset === "openai" ||
        parsed.preset === "deepseek" ||
        parsed.preset === "ollama" ||
        parsed.preset === "custom"
          ? parsed.preset
          : "openai",
      baseUrl: typeof parsed.baseUrl === "string" ? parsed.baseUrl : DEFAULT_AI_CONFIG.baseUrl,
      apiKey: typeof parsed.apiKey === "string" ? parsed.apiKey : "",
      model: typeof parsed.model === "string" ? parsed.model : DEFAULT_AI_CONFIG.model,
    };
  } catch {
    return DEFAULT_AI_CONFIG;
  }
}

function loadEnum<T extends string>(key: string, allowed: readonly T[], fallback: T): T {
  try {
    const val = localStorage.getItem(key) as T | null;
    if (val && allowed.includes(val)) return val;
  } catch {
    // ignore
  }
  return fallback;
}

function loadNumber(key: string, min: number, max: number, fallback: number): number {
  try {
    const val = Number(localStorage.getItem(key));
    if (Number.isFinite(val) && val >= min && val <= max) return val;
  } catch {
    // ignore
  }
  return fallback;
}

function loadBool(key: string, fallback: boolean): boolean {
  try {
    const val = localStorage.getItem(key);
    if (val === "true") return true;
    if (val === "false") return false;
  } catch {
    // ignore
  }
  return fallback;
}

function loadSavedBounds(): WindowBounds | null {
  try {
    const raw = localStorage.getItem(STORAGE_WIN_BOUNDS);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as WindowBounds;
    if (
      typeof parsed.x === "number" &&
      typeof parsed.y === "number" &&
      typeof parsed.width === "number" &&
      typeof parsed.height === "number"
    ) {
      return parsed;
    }
  } catch {
    // ignore
  }
  return null;
}

export function App() {
  const refreshOnWakeRef = useRef<() => void>(() => {});
  const now = useNow(() => refreshOnWakeRef.current());
  const today = startOfDay(now);
  const todayKey = toDayKey(today);

  const [viewMode, setViewMode] = useState<CalendarViewMode>(() =>
    loadEnum(STORAGE_VIEW, ["day", "week", "month"] as const, "week")
  );
  const [isCardMode, setIsCardMode] = useState<boolean>(() =>
    loadBool(STORAGE_CARD_MODE, false)
  );
  const [cardPreset, setCardPreset] = useState<CardPreset>(() =>
    loadEnum(STORAGE_CARD_PRESET, ["4x2", "4x4"] as const, "4x2")
  );
  const [surface, setSurface] = useState<SurfaceMaterial>(() =>
    loadEnum(
      STORAGE_SURFACE,
      ["acrylic", "wallpaper_blend", "feishu_solid"] as const,
      "acrylic"
    )
  );
  const [zoom, setZoom] = useState<number>(() =>
    loadNumber(STORAGE_ZOOM, 0.6, 1.15, DEFAULT_CALENDAR_ZOOM)
  );
  const [opacityPct, setOpacityPct] = useState<number>(() =>
    loadNumber(STORAGE_OPACITY, 65, 100, 100)
  );
  const [windowMode, setWindowMode] = useState<WindowLayerMode>(() =>
    loadEnum(STORAGE_WIN_MODE, ["desktop", "normal", "topmost"] as const, "desktop")
  );

  const [anchorDate, setAnchorDate] = useState<Date>(() => startOfDay(new Date()));
  const [sidebarOpen, setSidebarOpen] = useState<boolean>(false);
  const [isNarrowViewport, setIsNarrowViewport] = useState<boolean>(
    () => window.innerWidth < COMPACT_WIDTH_THRESHOLD
  );
  const [isHovered, setIsHovered] = useState<boolean>(false);
  const [selectedEvent, setSelectedEvent] = useState<SelectedEventState | null>(null);
  const [createDraft, setCreateDraft] = useState<QuickCreateDraftState | null>(null);
  const [scrollResetToken, setScrollResetToken] = useState<number>(0);
  const [copiedLoginCmd, setCopiedLoginCmd] = useState<boolean>(false);
  const [aiConfig, setAiConfig] = useState<AiQuickAddConfig>(loadAiConfig);
  const [aiSettingsOpen, setAiSettingsOpen] = useState<boolean>(false);
  const [quickAddOpen, setQuickAddOpen] = useState<boolean>(false);
  const [undoToast, setUndoToast] = useState<QuickAddBatchOutcome | null>(null);
  const [pendingReschedule, setPendingReschedule] = useState<{
    uid: string;
    startMs: number;
    endMs: number;
  } | null>(null);
  const [rescheduleUndo, setRescheduleUndo] = useState<RescheduleUndoState | null>(null);
  const [statusNotice, setStatusNotice] = useState<{
    tone: "info" | "error";
    text: string;
  } | null>(null);

  const lastCalendarSizeRef = useRef(CALENDAR_DEFAULT_SIZE);
  const prevTodayRef = useRef<Date>(today);
  const suppressSlotClickUntilRef = useRef<number>(0);
  const zoomRef = useRef(zoom);
  zoomRef.current = zoom;

  const showingCard = isCardMode || isNarrowViewport;

  // Card mode ALWAYS tracks real `today` (+ tomorrow) regardless of which future month Full Calendar is browsing!
  const {
    cliStatus,
    calendars,
    enabledCalendarIds,
    toggleCalendar,
    events,
    isLoading,
    isSyncing,
    hasSyncedActiveRange,
    isOfflineCache,
    error,
    partialError,
    isAuthError,
    lastSyncedAt,
    refreshNow,
    clearLocalCache,
  } = useCalendarData(showingCard ? today : anchorDate, showingCard ? "week" : viewMode);

  // One-time transparent migration: if a legacy plaintext apiKey existed in localStorage, move it to Windows Credential Manager
  useEffect(() => {
    if (aiConfig.apiKey && aiConfig.baseUrl) {
      saveAiApiKey(aiConfig.baseUrl, aiConfig.apiKey)
        .then(() => {
          const stripped: AiQuickAddConfig = { ...aiConfig, apiKey: "" };
          setAiConfig(stripped);
          try {
            localStorage.setItem(STORAGE_AI_CONFIG, JSON.stringify(stripped));
          } catch {
            // ignore
          }
        })
        .catch(() => {});
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  refreshOnWakeRef.current = () => {
    refreshNow().catch(() => {});
  };

  // Midnight rollover edge case: if running overnight and user was viewing yesterday's day/week/month,
  // seamlessly advance anchorDate to the new today and refresh data.
  useEffect(() => {
    const prevToday = prevTodayRef.current;
    if (toDayKey(prevToday) === todayKey) return;
    prevTodayRef.current = today;

    setAnchorDate((prevAnchor) => {
      const wasOnPrevToday =
        (viewMode === "day" && isSameDay(prevAnchor, prevToday)) ||
        (viewMode === "week" &&
          startOfWeek(prevAnchor).getTime() === startOfWeek(prevToday).getTime()) ||
        (viewMode === "month" && isSameMonth(prevAnchor, prevToday));
      return wasOnPrevToday ? today : prevAnchor;
    });
    refreshNow().catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [todayKey]);

  // Persist window bounds (debounced) when resizing or finishing a drag
  const persistBoundsTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const schedulePersistBounds = useCallback(() => {
    if (persistBoundsTimerRef.current) {
      clearTimeout(persistBoundsTimerRef.current);
    }
    persistBoundsTimerRef.current = setTimeout(async () => {
      const bounds = await getSavedWindowBounds();
      if (bounds && bounds.width >= 240 && bounds.height >= 150) {
        try {
          localStorage.setItem(STORAGE_WIN_BOUNDS, JSON.stringify(bounds));
        } catch {
          // ignore
        }
      }
    }, 450);
  }, []);

  useEffect(() => {
    const handleResize = () => {
      const w = window.innerWidth;
      const h = window.innerHeight;
      setIsNarrowViewport(w < COMPACT_WIDTH_THRESHOLD);
      if (w >= 540 && h >= 360) {
        const logicalW = Math.round(w * zoomRef.current);
        const logicalH = Math.round(h * zoomRef.current);
        if (logicalW >= 520 && logicalH >= 340) {
          lastCalendarSizeRef.current = { width: logicalW, height: logicalH };
        }
      }
      schedulePersistBounds();
    };
    const handleMouseUp = () => schedulePersistBounds();

    window.addEventListener("resize", handleResize);
    window.addEventListener("mouseup", handleMouseUp);
    return () => {
      window.removeEventListener("resize", handleResize);
      window.removeEventListener("mouseup", handleMouseUp);
    };
  }, [schedulePersistBounds]);

  // Startup initialization: restore saved bounds (safely validated against active monitors), surface, zoom & mode
  useEffect(() => {
    syncTrayOpacity(opacityPct).catch(() => {});
    applyNativeSurface(surface).catch(() => {});
    applyNativeZoom(zoom).catch(() => {});
    if (windowMode !== "desktop") {
      applyNativeWindowMode(windowMode, false).catch(() => {});
    }

    const savedBounds = loadSavedBounds();
    if (savedBounds) {
      restoreSavedWindowBounds(savedBounds).catch(() => {});
    } else if (isCardMode) {
      const target = cardPreset === "4x2" ? CARD_4X2_SIZE : CARD_4X4_SIZE;
      resizeMainWindow(target.width, target.height).catch(() => {});
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleChangeView = useCallback((next: CalendarViewMode) => {
    setViewMode(next);
    setSelectedEvent(null);
    try {
      localStorage.setItem(STORAGE_VIEW, next);
    } catch {
      // ignore
    }
  }, []);

  const handleChangeSurface = useCallback((next: SurfaceMaterial) => {
    setSurface(next);
    applyNativeSurface(next).catch(() => {});
    try {
      localStorage.setItem(STORAGE_SURFACE, next);
    } catch {
      // ignore
    }
  }, []);

  const handleChangeZoom = useCallback(
    (nextZoom: number) => {
      const clamped = Math.max(0.6, Math.min(1.15, Math.round(nextZoom * 100) / 100));
      setZoom(clamped);
      applyNativeZoom(clamped).catch(() => {});
      try {
        localStorage.setItem(STORAGE_ZOOM, String(clamped));
      } catch {
        // ignore
      }
      schedulePersistBounds();
    },
    [schedulePersistBounds]
  );

  const handleZoomFromProportionalDrag = useCallback(
    (nextZoom: number) => {
      const rounded = Math.round(nextZoom * 100) / 100;
      setZoom(rounded);
      try {
        localStorage.setItem(STORAGE_ZOOM, String(rounded));
      } catch {
        // ignore
      }
      schedulePersistBounds();
    },
    [schedulePersistBounds]
  );

  const handleChangeOpacity = useCallback((pct: number) => {
    setOpacityPct(pct);
    syncTrayOpacity(pct).catch(() => {});
    try {
      localStorage.setItem(STORAGE_OPACITY, String(pct));
    } catch {
      // ignore
    }
  }, []);

  const handleChangeWindowMode = useCallback((mode: WindowLayerMode) => {
    setWindowMode(mode);
    applyNativeWindowMode(mode, mode === "desktop").catch(() => {});
    try {
      localStorage.setItem(STORAGE_WIN_MODE, mode);
    } catch {
      // ignore
    }
  }, []);

  const handleChangeCardPreset = useCallback(
    (preset: CardPreset) => {
      setCardPreset(preset);
      const target = preset === "4x2" ? CARD_4X2_SIZE : CARD_4X4_SIZE;
      resizeMainWindow(target.width, target.height).catch(() => {});
      try {
        localStorage.setItem(STORAGE_CARD_PRESET, preset);
      } catch {
        // ignore
      }
      schedulePersistBounds();
    },
    [schedulePersistBounds]
  );

  const handleSetCardMode = useCallback(
    (nextCard: boolean) => {
      setSelectedEvent(null);
      setCreateDraft(null);
      setIsCardMode(nextCard);
      try {
        localStorage.setItem(STORAGE_CARD_MODE, String(nextCard));
      } catch {
        // ignore
      }

      if (nextCard) {
        const target = cardPreset === "4x2" ? CARD_4X2_SIZE : CARD_4X4_SIZE;
        handleChangeZoom(DEFAULT_CARD_ZOOM);
        resizeMainWindow(target.width, target.height).catch(() => {});
      } else {
        const { width, height } = lastCalendarSizeRef.current;
        const targetZoom = zoomRef.current > 0.9 ? DEFAULT_CALENDAR_ZOOM : zoomRef.current;
        handleChangeZoom(targetZoom);
        resizeMainWindow(width, height).catch(() => {});
      }
      schedulePersistBounds();
    },
    [cardPreset, handleChangeZoom, schedulePersistBounds]
  );

  const refreshRef = useRef(refreshNow);
  refreshRef.current = refreshNow;
  const toggleCardRef = useRef(() => handleSetCardMode(!isCardMode));
  toggleCardRef.current = () => handleSetCardMode(!isCardMode);
  const zoomHandlerRef = useRef(handleChangeZoom);
  zoomHandlerRef.current = handleChangeZoom;

  useEffect(() => {
    let unlisteners: (() => void)[] = [];
    subscribeTrayEvents({
      onRefresh: () => refreshRef.current(),
      onModeChanged: (mode) => {
        setWindowMode(mode);
        try {
          localStorage.setItem(STORAGE_WIN_MODE, mode);
        } catch {
          // ignore
        }
      },
      onSurfaceChanged: (nextSurface) => {
        setSurface(nextSurface);
        try {
          localStorage.setItem(STORAGE_SURFACE, nextSurface);
        } catch {
          // ignore
        }
      },
      onZoomChanged: (pct) => zoomHandlerRef.current(pct / 100),
      onOpacityChanged: (pct) => {
        setOpacityPct(pct);
        try {
          localStorage.setItem(STORAGE_OPACITY, String(pct));
        } catch {
          // ignore
        }
      },
      onToggleCard: () => toggleCardRef.current(),
    }).then((list) => {
      unlisteners = list;
    });

    return () => {
      unlisteners.forEach((fn) => fn());
    };
  }, []);

  const handleSaveAiConfig = useCallback((next: AiQuickAddConfig) => {
    // Strip apiKey from localStorage (stored encrypted in Windows Credential Manager via Rust)
    const persisted: AiQuickAddConfig = { ...next, apiKey: "" };
    setAiConfig(persisted);
    if (!persisted.enabled) {
      setQuickAddOpen(false);
    }
    try {
      localStorage.setItem(STORAGE_AI_CONFIG, JSON.stringify(persisted));
    } catch {
      // ignore
    }
  }, []);

  const handleGoToday = useCallback(() => {
    setAnchorDate(startOfDay(new Date()));
    setSelectedEvent(null);
    setCreateDraft(null);
    setScrollResetToken((t) => t + 1);
  }, []);

  const handleStep = useCallback(
    (direction: -1 | 1) => {
      setSelectedEvent(null);
      setCreateDraft(null);
      setAnchorDate((prev) => {
        if (viewMode === "month") return addMonths(prev, direction);
        if (viewMode === "week") return addDays(prev, direction * 7);
        return addDays(prev, direction);
      });
    },
    [viewMode]
  );

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLTextAreaElement ||
        e.target instanceof HTMLSelectElement
      ) {
        return;
      }
      if ((e.key === "t" || e.key === "T") && !e.ctrlKey && !e.metaKey && !e.altKey) {
        handleGoToday();
      } else if ((e.key === "r" || e.key === "R") && (e.ctrlKey || e.metaKey)) {
        e.preventDefault();
        refreshNow();
      } else if ((e.key === "k" || e.key === "K") && (e.ctrlKey || e.metaKey) && aiConfig.enabled) {
        e.preventDefault();
        setQuickAddOpen((v) => !v);
      } else if ((e.key === "=" || e.key === "+") && (e.ctrlKey || e.metaKey)) {
        e.preventDefault();
        handleChangeZoom(zoomRef.current + 0.05);
      } else if (e.key === "-" && (e.ctrlKey || e.metaKey)) {
        e.preventDefault();
        handleChangeZoom(zoomRef.current - 0.05);
      } else if (e.key === "0" && (e.ctrlKey || e.metaKey)) {
        e.preventDefault();
        handleChangeZoom(DEFAULT_CALENDAR_ZOOM);
      }
    };

    const onWheel = (e: WheelEvent) => {
      if (e.ctrlKey || e.metaKey) {
        e.preventDefault();
        const delta = e.deltaY < 0 ? 0.05 : -0.05;
        handleChangeZoom(zoomRef.current + delta);
      }
    };

    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("wheel", onWheel, { passive: false });
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("wheel", onWheel);
    };
  }, [handleGoToday, refreshNow, handleChangeZoom, aiConfig.enabled]);

  const handleSelectEvent = useCallback((ev: ParsedCalendarEvent, rect: DOMRect) => {
    setCreateDraft(null);
    setSelectedEvent({
      event: ev,
      anchorRect: {
        top: rect.top,
        left: rect.left,
        right: rect.right,
        bottom: rect.bottom,
        width: rect.width,
        height: rect.height,
      },
    });
  }, []);

  const handleCloseSelectedEvent = useCallback((fromOutsidePointer = false) => {
    if (fromOutsidePointer) {
      suppressSlotClickUntilRef.current = Date.now() + 360;
    }
    setSelectedEvent(null);
  }, []);

  const handleCloseCreateDraft = useCallback((fromOutsidePointer = false) => {
    if (fromOutsidePointer) {
      suppressSlotClickUntilRef.current = Date.now() + 360;
    }
    setCreateDraft(null);
  }, []);

  const preferLarkHost = useMemo(
    () => events.some((ev) => ev.app_link?.includes("applink.larksuite.com")),
    [events]
  );

  const writableCalendarIds = useMemo(
    () =>
      new Set(
        calendars
          .filter((cal) => cal.role === "owner" || cal.role === "writer")
          .map((cal) => cal.calendar_id)
      ),
    [calendars]
  );

  useEffect(() => {
    if (!statusNotice) return;
    const timer = setTimeout(() => setStatusNotice(null), 3600);
    return () => clearTimeout(timer);
  }, [statusNotice]);

  const handleRescheduleEvent = useCallback(
    async (ev: ParsedCalendarEvent, nextStart: Date, nextEnd: Date) => {
      setSelectedEvent(null);
      setCreateDraft(null);
      setStatusNotice(null);
      setUndoToast(null);
      setRescheduleUndo(null);
      setPendingReschedule({
        uid: ev.uid,
        startMs: nextStart.getTime(),
        endMs: nextEnd.getTime(),
      });

      try {
        const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || "Asia/Shanghai";
        const outcome = await updateEventTime({
          calendarId: ev.calendar_id,
          eventId: ev.event_id,
          startIso: formatLocalIsoWithOffset(nextStart),
          endIso: formatLocalIsoWithOffset(nextEnd),
          timezone: tz,
        });
        await refreshNow().catch(() => {});
        setPendingReschedule(null);
        setRescheduleUndo({
          calendarId: ev.calendar_id,
          eventId: ev.event_id,
          summary: ev.summary,
          prevStartMs: ev.startMs,
          prevEndMs: ev.endMs,
          newDisplayTime: outcome.display_time,
          appLink: ev.app_link ?? null,
        });
      } catch (err) {
        setPendingReschedule(null);
        const msg = err instanceof Error ? err.message : String(err);
        setStatusNotice({
          tone: "error",
          text: `调整日程时间失败：${msg}`,
        });
      }
    },
    [refreshNow]
  );

  const handleDragBlockedHint = useCallback((message: string) => {
    setStatusNotice({ tone: "info", text: message });
  }, []);

  const handleDoubleClickEvent = useCallback((ev: ParsedCalendarEvent) => {
    setSelectedEvent(null);
    setCreateDraft(null);
    if (ev.app_link) {
      openExternalUrl(ev.app_link).catch(() => {});
    } else if (ev.hasMeeting && ev.vchat?.meeting_url) {
      openExternalUrl(ev.vchat.meeting_url).catch(() => {});
    }
  }, []);

  const handleClickTimeSlot = useCallback(
    (start: Date, end: Date, anchorRect: AnchorBox, isAllDay = false) => {
      if (Date.now() < suppressSlotClickUntilRef.current) return;
      setSelectedEvent(null);
      setCreateDraft({
        start,
        end,
        isAllDay,
        summary: "",
        anchorRect,
      });
    },
    []
  );

  const handleClickMonthDay = useCallback(
    (day: Date, anchorRect: AnchorBox) => {
      const { start, end } = computeDefaultDaySlotRange(day, new Date());
      handleClickTimeSlot(start, end, anchorRect, false);
    },
    [handleClickTimeSlot]
  );

  const handleDoubleClickTimeSlot = useCallback(
    (start: Date, end: Date, summary?: string) => {
      setSelectedEvent(null);
      setCreateDraft(null);
      const url = buildFeishuCreateEventUrl(start, end, preferLarkHost, summary);
      openExternalUrl(url).catch(() => {});
    },
    [preferLarkHost]
  );

  const handleDoubleClickMonthDay = useCallback(
    (day: Date) => {
      const { start, end } = computeDefaultDaySlotRange(day, new Date());
      handleDoubleClickTimeSlot(start, end);
    },
    [handleDoubleClickTimeSlot]
  );

  const handleHideToTray = useCallback(() => {
    setSelectedEvent(null);
    setCreateDraft(null);
    hideWindowToTray().catch(() => {});
  }, []);

  const handleQuit = useCallback(() => {
    quitApplication().catch(() => {});
  }, []);

  const handleCopyLoginCmd = async () => {
    try {
      await navigator.clipboard.writeText("lark-cli auth login");
      setCopiedLoginCmd(true);
      setTimeout(() => setCopiedLoginCmd(false), 1800);
    } catch {
      // ignore
    }
  };

  const shellSurfaceClass =
    surface === "feishu_solid"
      ? "bg-white border border-[#DEE0E3] shadow-[0_6px_24px_rgba(31,35,41,0.10)]"
      : surface === "acrylic"
        ? "bg-white/70 border border-white/65 shadow-[0_10px_30px_rgba(15,23,42,0.10)]"
        : "bg-white/30 border border-white/45 shadow-[0_8px_24px_rgba(15,23,42,0.08)]";

  return (
    <div
      onMouseEnter={() => setIsHovered(true)}
      onMouseLeave={() => setIsHovered(false)}
      className="w-full h-full box-border relative"
      style={{ opacity: opacityPct / 100 }}
    >
      <WindowResizeHandles
        zoom={zoom}
        onZoomUpdate={handleZoomFromProportionalDrag}
        showCornerGrips={isHovered}
      />

      <div
        className={`w-full h-full overflow-hidden flex flex-col transition-colors duration-200 ${shellSurfaceClass} ${
          showingCard ? "rounded-[18px]" : "rounded-[12px]"
        }`}
      >
        {showingCard ? (
          <CompactWidgetView
            today={today}
            now={now}
            events={events}
            isLoading={isLoading}
            isSyncing={isSyncing}
            hasSyncedData={hasSyncedActiveRange}
            isOfflineCache={isOfflineCache}
            error={error}
            partialError={partialError}
            lastSyncedAt={lastSyncedAt}
            onRefresh={refreshNow}
            cardPreset={cardPreset}
            onChangeCardPreset={handleChangeCardPreset}
            onExpandCalendar={() => handleSetCardMode(false)}
            surface={surface}
            onChangeSurface={handleChangeSurface}
            zoom={zoom}
            onChangeZoom={handleChangeZoom}
            isHovered={isHovered}
            selectedEventUid={selectedEvent?.event.uid ?? null}
            onSelectEvent={handleSelectEvent}
            onDoubleClickEvent={handleDoubleClickEvent}
            windowMode={windowMode}
            onChangeWindowMode={handleChangeWindowMode}
            opacityPct={opacityPct}
            onChangeOpacity={handleChangeOpacity}
            aiEnabled={aiConfig.enabled}
            onOpenAiSettings={() => setAiSettingsOpen(true)}
            onClearCache={clearLocalCache}
            onHideToTray={handleHideToTray}
            onQuit={handleQuit}
            cliStatus={cliStatus}
          />
        ) : (
          <div className="flex-1 min-h-0 flex overflow-hidden">
            {sidebarOpen && (
              <LeftSidebar
                selectedDate={anchorDate}
                today={today}
                viewMode={viewMode}
                onSelectDate={(d) => {
                  setAnchorDate(d);
                  setSelectedEvent(null);
                }}
                calendars={calendars}
                enabledCalendarIds={enabledCalendarIds}
                onToggleCalendar={toggleCalendar}
                surface={surface}
              />
            )}

            <div className="flex-1 min-w-0 flex flex-col overflow-hidden">
              <TopToolbar
                anchorDate={anchorDate}
                today={today}
                viewMode={viewMode}
                sidebarOpen={sidebarOpen}
                onToggleSidebar={() => setSidebarOpen((v) => !v)}
                onGoToday={handleGoToday}
                onPrev={() => handleStep(-1)}
                onNext={() => handleStep(1)}
                onSelectDate={(d) => {
                  setAnchorDate(d);
                  setSelectedEvent(null);
                }}
                onChangeView={handleChangeView}
                isSyncing={isSyncing}
                lastSyncedAt={lastSyncedAt}
                onRefresh={refreshNow}
                onEnterCardMode={() => handleSetCardMode(true)}
                aiEnabled={aiConfig.enabled}
                onOpenQuickAdd={() => setQuickAddOpen(true)}
                onOpenAiSettings={() => setAiSettingsOpen(true)}
                surface={surface}
                onChangeSurface={handleChangeSurface}
                zoom={zoom}
                onChangeZoom={handleChangeZoom}
                windowMode={windowMode}
                onChangeWindowMode={handleChangeWindowMode}
                opacityPct={opacityPct}
                onChangeOpacity={handleChangeOpacity}
                onClearCache={clearLocalCache}
                onHideToTray={handleHideToTray}
                onQuit={handleQuit}
                cliStatus={cliStatus}
              />

              {(error || partialError || (isOfflineCache && lastSyncedAt)) && (
                <div
                  className={`shrink-0 px-3.5 py-1.5 border-y flex items-center justify-between gap-2 text-[11.5px] ${
                    error
                      ? "bg-[#FEF5F4]/92 border-[#FBDCD9] text-[#C22723]"
                      : "bg-[#FFFBEB]/92 border-[#FDE68A] text-[#92400E]"
                  }`}
                >
                  <div className="flex items-center gap-1.5 min-w-0">
                    <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                    <span className="truncate">
                      {error
                        ? isAuthError
                          ? "飞书登录状态已失效，请在终端运行 lark-cli auth login 后点击重试"
                          : error
                        : partialError
                          ? partialError
                          : `当前显示离线缓存（上次同步于 ${formatTimeHM(lastSyncedAt!)}）`}
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    {error && isAuthError && (
                      <button
                        type="button"
                        onClick={handleCopyLoginCmd}
                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded-[4px] bg-white border border-[#F5C6C3] text-[#C22723] hover:bg-[#FDECEB] text-[11px] cursor-pointer"
                      >
                        {copiedLoginCmd ? (
                          <>
                            <Check className="w-3 h-3 text-[#2EA121]" />
                            <span className="text-[#2EA121]">已复制命令</span>
                          </>
                        ) : (
                          <>
                            <Copy className="w-3 h-3" />
                            <span>复制登录命令</span>
                          </>
                        )}
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={refreshNow}
                      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-[4px] bg-white border text-[11px] cursor-pointer ${
                        error
                          ? "border-[#F5C6C3] text-[#C22723] hover:bg-[#FDECEB]"
                          : "border-[#FCD34D] text-[#92400E] hover:bg-[#FEF3C7]"
                      }`}
                    >
                      <RefreshCw className="w-3 h-3" />
                      <span>重试</span>
                    </button>
                  </div>
                </div>
              )}

              {viewMode === "month" ? (
                <MonthView
                  anchorDate={anchorDate}
                  today={today}
                  now={now}
                  events={events}
                  selectedEventUid={selectedEvent?.event.uid ?? null}
                  createDraft={createDraft}
                  onSelectEvent={handleSelectEvent}
                  onDoubleClickEvent={handleDoubleClickEvent}
                  onClickDaySlot={handleClickMonthDay}
                  onDoubleClickDaySlot={handleDoubleClickMonthDay}
                  onJumpToDay={(day) => {
                    setCreateDraft(null);
                    setAnchorDate(day);
                    handleChangeView("day");
                  }}
                  surface={surface}
                />
              ) : (
                <WeekDayView
                  mode={viewMode}
                  anchorDate={anchorDate}
                  today={today}
                  now={now}
                  events={events}
                  writableCalendarIds={writableCalendarIds}
                  selectedEventUid={selectedEvent?.event.uid ?? null}
                  createDraft={createDraft}
                  pendingReschedule={pendingReschedule}
                  onSelectEvent={handleSelectEvent}
                  onDoubleClickEvent={handleDoubleClickEvent}
                  onClickTimeSlot={handleClickTimeSlot}
                  onDoubleClickTimeSlot={handleDoubleClickTimeSlot}
                  onRescheduleEvent={handleRescheduleEvent}
                  onDragBlockedHint={handleDragBlockedHint}
                  scrollResetToken={scrollResetToken}
                  surface={surface}
                />
              )}
            </div>
          </div>
        )}
      </div>

      <EventDetailPopover
        selected={selectedEvent}
        onClose={handleCloseSelectedEvent}
        isCompactViewport={showingCard}
      />

      <QuickCreateEventPopover
        draft={createDraft}
        calendars={calendars}
        onUpdateDraft={(patch) => {
          setCreateDraft((prev) => (prev ? { ...prev, ...patch } : prev));
        }}
        onClose={handleCloseCreateDraft}
        onCreated={(outcome) => {
          setRescheduleUndo(null);
          setUndoToast({ created: [outcome], failed: [] });
          refreshNow().catch(() => {});
        }}
        onOpenMoreInFeishu={(start, end, summary) => {
          handleDoubleClickTimeSlot(start, end, summary);
        }}
      />

      {aiConfig.enabled && (
        <AiQuickAddBar
          open={quickAddOpen}
          config={aiConfig}
          onClose={() => setQuickAddOpen(false)}
          onCreated={(outcome) => {
            setRescheduleUndo(null);
            setUndoToast(outcome);
            refreshNow().catch(() => {});
          }}
        />
      )}

      <AiSettingsModal
        open={aiSettingsOpen}
        config={aiConfig}
        onSave={handleSaveAiConfig}
        onClose={() => setAiSettingsOpen(false)}
      />

      <QuickAddUndoToast
        outcome={undoToast}
        onDismiss={() => setUndoToast(null)}
        onUndone={() => {
          refreshNow().catch(() => {});
        }}
      />

      <RescheduleUndoToast
        state={rescheduleUndo}
        onDismiss={() => setRescheduleUndo(null)}
        onUndone={() => {
          refreshNow().catch(() => {});
        }}
      />

      {statusNotice && (
        <div
          className={`fixed left-1/2 -translate-x-1/2 z-50 max-w-[90%] rounded-[9px] px-3.5 py-2 text-[12px] shadow-[0_8px_24px_rgba(0,0,0,0.20)] backdrop-blur-md flex items-center gap-2 ${
            undoToast || rescheduleUndo ? "bottom-[68px]" : "bottom-3"
          } ${
            statusNotice.tone === "error"
              ? "bg-[#9E1C18]/94 text-white"
              : "bg-[#1F2329]/90 text-white"
          }`}
        >
          <AlertCircle className="w-3.5 h-3.5 shrink-0 opacity-90" />
          <span className="truncate">{statusNotice.text}</span>
        </div>
      )}
    </div>
  );
}

export default App;
