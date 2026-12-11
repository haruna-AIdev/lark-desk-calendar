import {
  AlertCircle,
  CalendarCheck2,
  CalendarRange,
  MoreHorizontal,
  RectangleHorizontal,
  RefreshCw,
  Square,
  Video,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { getPaletteForFeishuColor } from "../lib/colors";
import {
  addDays,
  formatTimeHM,
  formatTimeRange,
  WEEKDAY_LABELS_ZH,
} from "../lib/dateUtils";
import { eventOccursOnDay } from "../lib/eventLayout";
import { openExternalUrl, startWindowDragging } from "../lib/tauri";
import type {
  CardPreset,
  LarkCliStatus,
  ParsedCalendarEvent,
  SurfaceMaterial,
  WindowLayerMode,
} from "../types/calendar";
import { WindowMenuPopover } from "./WindowMenuPopover";

interface CompactWidgetViewProps {
  today: Date;
  now: Date;
  events: ParsedCalendarEvent[];
  isLoading: boolean;
  isSyncing: boolean;
  hasSyncedData: boolean;
  isOfflineCache: boolean;
  error: string | null;
  partialError: string | null;
  lastSyncedAt: Date | null;
  onRefresh: () => void;
  cardPreset: CardPreset;
  onChangeCardPreset: (preset: CardPreset) => void;
  onExpandCalendar: () => void;
  surface: SurfaceMaterial;
  onChangeSurface: (surface: SurfaceMaterial) => void;
  zoom: number;
  onChangeZoom: (zoom: number) => void;
  isHovered: boolean;
  selectedEventUid: string | null;
  onSelectEvent: (ev: ParsedCalendarEvent, rect: DOMRect) => void;
  onDoubleClickEvent: (ev: ParsedCalendarEvent) => void;
  windowMode: WindowLayerMode;
  onChangeWindowMode: (mode: WindowLayerMode) => void;
  opacityPct: number;
  onChangeOpacity: (pct: number) => void;
  aiEnabled: boolean;
  onOpenAiSettings: () => void;
  onClearCache: () => void;
  onHideToTray: () => void;
  onQuit: () => void;
  cliStatus: LarkCliStatus | null;
}

export function CompactWidgetView({
  today,
  now,
  events,
  isLoading,
  isSyncing,
  hasSyncedData,
  isOfflineCache,
  error,
  partialError,
  lastSyncedAt,
  onRefresh,
  cardPreset,
  onChangeCardPreset,
  onExpandCalendar,
  surface,
  onChangeSurface,
  zoom,
  onChangeZoom,
  isHovered,
  selectedEventUid,
  onSelectEvent,
  onDoubleClickEvent,
  windowMode,
  onChangeWindowMode,
  opacityPct,
  onChangeOpacity,
  aiEnabled,
  onOpenAiSettings,
  onClearCache,
  onHideToTray,
  onQuit,
  cliStatus,
}: CompactWidgetViewProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [isHorizontal, setIsHorizontal] = useState<boolean>(cardPreset === "4x2");

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const measure = () => {
      const w = el.clientWidth;
      const h = el.clientHeight;
      setIsHorizontal(w / Math.max(1, h) >= 1.32 || h <= 245);
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const nowMs = now.getTime();
  const tomorrow = useMemo(() => addDays(today, 1), [today]);

  const { todayUpcoming, todayPastCount, tomorrowEvents } = useMemo(() => {
    const todays = events
      .filter((ev) => eventOccursOnDay(ev, today))
      .sort((a, b) => {
        if (a.isAllDay !== b.isAllDay) return a.isAllDay ? -1 : 1;
        return a.startMs - b.startMs;
      });

    const upcoming = todays.filter((ev) => ev.isAllDay || ev.endMs > nowMs);
    const pastCount = todays.length - upcoming.length;

    const tomorrows = events
      .filter((ev) => eventOccursOnDay(ev, tomorrow))
      .sort((a, b) => {
        if (a.isAllDay !== b.isAllDay) return a.isAllDay ? -1 : 1;
        return a.startMs - b.startMs;
      })
      .slice(0, 3);

    return {
      todayUpcoming: upcoming.slice(0, 5),
      todayPastCount: pastCount,
      tomorrowEvents: tomorrows,
    };
  }, [events, today, tomorrow, nowMs]);

  const chromeVisible = isHovered || menuOpen;
  const isGlass = surface !== "feishu_solid";

  const handleDragMouseDown = (e: React.MouseEvent) => {
    if (e.button !== 0) return;
    if ((e.target as HTMLElement).closest("button, a, input, [role='button']")) return;
    startWindowDragging().catch(() => {});
  };

  const renderCard = (
    ev: ParsedCalendarEvent,
    isTomorrow = false,
    compactRow = false,
    showTomorrowPrefix = false
  ) => {
    const palette = getPaletteForFeishuColor(ev.resolvedColor);
    const isOngoing = !ev.isAllDay && ev.startMs <= nowMs && ev.endMs > nowMs;
    const isSelected = selectedEventUid === ev.uid;
    const meetingUrl = ev.hasMeeting ? ev.vchat?.meeting_url || "" : "";

    const cardBg = isSelected
      ? "bg-[#E8F0FE] ring-1 ring-[#3370FF]"
      : isOngoing
        ? isGlass
          ? "bg-[#E1EAFF]/88 hover:bg-[#D5E3FE]/92"
          : "bg-[#EBF1FF] hover:bg-[#E1EAFF]"
        : isGlass
          ? "bg-[#1F2329]/[0.045] hover:bg-[#1F2329]/[0.075]"
          : "bg-[#F7F8FA] hover:bg-[#EFF1F5]";

    return (
      <div
        key={ev.uid}
        role="button"
        tabIndex={0}
        onClick={(e) => {
          e.stopPropagation();
          onSelectEvent(ev, e.currentTarget.getBoundingClientRect());
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            onSelectEvent(ev, e.currentTarget.getBoundingClientRect());
          }
        }}
        onDoubleClick={(e) => {
          e.stopPropagation();
          onDoubleClickEvent(ev);
        }}
        className={`relative rounded-[10px] pl-3 pr-2.5 ${
          compactRow ? "py-1.5" : "py-2"
        } transition-colors cursor-pointer flex items-center gap-2 focus:outline-none focus:ring-1 focus:ring-[#3370FF] ${cardBg}`}
      >
        <span
          className="absolute left-[5px] top-[6px] bottom-[6px] w-[3px] rounded-full"
          style={{ backgroundColor: isOngoing ? "#3370FF" : palette.bar }}
        />

        <div className="min-w-0 flex-1 pl-1">
          <div className="flex items-center gap-1.5">
            <span className="text-[12.5px] font-semibold text-[#1F2329] truncate leading-[17px]">
              {ev.summary}
            </span>
            {isOngoing && (
              <span className="shrink-0 text-[9.5px] font-medium px-1.5 py-[1px] rounded-full bg-[#3370FF] text-white leading-tight">
                进行中
              </span>
            )}
          </div>
          <div className="text-[11px] text-[#646A73] leading-[15px] mt-[1px] truncate">
            {showTomorrowPrefix ? "明日 " : ""}
            {ev.isAllDay ? "全天" : formatTimeRange(ev.startMs, ev.endMs)}
            {ev.location?.name ? ` · ${ev.location.name}` : ""}
          </div>
        </div>

        {!isTomorrow && meetingUrl && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              openExternalUrl(meetingUrl);
            }}
            className="shrink-0 h-[24px] px-2 rounded-[6px] bg-[#3370FF] hover:bg-[#245BDB] text-white text-[11px] font-medium inline-flex items-center gap-1 transition-colors cursor-pointer"
            title="加入飞书视频会议"
          >
            <Video className="w-3 h-3" />
            <span>入会</span>
          </button>
        )}
      </div>
    );
  };

  // Focus-within ensures keyboard-only users can also reach card controls cleanly without hovering
  const hoverControls = (
    <div
      className={`absolute top-2 right-2 z-30 flex items-center gap-0.5 px-1 py-0.5 rounded-full border transition-opacity duration-150 focus-within:opacity-100 focus-within:pointer-events-auto ${
        isGlass
          ? "bg-white/88 backdrop-blur-md border-white/80 shadow-sm"
          : "bg-white/98 border-[#E5E6EB] shadow-sm"
      } ${chromeVisible ? "opacity-100 pointer-events-auto" : "opacity-0 pointer-events-none"}`}
    >
      <button
        type="button"
        onClick={() => onChangeCardPreset(isHorizontal ? "4x4" : "4x2")}
        className="w-[22px] h-[22px] rounded-full flex items-center justify-center text-[#646A73] hover:bg-black/[0.06] hover:text-[#1F2329] cursor-pointer"
        title={isHorizontal ? "切换为 4×4 大方块卡片" : "切换为 4×2 横向中长条"}
      >
        {isHorizontal ? (
          <Square className="w-[11px] h-[11px]" />
        ) : (
          <RectangleHorizontal className="w-[12px] h-[12px]" />
        )}
      </button>
      <button
        type="button"
        onClick={onExpandCalendar}
        className="h-[22px] px-2 rounded-full flex items-center gap-1 text-[11px] font-medium text-[#3370FF] hover:bg-[#E8F0FE] cursor-pointer whitespace-nowrap"
        title="展开完整飞书周/月历"
      >
        <CalendarRange className="w-[11px] h-[11px]" />
        <span>完整日历</span>
      </button>
      <button
        type="button"
        onClick={onRefresh}
        className="w-[22px] h-[22px] rounded-full flex items-center justify-center text-[#646A73] hover:bg-black/[0.06] cursor-pointer"
        title={
          lastSyncedAt ? `已同步 ${formatTimeHM(lastSyncedAt)} · 点击刷新` : "刷新日程"
        }
      >
        <RefreshCw
          className={`w-[11px] h-[11px] ${isSyncing ? "animate-spin text-[#3370FF]" : ""}`}
        />
      </button>
      <button
        type="button"
        onClick={() => setMenuOpen((v) => !v)}
        className={`w-[22px] h-[22px] rounded-full flex items-center justify-center cursor-pointer ${
          menuOpen ? "bg-[#E8F0FE] text-[#3370FF]" : "text-[#646A73] hover:bg-black/[0.06]"
        }`}
        title="材质 / 比例 / 桌面层级"
      >
        <MoreHorizontal className="w-[12.5px] h-[12.5px]" />
      </button>
    </div>
  );

  const subtleWarningText = partialError
    ? partialError
    : isOfflineCache && lastSyncedAt
      ? `离线缓存 · 上次同步 ${formatTimeHM(lastSyncedAt)}`
      : error && events.length > 0
        ? "同步失败，显示上次内容"
        : null;

  if (isHorizontal) {
    // Cap horizontal 4x2 feed to 2 neat rows so hover controls at top-right never collide with row 1's 入会 button
    const feedItems: { ev: ParsedCalendarEvent; isTomorrow: boolean }[] = [
      ...todayUpcoming.slice(0, 2).map((ev) => ({ ev, isTomorrow: false })),
    ];
    if (feedItems.length < 2) {
      for (const ev of tomorrowEvents.slice(0, 2 - feedItems.length)) {
        feedItems.push({ ev, isTomorrow: true });
      }
    }

    return (
      <div
        ref={containerRef}
        onMouseDown={handleDragMouseDown}
        className="w-full h-full flex items-stretch bg-transparent overflow-hidden relative px-4 py-3 gap-3.5 select-none"
      >
        {hoverControls}

        <div
          onDoubleClick={onExpandCalendar}
          className="w-[82px] shrink-0 flex flex-col justify-between pr-3 border-r border-[#1F2329]/[0.09] cursor-default"
          title="双击展开完整飞书日历，按住拖拽移动卡片"
        >
          <div>
            <div className="text-[11.5px] font-semibold text-[#3370FF] leading-[15px]">
              {today.getMonth() + 1}月
            </div>
            <div className="text-[32px] font-bold text-[#1F2329] leading-[36px] tracking-[-0.03em] mt-0.5">
              {today.getDate()}
            </div>
            <div className="text-[11.5px] text-[#646A73] mt-0.5">
              {WEEKDAY_LABELS_ZH[today.getDay()]}
            </div>
          </div>

          <div className="text-[11px] font-medium text-[#3370FF] truncate">
            {!hasSyncedData && isSyncing
              ? "同步中..."
              : todayUpcoming.length > 0
                ? `待办 ${todayUpcoming.length} 项`
                : todayPastCount > 0
                  ? `已完成 ${todayPastCount}`
                  : hasSyncedData
                    ? "今日空闲"
                    : "待同步"}
          </div>
        </div>

        <div
          className={`flex-1 min-w-0 flex flex-col justify-center gap-1.5 overflow-y-auto feishu-scroll pr-0.5 transition-[padding] duration-150 ${
            chromeVisible ? "pt-[22px]" : "pt-0"
          }`}
        >
          {subtleWarningText && (
            <div className="flex items-center gap-1 text-[10.5px] text-[#B45309] bg-[#FEF3C7]/80 px-2 py-0.5 rounded-[5px] truncate shrink-0">
              <AlertCircle className="w-3 h-3 shrink-0" />
              <span className="truncate">{subtleWarningText}</span>
            </div>
          )}

          {(!hasSyncedData && (isLoading || isSyncing)) && events.length === 0 ? (
            <div className="text-[12px] text-[#646A73]">正在同步今日飞书日程...</div>
          ) : error && events.length === 0 ? (
            <div className="rounded-[8px] bg-[#FEF5F4]/90 border border-[#FBDCD9] px-2.5 py-2 text-[11.5px] text-[#C22723]">
              {error}
            </div>
          ) : feedItems.length > 0 ? (
            feedItems.map(({ ev, isTomorrow }) => renderCard(ev, isTomorrow, true, isTomorrow))
          ) : !hasSyncedData ? (
            <div className="text-[12px] text-[#646A73]">今日日程尚未同步，点击右上角刷新重试</div>
          ) : (
            <div className="flex items-center gap-2.5 text-[#646A73]">
              <div className="w-8 h-8 rounded-full bg-[#3370FF]/12 flex items-center justify-center text-[#3370FF] shrink-0">
                <CalendarCheck2 className="w-4 h-4" />
              </div>
              <div>
                <div className="text-[12.5px] font-medium text-[#1F2329]">
                  {todayPastCount > 0 ? "今日日程已全部完成" : "今日暂无安排"}
                </div>
                <div className="text-[11px] text-[#8F959E]">享受专注时间</div>
              </div>
            </div>
          )}
        </div>

        <WindowMenuPopover
          open={menuOpen}
          onClose={() => setMenuOpen(false)}
          surface={surface}
          onChangeSurface={onChangeSurface}
          zoom={zoom}
          onChangeZoom={onChangeZoom}
          windowMode={windowMode}
          onChangeWindowMode={onChangeWindowMode}
          opacityPct={opacityPct}
          onChangeOpacity={onChangeOpacity}
          aiEnabled={aiEnabled}
          onOpenAiSettings={onOpenAiSettings}
          onClearCache={onClearCache}
          onHideToTray={onHideToTray}
          onQuit={onQuit}
          cliStatus={cliStatus}
        />
      </div>
    );
  }

  return (
    <div
      ref={containerRef}
      className="w-full h-full flex flex-col bg-transparent overflow-hidden relative select-none"
    >
      {hoverControls}

      <header
        onMouseDown={handleDragMouseDown}
        onDoubleClick={onExpandCalendar}
        className="px-4 pt-3.5 pb-2.5 flex items-center justify-between shrink-0"
        title="按住拖拽移动，双击展开完整日历"
      >
        <div className="flex items-center gap-2.5 min-w-0">
          <span className="text-[30px] font-bold text-[#3370FF] leading-none tracking-[-0.02em] shrink-0">
            {today.getDate()}
          </span>
          <div className="flex flex-col min-w-0">
            <span className="text-[12.5px] font-semibold text-[#1F2329] leading-[16px] truncate">
              {today.getMonth() + 1}月 · {WEEKDAY_LABELS_ZH[today.getDay()]}
            </span>
            <span className="text-[11px] text-[#646A73] leading-[15px] truncate">
              {!hasSyncedData && isSyncing
                ? "正在同步今日日程..."
                : todayUpcoming.length > 0
                  ? `今日待办 ${todayUpcoming.length} 项`
                  : todayPastCount > 0
                    ? `今日已完成 ${todayPastCount} 项`
                    : hasSyncedData
                      ? "今日暂无日程"
                      : "尚未同步"}
            </span>
          </div>
        </div>
      </header>

      <div className="mx-4 border-t border-[#1F2329]/[0.08]" />

      <div className="flex-1 min-h-0 overflow-y-auto feishu-scroll px-3.5 py-2.5 flex flex-col gap-2">
        {subtleWarningText && (
          <div className="flex items-center gap-1.5 text-[11px] text-[#B45309] bg-[#FEF3C7]/85 px-2.5 py-1 rounded-[6px] shrink-0">
            <AlertCircle className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">{subtleWarningText}</span>
          </div>
        )}

        {(!hasSyncedData && (isLoading || isSyncing)) && events.length === 0 ? (
          <div className="flex-1 flex items-center justify-center text-[12px] text-[#646A73]">
            正在同步今日飞书日程...
          </div>
        ) : error && events.length === 0 ? (
          <div className="rounded-[8px] bg-[#FEF5F4]/90 border border-[#FBDCD9] px-3 py-2 text-[11.5px] text-[#C22723]">
            {error}
          </div>
        ) : todayUpcoming.length > 0 ? (
          <>
            {todayUpcoming.map((ev) => renderCard(ev, false))}
            {todayUpcoming.length <= 2 && tomorrowEvents.length > 0 && (
              <div className="mt-1 flex flex-col gap-1.5">
                <div className="text-[11px] font-medium text-[#646A73] px-0.5">
                  明日 · {tomorrow.getMonth() + 1}月{tomorrow.getDate()}日{" "}
                  {WEEKDAY_LABELS_ZH[tomorrow.getDay()]}
                </div>
                {tomorrowEvents.slice(0, 2).map((ev) => renderCard(ev, true))}
              </div>
            )}
          </>
        ) : !hasSyncedData ? (
          <div className="flex-1 flex items-center justify-center text-[12px] text-[#646A73]">
            今日日程尚未同步，点击右上角刷新重试
          </div>
        ) : (
          <div className="flex-1 flex flex-col justify-between gap-3">
            <div className="py-4 flex flex-col items-center justify-center text-center gap-1.5">
              <div className="w-9 h-9 rounded-full bg-[#3370FF]/12 flex items-center justify-center text-[#3370FF]">
                <CalendarCheck2 className="w-[18px] h-[18px]" />
              </div>
              <div className="text-[12.5px] font-medium text-[#1F2329]">
                {todayPastCount > 0 ? "今日日程已全部完成" : "今日暂无安排"}
              </div>
              <div className="text-[11px] text-[#646A73]">享受专注时间</div>
            </div>

            {tomorrowEvents.length > 0 && (
              <div className="flex flex-col gap-1.5">
                <div className="text-[11px] font-medium text-[#646A73] px-0.5">
                  明日预告 · {tomorrow.getMonth() + 1}月{tomorrow.getDate()}日{" "}
                  {WEEKDAY_LABELS_ZH[tomorrow.getDay()]}
                </div>
                {tomorrowEvents.map((ev) => renderCard(ev, true))}
              </div>
            )}
          </div>
        )}
      </div>

      <WindowMenuPopover
        open={menuOpen}
        onClose={() => setMenuOpen(false)}
        surface={surface}
        onChangeSurface={onChangeSurface}
        zoom={zoom}
        onChangeZoom={onChangeZoom}
        windowMode={windowMode}
        onChangeWindowMode={onChangeWindowMode}
        opacityPct={opacityPct}
        onChangeOpacity={onChangeOpacity}
        aiEnabled={aiEnabled}
        onOpenAiSettings={onOpenAiSettings}
        onClearCache={onClearCache}
        onHideToTray={onHideToTray}
        onQuit={onQuit}
        cliStatus={cliStatus}
      />
    </div>
  );
}
