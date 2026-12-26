import * as React from "react";

const MOBILE_BREAKPOINT = 768;
const isNarrow = () => window.innerWidth < MOBILE_BREAKPOINT;

/** Right from the first render, so a phone never starts the computer version. */
export function useIsMobile() {
  const [isMobile, setIsMobile] = React.useState(isNarrow);

  React.useEffect(() => {
    const mql = window.matchMedia(`(max-width: ${MOBILE_BREAKPOINT - 1}px)`);
    const onChange = () => setIsMobile(isNarrow());
    mql.addEventListener("change", onChange);
    onChange();
    return () => mql.removeEventListener("change", onChange);
  }, []);

  return isMobile;
}
