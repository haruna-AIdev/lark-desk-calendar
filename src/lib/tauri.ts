import { invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import { getCurrentWindow, LogicalSize } from "@tauri-apps/api/window";
import type {
  AiQuickAddConfig,
  CalendarInfo,
  LarkCliStatus,
  ManualCreateEventParams,
  QuickAddBatchOutcome,
  QuickAddOutcome,
  RawCalendarEvent,
  SurfaceMaterial,
  UpdateEventTimeOutcome,
  WindowBounds,
  WindowLayerMode,
} from "../types/calendar";

export type ResizeDirection =
  | "East"
  | "North"
  | "NorthEast"
  | "NorthWest"
  | "South"
  | "SouthEast"
  | "SouthWest"
  | "West";

export function isTauriRuntime(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

export async function checkLarkCli(): Promise<LarkCliStatus> {
  if (!isTauriRuntime()) {
    return {
      available: false,
      version: null,
      binary_path: null,
      error: "当前处于纯浏览器预览模式（未连接 Tauri 桌面后端）",
    };
  }
  return invoke<LarkCliStatus>("check_lark_cli");
}

export async function listCalendars(): Promise<CalendarInfo[]> {
  if (!isTauriRuntime()) {
    return [];
  }
  return invoke<CalendarInfo[]>("list_calendars");
}

export async function fetchCalendarEvents(
  calendarId: string,
  startTimeSec: number,
  endTimeSec: number
): Promise<RawCalendarEvent[]> {
  if (!isTauriRuntime()) {
    return [];
  }
  return invoke<RawCalendarEvent[]>("fetch_calendar_events", {
    calendarId,
    startTime: startTimeSec,
    endTime: endTimeSec,
  });
}

export async function saveAiApiKey(baseUrl: string, apiKey: string): Promise<void> {
  if (!isTauriRuntime()) return;
  await invoke<void>("save_ai_api_key", { baseUrl, apiKey });
}

export async function loadAiApiKey(baseUrl: string): Promise<string> {
  if (!isTauriRuntime()) return "";
  try {
    return await invoke<string>("load_ai_api_key", { baseUrl });
  } catch {
    return "";
  }
}

export async function deleteAiApiKey(baseUrl: string): Promise<void> {
  if (!isTauriRuntime()) return;
  try {
    await invoke<void>("delete_ai_api_key", { baseUrl });
  } catch {
    // ignore
  }
}

export async function testLlmConnection(
  cfg: Pick<AiQuickAddConfig, "baseUrl" | "apiKey" | "model">
): Promise<string> {
  if (!isTauriRuntime()) {
    return "预览模式跳过连接测试";
  }
  return invoke<string>("test_llm_connection", {
    llm: {
      base_url: cfg.baseUrl,
      api_key: cfg.apiKey,
      model: cfg.model,
    },
  });
}

export async function quickAddEventWithLlm(params: {
  prompt: string;
  nowIso: string;
  timezone: string;
  calendarContext: string;
  idempotencyKey: string;
  cfg: Pick<AiQuickAddConfig, "baseUrl" | "apiKey" | "model">;
}): Promise<QuickAddBatchOutcome> {
  return invoke<QuickAddBatchOutcome>("quick_add_event_with_llm", {
    req: {
      prompt: params.prompt,
      now_iso: params.nowIso,
      timezone: params.timezone,
      calendar_context: params.calendarContext,
      idempotency_key: params.idempotencyKey,
      llm: {
        base_url: params.cfg.baseUrl,
        api_key: params.cfg.apiKey,
        model: params.cfg.model,
      },
    },
  });
}

export async function createManualEvent(
  params: ManualCreateEventParams
): Promise<QuickAddOutcome> {
  return invoke<QuickAddOutcome>("create_manual_event", {
    req: {
      calendar_id: params.calendarId || null,
      summary: params.summary,
      description: params.description,
      is_all_day: params.isAllDay,
      start_iso: params.startIso ?? null,
      end_iso: params.endIso ?? null,
      start_date: params.startDate ?? null,
      end_date: params.endDate ?? null,
      timezone: params.timezone,
      need_video_meeting: params.needVideoMeeting,
      idempotency_key: params.idempotencyKey,
    },
  });
}

export async function updateEventTime(params: {
  calendarId: string;
  eventId: string;
  startIso: string;
  endIso: string;
  timezone: string;
}): Promise<UpdateEventTimeOutcome> {
  return invoke<UpdateEventTimeOutcome>("update_event_time", {
    req: {
      calendar_id: params.calendarId,
      event_id: params.eventId,
      start_iso: params.startIso,
      end_iso: params.endIso,
      timezone: params.timezone,
    },
  });
}

export async function deletePrimaryEvent(eventId: string): Promise<void> {
  if (!isTauriRuntime()) return;
  await invoke<void>("delete_primary_event", { eventId });
}

export async function setWindowMode(
  mode: WindowLayerMode,
  revealForPeek = false
): Promise<void> {
  if (!isTauriRuntime()) return;
  await invoke<string>("set_window_mode", { mode, revealForPeek });
}

export async function setSurfaceMaterial(material: SurfaceMaterial): Promise<void> {
  if (!isTauriRuntime()) return;
  await invoke<string>("set_surface_material", { material });
}

export async function setWebviewZoom(zoom: number): Promise<number> {
  if (!isTauriRuntime()) return zoom;
  return invoke<number>("set_webview_zoom", { zoom });
}

export async function beginProportionalResize(
  corner: "nw" | "ne" | "sw" | "se",
  currentZoom: number
): Promise<void> {
  if (!isTauriRuntime()) return;
  await invoke<void>("begin_proportional_resize", { corner, currentZoom });
}

export async function stepProportionalResize(): Promise<number> {
  if (!isTauriRuntime()) return 1;
  return invoke<number>("step_proportional_resize");
}

export async function endProportionalResize(): Promise<void> {
  if (!isTauriRuntime()) return;
  await invoke<void>("end_proportional_resize");
}

export async function getSavedWindowBounds(): Promise<WindowBounds | null> {
  if (!isTauriRuntime()) return null;
  try {
    return await invoke<WindowBounds>("get_saved_window_bounds");
  } catch {
    return null;
  }
}

export async function restoreSavedWindowBounds(bounds: WindowBounds): Promise<boolean> {
  if (!isTauriRuntime()) return false;
  try {
    return await invoke<boolean>("restore_saved_window_bounds", { bounds });
  } catch {
    return false;
  }
}

export async function syncTrayOpacity(opacityPct: number): Promise<void> {
  if (!isTauriRuntime()) return;
  await invoke<void>("sync_tray_opacity", { opacityPct });
}

export async function openExternalUrl(url: string): Promise<void> {
  if (!url) return;
  if (!isTauriRuntime()) {
    window.open(url, "_blank", "noopener,noreferrer");
    return;
  }
  await invoke<void>("open_external_url", { url });
}

export async function hideWindowToTray(): Promise<void> {
  if (!isTauriRuntime()) return;
  await invoke<void>("hide_to_tray");
}

export async function quitApplication(): Promise<void> {
  if (!isTauriRuntime()) return;
  await invoke<void>("quit_app");
}

export async function resizeMainWindow(width: number, height: number): Promise<void> {
  if (!isTauriRuntime()) return;
  await getCurrentWindow().setSize(new LogicalSize(width, height));
}

export async function startWindowDragging(): Promise<void> {
  if (!isTauriRuntime()) return;
  await getCurrentWindow().startDragging();
}

export async function startWindowResizeDragging(direction: ResizeDirection): Promise<void> {
  if (!isTauriRuntime()) return;
  await getCurrentWindow().startResizeDragging(direction);
}

export async function subscribeTrayEvents(handlers: {
  onRefresh: () => void;
  onModeChanged: (mode: WindowLayerMode) => void;
  onSurfaceChanged: (surface: SurfaceMaterial) => void;
  onZoomChanged: (pct: number) => void;
  onOpacityChanged: (pct: number) => void;
  onToggleCard: () => void;
}): Promise<UnlistenFn[]> {
  if (!isTauriRuntime()) return [];
  const unlisteners = await Promise.all([
    listen("tray-refresh", () => handlers.onRefresh()),
    listen<string>("tray-mode-changed", (e) => {
      if (e.payload === "desktop" || e.payload === "normal" || e.payload === "topmost") {
        handlers.onModeChanged(e.payload);
      }
    }),
    listen<string>("tray-surface-changed", (e) => {
      if (
        e.payload === "acrylic" ||
        e.payload === "wallpaper_blend" ||
        e.payload === "feishu_solid"
      ) {
        handlers.onSurfaceChanged(e.payload);
      }
    }),
    listen<number>("tray-zoom-changed", (e) => {
      if (typeof e.payload === "number") {
        handlers.onZoomChanged(e.payload);
      }
    }),
    listen<number>("tray-opacity-changed", (e) => {
      if (typeof e.payload === "number") {
        handlers.onOpacityChanged(e.payload);
      }
    }),
    listen("tray-toggle-card", () => handlers.onToggleCard()),
  ]);
  return unlisteners;
}
