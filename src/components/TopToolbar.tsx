import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  LayoutGrid,
  MoreHorizontal,
  PanelLeft,
  Plus,
  RefreshCw,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { formatTimeHM, formatToolbarTitle } from "../lib/dateUtils";
import { startWindowDragging } from "../lib/tauri";
import type {
  CalendarViewMode,
  LarkCliStatus,
  SurfaceMaterial,
  WindowLayerMode,
} from "../types/calendar";
import { MiniCalendar } from "./MiniCalendar";
import { WindowMenuPopover } from "./WindowMenuPopover";

interface TopToolbarProps {
  anchorDate: Date;
  today: Date;
  viewMode: CalendarViewMode;
  sidebarOpen: boolean;
  onToggleSidebar: () => void;
  onGoToday: () => void;
  onPrev: () => void;
  onNext: () => void;
  onSelectDate: (date: Date) => void;
  onChangeView: (view: CalendarViewMode) => void;
  isSyncing: boolean;
  lastSyncedAt: Date | null;
  onRefresh: () => void;
  onEnterCardMode: () => void;
  aiEnabled: boolean;
  onOpenQuickAdd: () => void;
  onOpenAiSettings: () => void;
  surface: SurfaceMaterial;
  onChangeSurface: (surface: SurfaceMaterial) => void;
  zoom: number;
  onChangeZoom: (zoom: number) => void;
  windowMode: WindowLayerMode;
  onChangeWindowMode: (mode: WindowLayerMode) => void;
  opacityPct: number;
  onChangeOpacity: (pct: number) => void;
  onClearCache: () => void;
  onHideToTray: () => void;
  onQuit: () => void;
  cliStatus: LarkCliStatus | null;
}

