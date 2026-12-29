import { useEffect, useRef } from "react";

/** Runs `fn` every `ms` while `active`. The latest `fn` is used each time. */
export function usePoll(fn: () => void, active: boolean, ms = 5000) {
  const latest = useRef(fn);
  latest.current = fn;
  useEffect(() => {
    if (!active) return;
    const timer = setInterval(() => latest.current(), ms);
    return () => clearInterval(timer);
  }, [active, ms]);
}
