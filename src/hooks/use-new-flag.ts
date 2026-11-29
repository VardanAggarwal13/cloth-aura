"use client";

import { useSearchParams } from "next/navigation";

/** True when the page was opened as `?new=1`, e.g. from a dashboard quick action: open the create form straight away. */
export function useNewFlag() {
  return useSearchParams().get("new") === "1";
}
