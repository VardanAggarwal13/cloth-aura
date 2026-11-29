/** Shared by the employee page and the admin pages. Everything is shown in Indian Standard Time. */
const TZ = "Asia/Kolkata";

export interface AttendanceRecord {
  _id: string;
  employeeId?: string;
  date: string; // YYYY-MM-DD (IST)
  checkInAt: string;
  checkOutAt: string | null;
  workedMinutes: number | null;
  source: "self" | "admin";
  correctionReason: string | null;
  checkInGeo?: Geo | null;
  checkOutGeo?: Geo | null;
}

/** Where a check-in / check-out was marked, as the employee's browser reported it. */
export interface Geo {
  status: "captured" | "denied" | "unavailable" | "timeout" | "unsupported";
  lat?: number;
  lng?: number;
  accuracyM?: number;
  /** Street address looked up from the coordinates, when available. */
  address?: string;
}

export const geoLink = (g: Geo | null | undefined) => (g?.status === "captured" && g.lat != null && g.lng != null ? `https://www.google.com/maps?q=${g.lat},${g.lng}` : null);
export const geoWhy: Record<string, string> = {
  captured: "Location recorded",
  denied: "Location permission was refused",
  unavailable: "Location was not available",
  timeout: "Location timed out",
  unsupported: "This browser cannot share location",
};

export const fmtTime = (iso: string | null | undefined) =>
  iso ? new Intl.DateTimeFormat("en-IN", { hour: "numeric", minute: "2-digit", hour12: true, timeZone: TZ }).format(new Date(iso)) : "—";

/** 485 -> "8h 05m" */
export const fmtDuration = (minutes: number | null | undefined) => {
  if (minutes == null) return "—";
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return h ? `${h}h ${String(m).padStart(2, "0")}m` : `${m}m`;
};

/** "2026-11-03" -> "Mon, 3 Nov" (a date key has no time, so format it as UTC to avoid any zone shift) */
export const fmtDay = (date: string) => new Intl.DateTimeFormat("en-IN", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" }).format(new Date(`${date}T00:00:00Z`));

export const todayIst = () => new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());

/** ISO instant -> "HH:mm" in IST, for <input type="time"> */
export const toIstTime = (iso: string | null | undefined) =>
  iso ? new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: TZ }).format(new Date(iso)) : "";

/** date key + "HH:mm" (IST) -> ISO instant. */
export const istToIso = (date: string, time: string) => new Date(`${date}T${time}:00+05:30`).toISOString();

export const monthLabel = (month: string) => new Intl.DateTimeFormat("en-IN", { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${month}-01T00:00:00Z`));
