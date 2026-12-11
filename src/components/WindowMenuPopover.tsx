import {
  AppWindow,
  Check,
  EyeOff,
  Layers,
  Minus,
  Pin,
  Plus,
  Power,
  Sparkles,
  Trash2,
} from "lucide-react";
import { useEffect, useRef } from "react";
import type {
  LarkCliStatus,
  SurfaceMaterial,
  WindowLayerMode,
} from "../types/calendar";

interface WindowMenuPopoverProps {
  open: boolean;
  onClose: () => void;
  surface: SurfaceMaterial;
  onChangeSurface: (surface: SurfaceMaterial) => void;
  zoom: number;
  onChangeZoom: (zoom: number) => void;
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

const ZOOM_PRESETS = [65, 75, 80, 90, 100] as const;
const OPACITY_PRESETS = [100, 95, 90, 85, 75] as const;

export function WindowMenuPopover({
  open,
  onClose,
  surface,
  onChangeSurface,
  zoom,
  onChangeZoom,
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
}: WindowMenuPopoverProps) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const handleMouseDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) {
        onClose();
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("mousedown", handleMouseDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handleMouseDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [open, onClose]);

  if (!open) return null;

  const zoomPct = Math.round(zoom * 100);

  const surfaces: { id: SurfaceMaterial; label: string }[] = [
    { id: "acrylic", label: "毛玻璃" },
    { id: "wallpaper_blend", label: "透底融壁纸" },
    { id: "feishu_solid", label: "飞书纯白" },
  ];

  const modes: {
    id: WindowLayerMode;
    label: string;
    hint: string;
    icon: typeof Layers;
  }[] = [
    {
      id: "desktop",
      label: "贴桌面置底",
      hint: "不进任务栏，Win+D 常驻桌面",
      icon: Layers,
    },
    {
      id: "topmost",
      label: "悬浮置顶",
      hint: "不进任务栏，始终浮在最前",
      icon: Pin,
    },
    {
      id: "normal",
      label: "普通窗口",
      hint: "标准窗口并在任务栏显示",
      icon: AppWindow,
    },
  ];

  return (
    <div
      ref={ref}
      className="fixed right-2.5 top-[42px] z-50 w-[252px] max-h-[calc(100vh-52px)] overflow-y-auto feishu-scroll rounded-[10px] bg-white/98 backdrop-blur-md border border-[#DEE0E3] shadow-[0_10px_30px_rgba(31,35,41,0.16)] py-2 text-[12px] text-[#1F2329]"
    >
      {/* Surface Material */}
      <div className="px-3">
        <div className="text-[10.5px] font-medium text-[#8F959E] mb-1.5">桌面质感</div>
        <div className="grid grid-cols-3 gap-1">
          {surfaces.map((s) => {
            const active = surface === s.id;
            return (
              <button
                key={s.id}
                type="button"
                onClick={() => onChangeSurface(s.id)}
                className={`h-[26px] rounded-[5px] text-[11px] transition-colors cursor-pointer ${
                  active
                    ? "bg-[#E8F0FE] text-[#3370FF] font-medium"
                    : "bg-[#F5F6F7] text-[#646A73] hover:bg-[#EBEDF0]"
                }`}
              >
                {s.label}
              </button>
            );
          })}
        </div>
      </div>

      <div className="my-2 border-t border-[#EEF0F3]" />

      {/* Proportional Content Scale */}
      <div className="px-3">
        <div className="flex items-center justify-between mb-1.5">
          <span className="text-[10.5px] font-medium text-[#8F959E]">内容等比缩放</span>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => onChangeZoom(Math.max(0.6, Number((zoom - 0.05).toFixed(2))))}
              className="w-5 h-5 rounded bg-[#F5F6F7] hover:bg-[#EBEDF0] flex items-center justify-center text-[#646A73] cursor-pointer"
              title="缩小 5%"
            >
              <Minus className="w-3 h-3" />
            </button>
            <span className="text-[11px] font-medium text-[#1F2329] w-8 text-center">
              {zoomPct}%
            </span>
            <button
              type="button"
              onClick={() => onChangeZoom(Math.min(1.15, Number((zoom + 0.05).toFixed(2))))}
              className="w-5 h-5 rounded bg-[#F5F6F7] hover:bg-[#EBEDF0] flex items-center justify-center text-[#646A73] cursor-pointer"
              title="放大 5%"
            >
              <Plus className="w-3 h-3" />
            </button>
          </div>
        </div>
        <div className="flex items-center gap-1">
          {ZOOM_PRESETS.map((pct) => {
            const active = Math.abs(zoomPct - pct) <= 1;
            return (
              <button
                key={pct}
                type="button"
                onClick={() => onChangeZoom(pct / 100)}
                className={`flex-1 h-[23px] rounded-[4px] text-[10.5px] transition-colors cursor-pointer ${
                  active
                    ? "bg-[#E8F0FE] text-[#3370FF] font-medium"
                    : "bg-[#F5F6F7] text-[#646A73] hover:bg-[#EBEDF0]"
                }`}
              >
                {pct}%
              </button>
            );
          })}
        </div>
        <div className="mt-1 text-[10px] text-[#8F959E]">
          拖住窗口左上角/右下角蓝标可实时等比斜拉
        </div>
      </div>

      <div className="my-2 border-t border-[#EEF0F3]" />

      {/* Window Layer Modes */}
      <div className="px-3 pb-1 text-[10.5px] font-medium text-[#8F959E]">窗口层级</div>
      <div className="px-2 flex flex-col gap-0.5">
        {modes.map((m) => {
          const Icon = m.icon;
          const active = windowMode === m.id;
          return (
            <button
              key={m.id}
              type="button"
              onClick={() => onChangeWindowMode(m.id)}
              className={`w-full flex items-start gap-2 px-2 py-1 rounded-[6px] text-left transition-colors cursor-pointer ${
                active ? "bg-[#E8F0FE] text-[#3370FF]" : "hover:bg-[#F2F3F5]"
              }`}
            >
              <Icon className="w-3.5 h-3.5 mt-[2px] shrink-0" />
              <div className="flex-1 min-w-0">
                <div className="font-medium leading-[16px]">{m.label}</div>
                <div
                  className={`text-[10px] leading-[13px] ${
                    active ? "text-[#3370FF]/80" : "text-[#8F959E]"
                  }`}
                >
                  {m.hint}
                </div>
              </div>
              {active && <Check className="w-3.5 h-3.5 mt-[2px] shrink-0" />}
            </button>
          );
        })}
      </div>

      <div className="my-2 border-t border-[#EEF0F3]" />

      {/* Overall Opacity */}
      <div className="px-3">
        <div className="flex items-center justify-between mb-1">
          <span className="text-[10.5px] font-medium text-[#8F959E]">整体不透明度</span>
          <span className="text-[10.5px] text-[#646A73]">{opacityPct}%</span>
        </div>
        <div className="flex items-center gap-1">
          {OPACITY_PRESETS.map((pct) => {
            const active = opacityPct === pct;
            return (
              <button
                key={pct}
                type="button"
                onClick={() => onChangeOpacity(pct)}
                className={`flex-1 h-[22px] rounded-[4px] text-[10.5px] transition-colors cursor-pointer ${
                  active
                    ? "bg-[#E8F0FE] text-[#3370FF] font-medium"
                    : "bg-[#F5F6F7] text-[#646A73] hover:bg-[#EBEDF0]"
                }`}
              >
                {pct}%
              </button>
            );
          })}
        </div>
      </div>

      {/* Optional AI Quick-Add settings entry & Clear local cache */}
      <div className="my-2 border-t border-[#EEF0F3]" />
      <div className="px-2 space-y-0.5">
        <button
          type="button"
          onClick={() => {
            onClose();
            onOpenAiSettings();
          }}
          className="w-full flex items-center justify-between px-2 py-1.5 rounded-[6px] hover:bg-[#F2F3F5] transition-colors cursor-pointer"
        >
          <span className="inline-flex items-center gap-1.5 text-[12px] text-[#1F2329]">
            <Sparkles className={`w-3.5 h-3.5 ${aiEnabled ? "text-[#3370FF]" : "text-[#8F959E]"}`} />
            <span>自然语言快录（可选）</span>
          </span>
          <span
            className={`text-[10.5px] px-1.5 py-[1px] rounded-[4px] ${
              aiEnabled ? "bg-[#E8F0FE] text-[#3370FF] font-medium" : "text-[#8F959E]"
            }`}
          >
            {aiEnabled ? "已开启" : "未开启"}
          </span>
        </button>

        <button
          type="button"
          onClick={() => {
            onClearCache();
            onClose();
          }}
          className="w-full flex items-center gap-1.5 px-2 py-1.5 rounded-[6px] text-[12px] text-[#646A73] hover:bg-[#F2F3F5] hover:text-[#1F2329] transition-colors cursor-pointer"
          title="清除本机缓存的日程数据（切换飞书账号或公共电脑使用后推荐）"
        >
          <Trash2 className="w-3.5 h-3.5 text-[#8F959E]" />
          <span>清除本机日程缓存</span>
        </button>
      </div>

      {/* Footer Actions */}
      <div className="mt-2 pt-1.5 px-2 border-t border-[#EEF0F3] flex items-center justify-between">
        <div className="flex items-center gap-0.5">
          <button
            type="button"
            onClick={() => {
              onHideToTray();
              onClose();
            }}
            className="inline-flex items-center gap-1 px-2 py-1 rounded-[5px] text-[11px] text-[#646A73] hover:bg-[#F2F3F5] hover:text-[#1F2329] cursor-pointer"
          >
            <EyeOff className="w-3 h-3" />
            <span>藏到托盘</span>
          </button>
          <button
            type="button"
            onClick={() => {
              onClose();
              onQuit();
            }}
            className="inline-flex items-center gap-1 px-2 py-1 rounded-[5px] text-[11px] text-[#646A73] hover:bg-[#FDECEB] hover:text-[#D83931] cursor-pointer"
          >
            <Power className="w-3 h-3" />
            <span>退出</span>
          </button>
        </div>

        <div className="flex items-center gap-1 pr-1 text-[10px] text-[#8F959E]">
          <span>{cliStatus?.available ? "已连飞书" : "未连接"}</span>
          <span
            className={`w-1.5 h-1.5 rounded-full ${
              cliStatus?.available ? "bg-[#2EA121]" : "bg-[#F54A45]"
            }`}
          />
        </div>
      </div>
    </div>
  );
}
