"use client";

import { useSearchParams } from "next/navigation";
import { useState, type ComponentProps } from "react";
import { Tabs } from "@/components/ui/tabs";
import { writeUrlParams } from "@/lib/nav/url-state";

/** Tabs whose active tab lives in the URL (?tab=orders): Back, refresh and shared links all land on the same tab. */
export function UrlTabs({ defaultValue, param = "tab", onValueChange, ...props }: Omit<ComponentProps<typeof Tabs>, "value"> & { defaultValue: string; param?: string }) {
  const initial = useSearchParams().get(param) ?? defaultValue;
  const [value, setValue] = useState<string>(initial);
  return (
    <Tabs
      {...props}
      value={value}
      onValueChange={(v, ...rest) => {
        const next = String(v);
        setValue(next);
        writeUrlParams({ [param]: next === defaultValue ? undefined : next });
        (onValueChange as ((v: unknown, ...r: unknown[]) => void) | undefined)?.(v, ...rest);
      }}
    />
  );
}
