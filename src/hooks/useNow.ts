import { useEffect, useRef, useState } from "react";

/**
 * Live clock synced to minute boundaries with Windows Sleep/Wake detection.
 * Fires `onWake` whenever wall-clock jumps forward > 90s (e.g. laptop lid reopen).
 */
export function useNow(onWake?: () => void): Date {
  const [now, setNow] = useState<Date>(() => new Date());
  const onWakeRef = useRef(onWake);
  onWakeRef.current = onWake;

  useEffect(() => {
    let intervalId: ReturnType<typeof setInterval> | null = null;
    let lastTick = Date.now();

    const tick = () => {
      const current = Date.now();
      const elapsed = current - lastTick;
      lastTick = current;
      setNow(new Date(current));
      if (elapsed > 95_000) {
        onWakeRef.current?.();
      }
    };

    const msUntilNextMinute = 60_000 - (Date.now() % 60_000) + 50;
    const timeoutId = setTimeout(() => {
      tick();
      intervalId = setInterval(tick, 60_000);
    }, msUntilNextMinute);

    const handleVisibility = () => {
      if (document.visibilityState === "visible") {
        tick();
      }
    };

    document.addEventListener("visibilitychange", handleVisibility);

    return () => {
      clearTimeout(timeoutId);
      if (intervalId) clearInterval(intervalId);
      document.removeEventListener("visibilitychange", handleVisibility);
    };
  }, []);

  return now;
}
