import { ChevronDown, ChevronLeft, ChevronRight, ChevronUp } from "lucide-react";
import { useEffect, useState } from "react";
import {
  addMonths,
  getMonthGridDays,
  isSameDay,
  isSameMonth,
  startOfWeek,
  WEEKDAY_LABELS_SHORT,
} from "../lib/dateUtils";
import type { CalendarViewMode } from "../types/calendar";

interface MiniCalendarProps {
  selectedDate: Date;
  today: Date;
  viewMode: CalendarViewMode;
  onSelectDate: (date: Date) => void;
  compact?: boolean;
  /** Open directly in the 12-month grid when triggered from Month view title */
  initialPickerMode?: "days" | "months";
  /** When stepping months with < > in sidebar Month view, also sync main view immediately */
  syncMainOnMonthStep?: boolean;
}

const MONTHS = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11] as const;

export function MiniCalendar({
  selectedDate,
  today,
  viewMode,
  onSelectDate,
  compact = false,
  initialPickerMode = "days",
  syncMainOnMonthStep = false,
}: MiniCalendarProps) {
  const [displayMonth, setDisplayMonth] = useState<Date>(
    () => new Date(selectedDate.getFullYear(), selectedDate.getMonth(), 1)
  );
  const [pickerMode, setPickerMode] = useState<"days" | "months">(initialPickerMode);

  useEffect(() => {
    setDisplayMonth(new Date(selectedDate.getFullYear(), selectedDate.getMonth(), 1));
  }, [selectedDate]);

  const handleStep = (delta: -1 | 1) => {
    if (pickerMode === "months") {
      setDisplayMonth((m) => new Date(m.getFullYear() + delta, m.getMonth(), 1));
      return;
    }
    const next = addMonths(displayMonth, delta);
    setDisplayMonth(next);
    if (syncMainOnMonthStep && viewMode === "month") {
      onSelectDate(next);
    }
  };

  const handleSelectMonth = (monthIndex: number) => {
    const year = displayMonth.getFullYear();
    // Preserve day-of-month if valid (or jump to today if picking current month)
    const isCurrentMonth = year === today.getFullYear() && monthIndex === today.getMonth();
    const daysInTarget = new Date(year, monthIndex + 1, 0).getDate();
    const targetDay = isCurrentMonth
      ? today.getDate()
      : Math.min(selectedDate.getDate(), daysInTarget);
    const nextDate = new Date(year, monthIndex, targetDay, 0, 0, 0, 0);
    setDisplayMonth(new Date(year, monthIndex, 1));
    setPickerMode("days");
    onSelectDate(nextDate);
  };

  const days = getMonthGridDays(displayMonth, true);
  const selectedWeekStart = startOfWeek(selectedDate).getTime();

  const weeks: Date[][] = [];
  for (let i = 0; i < days.length; i += 7) {
    weeks.push(days.slice(i, i + 7));
  }

  return (
    <div className={compact ? "w-[228px] p-2.5" : "px-3 pt-2.5 pb-3"}>
      {/* Interactive Year/Month Header (1:1 Feishu `▾ 2026年12月`) */}
      <div className="flex items-center justify-between mb-2">
        <button
          type="button"
          onClick={() => setPickerMode((m) => (m === "days" ? "months" : "days"))}
          className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-[5px] text-[13px] font-semibold text-[#1F2329] hover:bg-black/[0.06] transition-colors cursor-pointer"
          title={pickerMode === "days" ? "点击切换月份 / 年份" : "返回日期网格"}
        >
          {pickerMode === "months" ? (
            <ChevronUp className="w-3.5 h-3.5 text-[#3370FF]" />
          ) : (
            <ChevronDown className="w-3.5 h-3.5 text-[#646A73]" />
          )}
          <span>
            {pickerMode === "months"
              ? `${displayMonth.getFullYear()}年`
              : `${displayMonth.getFullYear()}年${displayMonth.getMonth() + 1}月`}
          </span>
        </button>

        <div className="flex items-center gap-0.5">
          <button
            type="button"
            onClick={() => handleStep(-1)}
            className="w-6 h-6 rounded-[4px] flex items-center justify-center text-[#646A73] hover:bg-black/[0.06] transition-colors cursor-pointer"
            title={pickerMode === "months" ? "上一年" : "上个月"}
          >
            <ChevronLeft className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => handleStep(1)}
            className="w-6 h-6 rounded-[4px] flex items-center justify-center text-[#646A73] hover:bg-black/[0.06] transition-colors cursor-pointer"
            title={pickerMode === "months" ? "下一年" : "下个月"}
          >
            <ChevronRight className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {pickerMode === "months" ? (
        /* 3x4 Month Picker Grid (click any month to immediately sync calendar) */
        <div className="grid grid-cols-3 gap-1.5 py-1">
          {MONTHS.map((m) => {
            const isSelectedMonth =
              displayMonth.getFullYear() === selectedDate.getFullYear() &&
              m === selectedDate.getMonth();
            const isCurrentMonth =
              displayMonth.getFullYear() === today.getFullYear() && m === today.getMonth();

            let style = "text-[#1F2329] hover:bg-black/[0.06]";
            if (isSelectedMonth) {
              style = "bg-[#3370FF] text-white font-semibold";
            } else if (isCurrentMonth) {
              style = "bg-[#E8F0FE] text-[#3370FF] font-semibold";
            }

            return (
              <button
                key={m}
                type="button"
                onClick={() => handleSelectMonth(m)}
                className={`h-[32px] rounded-[6px] text-[12.5px] transition-colors cursor-pointer ${style}`}
              >
                {m + 1}月
              </button>
            );
          })}
        </div>
      ) : (
        <>
          {/* Weekday headers */}
          <div className="grid grid-cols-7 mb-1">
            {WEEKDAY_LABELS_SHORT.map((label) => (
              <div
                key={label}
                className="h-6 flex items-center justify-center text-[11px] text-[#8F959E]"
              >
                {label}
              </div>
            ))}
          </div>

          {/* 6 week rows */}
          <div className="flex flex-col gap-[2px]">
            {weeks.map((week, rowIdx) => {
              const isSelectedWeek =
                viewMode === "week" && startOfWeek(week[0]).getTime() === selectedWeekStart;

              return (
                <div
                  key={rowIdx}
                  className={`grid grid-cols-7 rounded-full transition-colors ${
                    isSelectedWeek ? "bg-black/[0.06]" : ""
                  }`}
                >
                  {week.map((day) => {
                    const inMonth = isSameMonth(day, displayMonth);
                    const isToday = isSameDay(day, today);
                    const isSelected = isSameDay(day, selectedDate);

                    let cellStyle = inMonth
                      ? "text-[#1F2329] hover:bg-black/[0.07]"
                      : "text-[#8F959E]/75 hover:bg-black/[0.05]";

                    if (isToday) {
                      if (isSelectedWeek) {
                        cellStyle =
                          "border border-[#3370FF] text-[#3370FF] bg-white font-semibold";
                      } else {
                        cellStyle = "bg-[#3370FF] text-white font-semibold";
                      }
                    } else if (isSelected && viewMode !== "week") {
                      cellStyle = "bg-[#E8F0FE] text-[#3370FF] font-medium";
                    }

                    return (
                      <button
                        key={day.toISOString()}
                        type="button"
                        onClick={() => onSelectDate(day)}
                        className="h-[26px] flex items-center justify-center cursor-pointer"
                      >
                        <span
                          className={`w-[22px] h-[22px] rounded-full flex items-center justify-center text-[11.5px] leading-none transition-colors ${cellStyle}`}
                        >
                          {day.getDate()}
                        </span>
                      </button>
                    );
                  })}
                </div>
              );
            })}
          </div>
        </>
      )}
    </div>
  );
}
