import { useCallback, useEffect, useRef, useState } from "react";
import {
  beginProportionalResize,
  endProportionalResize,
  startWindowResizeDragging,
  stepProportionalResize,
  type ResizeDirection,
} from "../lib/tauri";

interface WindowResizeHandlesProps {
  zoom: number;
  onZoomUpdate: (nextZoom: number) => void;
  showCornerGrips: boolean;
}

/**
 * Provides full native 8-direction frameless resizing:
 * - Dragging Top / Bottom / Left / Right / NE / SW edges freely resizes width & height independently.
 * - Dragging the dedicated Top-Left or Bottom-Right proportional scale grip locks aspect ratio
 *   and smoothly zooms inner calendar content in lockstep (60% ~ 115%).
 *   (Holding Alt while dragging those corners falls back to free corner resize.)
 */
export function WindowResizeHandles({
  zoom,
  onZoomUpdate,
  showCornerGrips,
}: WindowResizeHandlesProps) {
  const [draggingZoomPct, setDraggingZoomPct] = useState<number | null>(null);
  const draggingRef = useRef(false);
  const rafRef = useRef<number | null>(null);
  const zoomRef = useRef(zoom);
  zoomRef.current = zoom;

  const stopPropDrag = useCallback(() => {
    if (!draggingRef.current) return;
    draggingRef.current = false;
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    setDraggingZoomPct(null);
    endProportionalResize().catch(() => {});
  }, []);

  useEffect(() => {
    const onPointerMove = () => {
      if (!draggingRef.current) return;
      if (rafRef.current !== null) return;
      rafRef.current = requestAnimationFrame(async () => {
        rafRef.current = null;
        if (!draggingRef.current) return;
        try {
          const nextZoom = await stepProportionalResize();
          onZoomUpdate(nextZoom);
          setDraggingZoomPct(Math.round(nextZoom * 100));
        } catch {
          // ignore transient Win32 errors
        }
      });
    };

    const onPointerUp = () => stopPropDrag();

    window.addEventListener("pointermove", onPointerMove);
    window.addEventListener("pointerup", onPointerUp);
    window.addEventListener("blur", onPointerUp);
    return () => {
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerup", onPointerUp);
      window.removeEventListener("blur", onPointerUp);
    };
  }, [onZoomUpdate, stopPropDrag]);

  const handleFreeResize = (dir: ResizeDirection) => (e: React.MouseEvent) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    startWindowResizeDragging(dir).catch(() => {});
  };

  const handleProportionalCornerDown =
    (corner: "nw" | "se", freeDir: ResizeDirection) =>
    async (e: React.PointerEvent<HTMLDivElement>) => {
      if (e.button !== 0) return;
      e.preventDefault();
      e.stopPropagation();

      // Holding Alt lets power users free-resize even from the proportional grip
      if (e.altKey) {
        startWindowResizeDragging(freeDir).catch(() => {});
        return;
      }

      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        // ignore if pointer capture not supported
      }

      try {
        await beginProportionalResize(corner, zoomRef.current);
        draggingRef.current = true;
        setDraggingZoomPct(Math.round(zoomRef.current * 100));
      } catch {
        // Fallback to native free corner resize
        startWindowResizeDragging(freeDir).catch(() => {});
      }
    };

  return (
    <>
      {/* 4 invisible edge hit zones for free width/height resizing */}
      <div
        onMouseDown={handleFreeResize("North")}
        className="fixed top-0 left-[18px] right-[18px] h-[5px] z-40 cursor-ns-resize"
        title="上下拉动调整高度"
      />
      <div
        onMouseDown={handleFreeResize("South")}
        className="fixed bottom-0 left-[18px] right-[18px] h-[5px] z-40 cursor-ns-resize"
        title="上下拉动调整高度"
      />
      <div
        onMouseDown={handleFreeResize("West")}
        className="fixed left-0 top-[18px] bottom-[18px] w-[5px] z-40 cursor-ew-resize"
        title="左右拉动调整宽度"
      />
      <div
        onMouseDown={handleFreeResize("East")}
        className="fixed right-0 top-[18px] bottom-[18px] w-[5px] z-40 cursor-ew-resize"
        title="左右拉动调整宽度"
      />

      {/* Top-Right & Bottom-Left free diagonal resize corners */}
      <div
        onMouseDown={handleFreeResize("NorthEast")}
        className="fixed top-0 right-0 w-[14px] h-[14px] z-40 cursor-nesw-resize"
        title="自由对角缩放窗口宽高"
      />
      <div
        onMouseDown={handleFreeResize("SouthWest")}
        className="fixed bottom-0 left-0 w-[14px] h-[14px] z-40 cursor-nesw-resize"
        title="自由对角缩放窗口宽高"
      />

      {/* Top-Left dedicated proportional scale grip (locks aspect ratio + scales inner content) */}
      <div
        onPointerDown={handleProportionalCornerDown("nw", "NorthWest")}
        className="fixed top-0 left-0 w-[18px] h-[18px] z-50 cursor-nwse-resize flex items-start justify-start p-[4px] group"
        title="按住斜拉：等比例缩放窗口与内容（60%~115%）；按住 Alt 键自由拉宽高"
      >
        <span
          className={`w-[9px] h-[9px] border-l-[2px] border-t-[2px] rounded-tl-[3px] transition-opacity duration-150 ${
            showCornerGrips || draggingZoomPct !== null
              ? "opacity-75 group-hover:opacity-100 border-[#3370FF]"
              : "opacity-0 border-[#3370FF]"
          }`}
        />
      </div>

      {/* Bottom-Right dedicated proportional scale grip */}
      <div
        onPointerDown={handleProportionalCornerDown("se", "SouthEast")}
        className="fixed bottom-0 right-0 w-[18px] h-[18px] z-50 cursor-nwse-resize flex items-end justify-end p-[4px] group"
        title="按住斜拉：等比例缩放窗口与内容（60%~115%）；按住 Alt 键自由拉宽高"
      >
        <span
          className={`w-[9px] h-[9px] border-r-[2px] border-b-[2px] rounded-br-[3px] transition-opacity duration-150 ${
            showCornerGrips || draggingZoomPct !== null
              ? "opacity-75 group-hover:opacity-100 border-[#3370FF]"
              : "opacity-0 border-[#3370FF]"
          }`}
        />
      </div>

      {/* Floating live zoom percentage pill while scaling */}
      {draggingZoomPct !== null && (
        <div className="fixed inset-0 z-50 pointer-events-none flex items-center justify-center">
          <div className="px-3 py-1 rounded-full bg-[#1F2329]/80 text-white text-[12.5px] font-medium shadow-lg backdrop-blur-sm">
            等比缩放 {draggingZoomPct}%
          </div>
        </div>
      )}
    </>
  );
}
