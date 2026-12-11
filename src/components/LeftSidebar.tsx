import { Check, ChevronDown, ChevronRight } from "lucide-react";
import { useState } from "react";
import { feishuIntToHex } from "../lib/colors";
import type {
  CalendarInfo,
  CalendarViewMode,
  SurfaceMaterial,
} from "../types/calendar";
import { MiniCalendar } from "./MiniCalendar";

interface LeftSidebarProps {
  selectedDate: Date;
  today: Date;
  viewMode: CalendarViewMode;
  onSelectDate: (date: Date) => void;
  calendars: CalendarInfo[];
  enabledCalendarIds: string[];
  onToggleCalendar: (calendarId: string) => void;
  surface: SurfaceMaterial;
}

export function LeftSidebar({
  selectedDate,
  today,
  viewMode,
  onSelectDate,
  calendars,
  enabledCalendarIds,
  onToggleCalendar,
  surface,
}: LeftSidebarProps) {
  const [managedOpen, setManagedOpen] = useState(true);
  const [subscribedOpen, setSubscribedOpen] = useState(true);

  const managed = calendars.filter(
    (c) =>
      c.role === "owner" ||
      c.role === "writer" ||
      (c.type === "primary" && c.role !== "reader")
  );
  const subscribed = calendars.filter((c) => !managed.includes(c));

  const sidebarBg =
    surface === "feishu_solid"
      ? "bg-[#F8F9FA] border-[#E5E6EB]"
      : surface === "acrylic"
        ? "bg-white/35 border-[#1F2329]/[0.09]"
        : "bg-white/15 border-[#1F2329]/[0.09]";

  const renderCalendarItem = (cal: CalendarInfo, isSubscribed: boolean) => {
    const checked = enabledCalendarIds.includes(cal.calendar_id);
    const colorHex = feishuIntToHex(cal.color);
    const isPrimaryMe = cal.type === "primary" && cal.role === "owner";
    const displayName = cal.summary_alias || cal.summary || "主日历";

    return (
      <button
        key={cal.calendar_id}
        type="button"
        onClick={() => onToggleCalendar(cal.calendar_id)}
        className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-[6px] hover:bg-black/[0.05] transition-colors text-left cursor-pointer group"
      >
        <span
          className="w-[15px] h-[15px] rounded-[3px] flex items-center justify-center shrink-0 transition-colors"
          style={{
            backgroundColor: checked ? colorHex : "transparent",
            border: `1.5px solid ${colorHex}`,
          }}
        >
          {checked && <Check className="w-[11px] h-[11px] text-white stroke-[3]" />}
        </span>
        <span className="text-[12.5px] text-[#1F2329] truncate flex-1">
          {displayName}
          {isPrimaryMe ? " (我)" : ""}
        </span>
        {isSubscribed && (
          <span className="text-[10px] px-1 py-[1px] rounded-[3px] bg-[#E8F0FE] text-[#3370FF] shrink-0 leading-tight">
            外部
          </span>
        )}
      </button>
    );
  };

  return (
    <aside
      className={`w-[216px] shrink-0 border-r flex flex-col overflow-y-auto feishu-scroll ${sidebarBg}`}
    >
      <MiniCalendar
        selectedDate={selectedDate}
        today={today}
        viewMode={viewMode}
        onSelectDate={onSelectDate}
        syncMainOnMonthStep={true}
      />

      <div className="mx-3 border-t border-[#1F2329]/[0.08]" />

      <div className="px-2 py-2.5 flex flex-col gap-2">
        <div>
          <button
            type="button"
            onClick={() => setManagedOpen((v) => !v)}
            className="w-full flex items-center gap-1 px-1.5 py-1 text-[12px] font-medium text-[#646A73] hover:text-[#1F2329] cursor-pointer"
          >
            {managedOpen ? (
              <ChevronDown className="w-3.5 h-3.5" />
            ) : (
              <ChevronRight className="w-3.5 h-3.5" />
            )}
            <span>我管理的</span>
          </button>
          {managedOpen && (
            <div className="mt-0.5 flex flex-col gap-0.5">
              {managed.length > 0 ? (
                managed.map((c) => renderCalendarItem(c, false))
              ) : (
                <div className="px-2.5 py-1.5 text-[12px] text-[#8F959E]">我的主日历</div>
              )}
            </div>
          )}
        </div>

        {subscribed.length > 0 && (
          <div>
            <button
              type="button"
              onClick={() => setSubscribedOpen((v) => !v)}
              className="w-full flex items-center gap-1 px-1.5 py-1 text-[12px] font-medium text-[#646A73] hover:text-[#1F2329] cursor-pointer"
            >
              {subscribedOpen ? (
                <ChevronDown className="w-3.5 h-3.5" />
              ) : (
                <ChevronRight className="w-3.5 h-3.5" />
              )}
              <span>我订阅的</span>
            </button>
            {subscribedOpen && (
              <div className="mt-0.5 flex flex-col gap-0.5">
                {subscribed.map((c) => renderCalendarItem(c, true))}
              </div>
            )}
          </div>
        )}
      </div>
    </aside>
  );
}
