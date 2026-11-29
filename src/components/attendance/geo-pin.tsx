import { MapPin, MapPinOff } from "lucide-react";
import { geoLink, geoWhy, type Geo } from "@/components/attendance/format";
import { cn } from "@/lib/utils";

/** One tidy line for tables: an In/Out tag, the address cut to one line (full text on hover), and the accuracy. */
export function GeoLine({ geo, label, tone }: { geo: Geo | null | undefined; label: "In" | "Out"; tone: "in" | "out" }) {
  const href = geoLink(geo);
  const tag = cn("w-9 shrink-0 rounded-md py-0.5 text-center text-[10px] font-bold uppercase tracking-wide", tone === "in" ? "bg-emerald-100 text-emerald-800" : "bg-sky-100 text-sky-800");
  if (!href)
    return (
      <div className="flex items-center gap-2 text-xs text-amber-700" title={geo ? geoWhy[geo.status] : "No location was recorded"}>
        <span className={tag}>{label}</span><MapPinOff className="size-3.5 shrink-0" /><span>No location</span>
      </div>
    );
  return (
    <a href={href} target="_blank" rel="noopener noreferrer" title={`${geo?.address ?? "Location recorded"}${geo?.accuracyM != null ? ` (accurate to about ${geo.accuracyM} m)` : ""}. Opens Google Maps.`}
      className="group flex min-w-0 items-center gap-2 text-xs">
      <span className={tag}>{label}</span>
      <MapPin className="size-3.5 shrink-0 text-emerald-600" />
      <span className="min-w-0 flex-1 truncate font-medium group-hover:text-primary group-hover:underline">{geo?.address ?? "View on map"}</span>
      {geo?.accuracyM != null && <span className="shrink-0 tabular-nums text-muted-foreground">±{geo.accuracyM} m</span>}
    </a>
  );
}

/** A small "where was this marked" chip: opens the spot in Google Maps, or says why there is no location. */
export function GeoPin({ geo, label, className }: { geo: Geo | null | undefined; label?: string; className?: string }) {
  const href = geoLink(geo);
  if (href)
    return (
      <a href={href} target="_blank" rel="noopener noreferrer" title={`${geo?.address ? `${geo.address}. ` : ""}${geoWhy.captured}${geo?.accuracyM != null ? `, accurate to about ${geo.accuracyM} m` : ""}. Opens Google Maps.`}
        className={cn("inline-flex max-w-full items-start gap-1 rounded-2xl bg-emerald-50 px-2 py-0.5 text-xs font-medium text-emerald-700 hover:underline dark:bg-emerald-950/40 dark:text-emerald-300", className)}>
        <MapPin className="mt-0.5 size-3 shrink-0" />
        <span className="min-w-0 break-words">{label ? `${label}: ` : ""}{geo?.address ?? "Location"}{geo?.accuracyM != null && <span className="ml-1 font-normal opacity-70">±{geo.accuracyM} m</span>}</span>
      </a>
    );
  return (
    <span title={geo ? geoWhy[geo.status] : "No location was recorded"} className={cn("inline-flex items-center gap-1 rounded-full bg-amber-50 px-2 py-0.5 text-xs font-medium text-amber-700 dark:bg-amber-950/40 dark:text-amber-300", className)}>
      <MapPinOff className="size-3" /> {label ? `${label}: ` : ""}No location
    </span>
  );
}
