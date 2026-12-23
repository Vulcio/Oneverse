import { useEffect, useState } from "react";
import { useLive } from "../host";

/** The server's clock now, ticking four times a second: what the timers read. */
export function useServerNow(): number {
  const { offset } = useLive();
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const tick = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(tick);
  }, []);
  return now + (offset ?? 0);
}
