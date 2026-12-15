import {
  AlignLeft,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  ExternalLink,
  HelpCircle,
  MapPin,
  Repeat,
  User,
  Video,
  X,
  XCircle,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { getPaletteForFeishuColor } from "../lib/colors";
import { formatEventDetailTime } from "../lib/dateUtils";
import { openExternalUrl } from "../lib/tauri";
import type { SelectedEventState } from "../types/calendar";

interface EventDetailPopoverProps {
  selected: SelectedEventState | null;
  onClose: (fromOutsidePointer?: boolean) => void;
  isCompactViewport?: boolean;
}

const RSVP_META: Record<
  string,
  { label: string; color: string; bg: string; icon: typeof CheckCircle2 }
> = {
  accept: {
    label: "已接受",
    color: "#2EA121",
    bg: "#E3F6EC",
    icon: CheckCircle2,
  },
  needs_action: {
    label: "待确认",
    color: "#3370FF",
    bg: "#E8F0FE",
    icon: Clock,
  },
  tentative: {
    label: "待定",
    color: "#D46B08",
    bg: "#FFF1E0",
    icon: HelpCircle,
  },
  decline: {
    label: "已拒绝",
    color: "#646A73",
    bg: "#F2F3F5",
    icon: XCircle,
  },
};

const URL_REGEX = /(https?:\/\/[^\s)）>\]"']+)/g;

export function EventDetailPopover({
  selected,
  onClose,
  isCompactViewport = false,
}: EventDetailPopoverProps) {
  const cardRef = useRef<HTMLDivElement>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    setCopied(false);
  }, [selected?.event.uid]);

  useEffect(() => {
    if (!selected) return;
    const handleMouseDown = (e: MouseEvent) => {
      if (cardRef.current && !cardRef.current.contains(e.target as Node)) {
        onClose(true);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose(false);
    };
    document.addEventListener("mousedown", handleMouseDown, true);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handleMouseDown, true);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [selected, onClose]);

  const isTinyCard = window.innerHeight < 280;

  const positionStyle = useMemo(() => {
    if (!selected) return undefined;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const margin = 10;

    // For 4x2 horizontal card (height ~196px), fill cleanly as an inline overlay so nothing clips
    if (vh < 280) {
      return {
        left: 6,
        top: 6,
        width: vw - 12,
        maxHeight: vh - 12,
      };
    }

    if (isCompactViewport || vw < 460) {
      const width = Math.min(312, vw - margin * 2);
      return {
        left: Math.round((vw - width) / 2),
        top: Math.max(12, Math.min(selected.anchorRect.top, vh - 260)),
        width,
        maxHeight: vh - 24,
      };
    }

    const cardWidth = 340;
    const estimatedHeight = 290;
    const { anchorRect } = selected;

    let left = anchorRect.right + 10;
    if (left + cardWidth > vw - margin) {
      left = anchorRect.left - cardWidth - 10;
    }
    if (left < margin) {
      left = Math.max(margin, vw - cardWidth - margin);
    }

    let top = anchorRect.top - 8;
    if (top + estimatedHeight > vh - margin) {
      top = Math.max(margin + 40, vh - estimatedHeight - margin);
    }
    if (top < margin + 40) {
      top = margin + 40;
    }

    return { left, top, width: cardWidth, maxHeight: vh - 56 };
  }, [selected, isCompactViewport]);

  if (!selected || !positionStyle) return null;

  const { event } = selected;
  const palette = getPaletteForFeishuColor(event.resolvedColor);
  const rsvp = RSVP_META[event.self_rsvp_status] || null;
  const RsvpIcon = rsvp?.icon;
  const meetingUrl = event.hasMeeting ? event.vchat?.meeting_url || "" : "";
  const locationText = [event.location?.name, event.location?.address]
    .filter((s) => s && s.trim())
    .join(" · ");
  const hasDescription = Boolean(event.description && event.description.trim());

  const handleCopyMeeting = async () => {
    if (!meetingUrl) return;
    try {
      await navigator.clipboard.writeText(meetingUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // ignore
    }
  };

  const renderDescriptionWithLinks = (text: string) => {
    const parts = text.split(URL_REGEX);
    return parts.map((part, i) => {
      if (URL_REGEX.test(part)) {
        URL_REGEX.lastIndex = 0;
        return (
          <button
            key={i}
            type="button"
            onClick={() => openExternalUrl(part)}
            className="text-[#3370FF] hover:underline break-all text-left cursor-pointer"
          >
            {part}
          </button>
        );
      }
      return <span key={i}>{part}</span>;
    });
  };

  return (
    <div
      ref={cardRef}
      style={{
        left: `${positionStyle.left}px`,
        top: `${positionStyle.top}px`,
        width: `${positionStyle.width}px`,
        maxHeight: `${positionStyle.maxHeight}px`,
      }}
      className="fixed z-50 rounded-[10px] bg-white/98 backdrop-blur-md border border-[#DEE0E3] shadow-[0_10px_30px_rgba(31,35,41,0.16)] overflow-hidden flex flex-col"
    >
      {/* Top Action Icons */}
      <div className="px-3 pt-2 pb-0.5 flex items-center justify-end gap-1 shrink-0">
        {event.app_link && (
          <button
            type="button"
            onClick={() => {
              if (event.app_link) openExternalUrl(event.app_link);
              onClose(false);
            }}
            className="h-[25px] px-2 rounded-[5px] flex items-center gap-1 text-[12px] text-[#646A73] hover:bg-[#F2F3F5] hover:text-[#3370FF] transition-colors cursor-pointer"
            title="直接唤起飞书客户端查看或编辑"
          >
            <ExternalLink className="w-[13px] h-[13px]" />
            <span>在飞书打开</span>
          </button>
        )}
        <button
          type="button"
          onClick={() => onClose(false)}
          className="w-[25px] h-[25px] rounded-[5px] flex items-center justify-center text-[#646A73] hover:bg-[#F2F3F5] hover:text-[#1F2329] transition-colors cursor-pointer"
          title="关闭"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Main Content */}
      <div
        className={`px-4 ${
          isTinyCard ? "pb-2.5 gap-2" : "pb-3.5 gap-3"
        } pt-0.5 overflow-y-auto feishu-scroll flex flex-col`}
      >
        <div className="flex items-start gap-2.5">
          <span
            className="w-[11px] h-[11px] rounded-[3px] mt-[5px] shrink-0"
            style={{ backgroundColor: palette.bar }}
          />
          <div className="min-w-0 flex-1">
            <h3 className="text-[15px] font-semibold text-[#1F2329] leading-[21px] break-words">
              {event.summary}
            </h3>
            <div className="mt-0.5 flex items-center flex-wrap gap-x-2 gap-y-0.5 text-[12px] text-[#646A73] leading-[17px]">
              <span>{formatEventDetailTime(event)}</span>
              {event.recurring_event_id && (
                <span className="inline-flex items-center gap-0.5 text-[11px] text-[#8F959E]">
                  <Repeat className="w-3 h-3" />
                  <span>重复</span>
                </span>
              )}
            </div>
          </div>
        </div>

        {/* Join Video Meeting CTA (ONLY when vchat.meeting_url exists) */}
        {meetingUrl && (
          <div className="pl-[21px] flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => openExternalUrl(meetingUrl)}
              className="h-[30px] px-3 rounded-[6px] bg-[#3370FF] hover:bg-[#245BDB] active:bg-[#1456F0] text-white text-[12.5px] font-medium inline-flex items-center gap-1.5 transition-colors cursor-pointer"
            >
              <Video className="w-[13.5px] h-[13.5px]" />
              <span>加入视频会议</span>
            </button>
            <button
              type="button"
              onClick={handleCopyMeeting}
              className="h-[30px] px-2.5 rounded-[6px] border border-[#DEE0E3] bg-white hover:bg-[#F2F3F5] text-[#646A73] text-[12px] inline-flex items-center gap-1 transition-colors cursor-pointer"
              title="复制会议链接"
            >
              {copied ? (
                <>
                  <Check className="w-3.5 h-3.5 text-[#2EA121]" />
                  <span className="text-[#2EA121]">已复制</span>
                </>
              ) : (
                <Copy className="w-3.5 h-3.5" />
              )}
            </button>
          </div>
        )}

        {/* Metadata Rows */}
        <div className="flex flex-col gap-1.5 text-[12px] text-[#1F2329]">
          {locationText && (
            <div className="flex items-start gap-2.5">
              <MapPin className="w-[13.5px] h-[13.5px] text-[#8F959E] mt-[2px] shrink-0" />
              <span className="text-[#1F2329] leading-[17px] break-words">
                {locationText}
              </span>
            </div>
          )}

          {event.event_organizer?.display_name && (
            <div className="flex items-center gap-2.5">
              <User className="w-[13.5px] h-[13.5px] text-[#8F959E] shrink-0" />
              <span className="text-[#646A73]">
                组织者：
                <span className="text-[#1F2329]">{event.event_organizer.display_name}</span>
              </span>
            </div>
          )}

          {rsvp && RsvpIcon && (
            <div className="flex items-center gap-2.5">
              <RsvpIcon
                className="w-[13.5px] h-[13.5px] shrink-0"
                style={{ color: rsvp.color }}
              />
              <span
                className="inline-flex items-center px-1.5 py-[1px] rounded-[4px] text-[11px] font-medium"
                style={{ backgroundColor: rsvp.bg, color: rsvp.color }}
              >
                {rsvp.label}
              </span>
            </div>
          )}

          {hasDescription && (
            <div className="flex items-start gap-2.5 pt-0.5">
              <AlignLeft className="w-[13.5px] h-[13.5px] text-[#8F959E] mt-[2px] shrink-0" />
              <div className="text-[12px] text-[#646A73] leading-[18px] whitespace-pre-wrap break-words max-h-[120px] overflow-y-auto feishu-scroll pr-1 flex-1">
                {renderDescriptionWithLinks(event.description.trim())}
              </div>
            </div>
          )}
        </div>
      </div>

      {!isTinyCard && event.app_link && (
        <div className="px-4 py-1.5 bg-[#F8F9FA] border-t border-[#EEF0F3] text-[10.5px] text-[#8F959E] shrink-0">
          双击日程块可直接唤起飞书客户端编辑
        </div>
      )}
    </div>
  );
}