export function TopToolbar({
  anchorDate,
  today,
  viewMode,
  sidebarOpen,
  onToggleSidebar,
  onGoToday,
  onPrev,
  onNext,
  onSelectDate,
  onChangeView,
  isSyncing,
  lastSyncedAt,
  onRefresh,
  onEnterCardMode,
  aiEnabled,
  onOpenQuickAdd,
  onOpenAiSettings,
  surface,
  onChangeSurface,
  zoom,
  onChangeZoom,
  windowMode,
  onChangeWindowMode,
  opacityPct,
  onChangeOpacity,
  onClearCache,
  onHideToTray,
  onQuit,
  cliStatus,
}: TopToolbarProps) {
  const [datePickerOpen, setDatePickerOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [headerWidth, setHeaderWidth] = useState<number>(840);
  const headerRef = useRef<HTMLElement>(null);
  const datePickerRef = useRef<HTMLDivElement>(null);

  // Track live header width (automatically reflects WebView2 zoom) so title & buttons NEVER collide
  useEffect(() => {
    const el = headerRef.current;
    if (!el) return;
    const measure = () => setHeaderWidth(el.clientWidth);
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    if (!datePickerOpen) return;
    const handleOutside = (e: MouseEvent) => {
      if (datePickerRef.current && !datePickerRef.current.contains(e.target as Node)) {
        setDatePickerOpen(false);
      }
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === "Escape") setDatePickerOpen(false);
    };
    document.addEventListener("mousedown", handleOutside);
    document.addEventListener("keydown", handleEsc);
    return () => {
      document.removeEventListener("mousedown", handleOutside);
      document.removeEventListener("keydown", handleEsc);
    };
  }, [datePickerOpen]);

  const isCompact = headerWidth < (aiEnabled ? 680 : 620);
  const isUltraCompact = headerWidth < 535;

  const fullTitle = formatToolbarTitle(anchorDate, viewMode);
  // On narrow windows/high zoom, shorten "2026年12月6日 - 12日" -> "12月6日-12日" to keep zero overlap
  const displayTitle = isUltraCompact
    ? fullTitle.replace(/^\d{4}年/, "").replace(/\s*-\s*/, "-")
    : fullTitle;

  const syncTooltip = isSyncing
    ? "正在同步飞书日程..."
    : lastSyncedAt
      ? `上次同步 ${formatTimeHM(lastSyncedAt)} · 点击立即刷新`
      : "点击刷新日程";

  const views: { id: CalendarViewMode; label: string }[] = [
    { id: "day", label: "日" },
    { id: "week", label: "周" },
    { id: "month", label: "月" },
  ];

  const isGlass = surface !== "feishu_solid";

  const handleHeaderMouseDown = (e: React.MouseEvent<HTMLElement>) => {
    if (e.button !== 0) return;
    if ((e.target as HTMLElement).closest("button, a, input, [role='button']")) {
      return;
    }
    startWindowDragging().catch(() => {});
  };

  const buttonHover = isGlass ? "hover:bg-black/[0.06]" : "hover:bg-[#F2F3F5]";
  const outlineBtn = isGlass
    ? "border-[#1F2329]/[0.14] bg-white/60 hover:bg-white/85"
    : "border-[#DEE0E3] bg-white hover:bg-[#F2F3F5]";

  return (
    <header
      ref={headerRef}
      onMouseDown={handleHeaderMouseDown}
      className={`relative h-[44px] shrink-0 bg-transparent flex items-center justify-between gap-2 select-none ${
        isUltraCompact ? "pl-3 pr-2" : "pl-5 pr-3"
      }`}
    >
      {/* Left 1:1 Feishu Navigation Controls */}
      <div className="flex items-center gap-1 min-w-0 flex-1">
        <button
          type="button"
          onClick={onToggleSidebar}
          className={`w-[26px] h-[26px] rounded-[6px] flex items-center justify-center transition-colors cursor-pointer shrink-0 ${
            sidebarOpen ? "bg-[#E8F0FE] text-[#3370FF]" : `text-[#646A73] ${buttonHover}`
          }`}
          title={sidebarOpen ? "收起左侧日历栏" : "展开左侧日历栏"}
        >
          <PanelLeft className="w-[14px] h-[14px]" />
        </button>

        <button
          type="button"
          onClick={onGoToday}
          className={`h-[26px] ${
            isUltraCompact ? "px-1.5 text-[11.5px]" : "px-2.5 text-[12.5px]"
          } rounded-[6px] border text-[#1F2329] transition-colors cursor-pointer shrink-0 ${outlineBtn}`}
        >
          今天
        </button>

        <div className="flex items-center gap-0.5 shrink-0">
          <button
            type="button"
            onClick={onPrev}
            className={`w-[22px] h-[24px] rounded-[6px] flex items-center justify-center text-[#646A73] transition-colors cursor-pointer ${buttonHover}`}
            title={viewMode === "month" ? "上个月" : viewMode === "week" ? "上一周" : "前一天"}
          >
            <ChevronLeft className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={onNext}
            className={`w-[22px] h-[24px] rounded-[6px] flex items-center justify-center text-[#646A73] transition-colors cursor-pointer ${buttonHover}`}
            title={viewMode === "month" ? "下个月" : viewMode === "week" ? "下一周" : "后一天"}
          >
            <ChevronRight className="w-3.5 h-3.5" />
          </button>
        </div>

        {/* Date / Month Quick Jump Trigger — strictly min-w-0 so title truncates cleanly instead of colliding */}
        <div className="relative min-w-0 max-w-full" ref={datePickerRef}>
          <button
            type="button"
            onClick={() => setDatePickerOpen((v) => !v)}
            className={`max-w-full flex items-center gap-0.5 px-1.5 py-0.5 rounded-[6px] font-semibold text-[#1F2329] transition-colors cursor-pointer ${
              isUltraCompact ? "text-[13px]" : "text-[14.5px]"
            } ${buttonHover}`}
            title={`${fullTitle} · 点击快速选择年份、月份或日期`}
          >
            <span className="truncate">{displayTitle}</span>
            <ChevronDown className="w-3.5 h-3.5 text-[#646A73] shrink-0" />
          </button>

          {datePickerOpen && (
            <div className="absolute left-0 top-[34px] z-50 rounded-[10px] bg-white/98 backdrop-blur-md border border-[#DEE0E3] shadow-[0_8px_24px_rgba(31,35,41,0.14)]">
              <MiniCalendar
                selectedDate={anchorDate}
                today={today}
                viewMode={viewMode}
                compact
                initialPickerMode={viewMode === "month" ? "months" : "days"}
                onSelectDate={(d) => {
                  onSelectDate(d);
                  setDatePickerOpen(false);
                }}
              />
            </div>
          )}
        </div>
      </div>

      {/* Right Controls: [日 | 周 | 月] + 快录(可选) + 卡片态 + 刷新 + 设置 */}
      <div className="flex items-center gap-1 shrink-0">
        <div
          className={`inline-flex items-center h-[26px] p-[2px] rounded-[6px] border ${
            isGlass ? "border-[#1F2329]/[0.14] bg-white/60" : "border-[#DEE0E3] bg-white"
          }`}
        >
          {views.map((v, idx) => {
            const active = viewMode === v.id;
            const showDivider =
              idx > 0 && viewMode !== v.id && viewMode !== views[idx - 1].id;
            return (
              <div key={v.id} className="flex items-center">
                {showDivider && <span className="w-[1px] h-[12px] bg-[#1F2329]/[0.12]" />}
                <button
                  type="button"
                  onClick={() => onChangeView(v.id)}
                  className={`${
                    isCompact ? "w-[28px]" : "w-[36px]"
                  } h-[20px] rounded-[4px] text-[12px] transition-colors cursor-pointer ${
                    active
                      ? "bg-[#E8F0FE] text-[#3370FF] font-medium"
                      : `text-[#1F2329] ${buttonHover}`
                  }`}
                >
                  {v.label}
                </button>
              </div>
            );
          })}
        </div>

        {aiEnabled && (
          <button
            type="button"
            onClick={onOpenQuickAdd}
            className={`h-[26px] ${
              isCompact ? "w-[26px] justify-center px-0" : "px-2 gap-1"
            } rounded-[6px] bg-[#3370FF] hover:bg-[#245BDB] text-white text-[11.5px] font-medium inline-flex items-center transition-colors cursor-pointer`}
            title="自然语言快录日程 (Ctrl+K)"
          >
            <Plus className="w-[13px] h-[13px] shrink-0" />
            {!isCompact && <span>快录</span>}
          </button>
        )}

        <button
          type="button"
          onClick={onEnterCardMode}
          className={`h-[26px] ${
            isCompact ? "w-[26px] justify-center px-0" : "px-2 gap-1"
          } rounded-[6px] border text-[11.5px] text-[#646A73] hover:text-[#3370FF] inline-flex items-center transition-colors cursor-pointer ${outlineBtn}`}
          title="收起为毛玻璃卡片小组件"
        >
          <LayoutGrid className="w-[12.5px] h-[12.5px] shrink-0" />
          {!isCompact && <span>卡片态</span>}
        </button>

        <div className="flex items-center gap-0.5 pl-1 border-l border-[#1F2329]/[0.10]">
          <button
            type="button"
            onClick={onRefresh}
            className={`w-[25px] h-[25px] rounded-[6px] flex items-center justify-center text-[#646A73] hover:text-[#1F2329] transition-colors cursor-pointer ${buttonHover}`}
            title={syncTooltip}
          >
            <RefreshCw
              className={`w-[13px] h-[13px] ${isSyncing ? "animate-spin text-[#3370FF]" : ""}`}
            />
          </button>

          <button
            type="button"
            onClick={() => setMenuOpen((v) => !v)}
            className={`relative w-[25px] h-[25px] rounded-[6px] flex items-center justify-center transition-colors cursor-pointer ${
              menuOpen
                ? "bg-[#E8F0FE] text-[#3370FF]"
                : `text-[#646A73] hover:text-[#1F2329] ${buttonHover}`
            }`}
            title="材质 / 缩放比例 / 桌面层级"
          >
            <MoreHorizontal className="w-[14.5px] h-[14.5px]" />
            {windowMode !== "desktop" && (
              <span
                className="absolute top-[3px] right-[3px] w-[5px] h-[5px] rounded-full bg-[#3370FF]"
                title={windowMode === "topmost" ? "悬浮置顶中" : "普通窗口模式"}
              />
            )}
          </button>
        </div>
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
    </header>
  );
}
