export type CalendarViewMode = "day" | "week" | "month";

export type WindowLayerMode = "desktop" | "normal" | "topmost";

/** Native desktop surface material */
export type SurfaceMaterial = "acrylic" | "wallpaper_blend" | "feishu_solid";

/** Card widget size preset */
export type CardPreset = "4x2" | "4x4";

export interface WindowBounds {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface LarkCliStatus {
  available: boolean;
  version: string | null;
  binary_path: string | null;
  error: string | null;
}

export interface CalendarInfo {
  calendar_id: string;
  summary: string;
  summary_alias: string;
  description: string;
  color: number;
  role: string;
  type: string;
  permissions: string;
}

export interface EventTime {
  timestamp?: string | null;
  date?: string | null;
  timezone?: string | null;
}

export interface EventOrganizer {
  display_name: string;
  user_id: string;
}

export interface VChatInfo {
  vc_type: string;
  meeting_url?: string | null;
}

export interface LocationInfo {
  name: string;
  address: string;
}

export interface RawCalendarEvent {
  event_id: string;
  calendar_id: string;
  summary: string;
  description: string;
  start_time: EventTime;
  end_time: EventTime;
  color: number;
  status: string;
  self_rsvp_status: string;
  free_busy_status: string;
  event_organizer?: EventOrganizer | null;
  organizer_calendar_id?: string | null;
  recurring_event_id?: string | null;
  is_exception: boolean;
  app_link?: string | null;
  vchat?: VChatInfo | null;
  location?: LocationInfo | null;
}

export interface ParsedCalendarEvent extends RawCalendarEvent {
  uid: string;
  isAllDay: boolean;
  startMs: number;
  endMs: number;
  startDayKey: string;
  endDayKeyInclusive: string;
  resolvedColor: number;
  hasMeeting: boolean;
}

export interface SelectedEventState {
  event: ParsedCalendarEvent;
  anchorRect: {
    top: number;
    left: number;
    right: number;
    bottom: number;
    width: number;
    height: number;
  };
}

export type AiProviderPreset = "openai" | "deepseek" | "ollama" | "custom";

export interface AiQuickAddConfig {
  enabled: boolean;
  preset: AiProviderPreset;
  baseUrl: string;
  apiKey: string;
  model: string;
}

export interface QuickAddOutcome {
  event_id: string;
  summary: string;
  display_time: string;
  is_all_day: boolean;
  start_iso: string;
  end_iso: string;
  app_link: string | null;
  meeting_url: string | null;
}

export interface QuickAddFailedItem {
  summary: string;
  display_time: string;
  error: string;
}

export interface QuickAddBatchOutcome {
  created: QuickAddOutcome[];
  failed: QuickAddFailedItem[];
}

export interface AnchorBox {
  top: number;
  left: number;
  right: number;
  bottom: number;
  width: number;
  height: number;
}

export interface QuickCreateDraftState {
  start: Date;
  end: Date;
  isAllDay: boolean;
  summary: string;
  anchorRect: AnchorBox;
}

export interface ManualCreateEventParams {
  calendarId?: string;
  summary: string;
  description: string;
  isAllDay: boolean;
  startIso?: string;
  endIso?: string;
  startDate?: string;
  endDate?: string;
  timezone: string;
  needVideoMeeting: boolean;
  idempotencyKey: string;
}

export interface UpdateEventTimeOutcome {
  calendar_id: string;
  event_id: string;
  display_time: string;
}

export interface RescheduleUndoState {
  calendarId: string;
  eventId: string;
  summary: string;
  prevStartMs: number;
  prevEndMs: number;
  newDisplayTime: string;
  appLink: string | null;
}
