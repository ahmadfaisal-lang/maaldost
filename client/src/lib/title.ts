import { useEffect } from "react";

/** Sets the browser tab title ("Orders · MaalDost"). */
export function useTitle(title?: string | null) {
  useEffect(() => {
    document.title = title ? `${title} · MaalDost` : "MaalDost";
  }, [title]);
}
