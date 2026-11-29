"use client";

import { useState, useSyncExternalStore } from "react";
import { Clock, Loader2, LogIn, LogOut, MapPin } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { fmtDuration, fmtTime, geoWhy, type AttendanceRecord } from "@/components/attendance/format";
import { GeoPin } from "@/components/attendance/geo-pin";
import { getLocation, type LocationPayload } from "@/components/attendance/get-location";
import { api } from "@/lib/api/client";

export interface MyAttendance { required: boolean; serverTime: string; today: AttendanceRecord | null; records: AttendanceRecord[] }

/** Ticks once a second for the live clock; the server render uses 0 so there is no hydration mismatch. */
const subscribe = (cb: () => void) => { const t = setInterval(cb, 1000); return () => clearInterval(t); };
const useNow = () => useSyncExternalStore(subscribe, () => Math.floor(Date.now() / 1000) * 1000, () => 0);

/** Live clock with the Check in / Check out button. Used on My Attendance and on the dashboard, so staff can mark attendance the moment they log in. */
export function CheckInCard({ data, loading, refetch }: { data: MyAttendance | null | undefined; loading: boolean; refetch: () => void }) {
  const [busy, setBusy] = useState(false);
  const [locating, setLocating] = useState(false);
  // The browser could not give a location: let the person try again, or carry on without one (it is recorded as "no location").
  const [noLocation, setNoLocation] = useState<{ kind: "check-in" | "check-out"; why: string } | null>(null);
  const now = useNow();

  /** Finds where the person is, then records the attendance with that place. */
  async function start(kind: "check-in" | "check-out") {
    setLocating(true);
    const where = await getLocation();
    setLocating(false);
    if ("location" in where) return mark(kind, where);
    setNoLocation({ kind, why: where.locationStatus });
  }

  async function mark(kind: "check-in" | "check-out", where?: LocationPayload) {
    setNoLocation(null);
    setBusy(true);
    try {
      await api("POST", `/attendance/${kind}`, where);
      toast.success(kind === "check-in" ? "You are checked in. Have a good day!" : "You are checked out. See you next time!");
      refetch();
      if (where && "location" in where) setTimeout(refetch, 3500); // the street address is looked up just after saving
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not record attendance");
      refetch();
    } finally {
      setBusy(false);
    }
  }

  const t = data?.today;
  const open = !!t && !t.checkOutAt;
  const done = !!t && !!t.checkOutAt;
  const elapsedMin = open && now ? Math.max(0, Math.round((now - new Date(t.checkInAt).getTime()) / 60_000)) : null;
  const clock = now ? new Intl.DateTimeFormat("en-IN", { hour: "numeric", minute: "2-digit", second: "2-digit", hour12: true, timeZone: "Asia/Kolkata" }).format(now) : "--:--";
  const dateLine = now ? new Intl.DateTimeFormat("en-IN", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "Asia/Kolkata" }).format(now) : " ";
  const working = busy || locating;

  return (
    <>
      <section className="mb-6 grid gap-5 rounded-2xl border bg-card p-5 shadow-[0_1px_3px_rgb(80_60_160/0.06)] sm:p-6 md:grid-cols-[1fr_auto] md:items-center">
        <div>
          <p className="text-sm text-muted-foreground">{dateLine}</p>
          <p className="mt-1 text-4xl font-semibold tabular-nums tracking-tight sm:text-5xl" aria-live="off">{clock}</p>
          <p className="mt-3 text-sm" role="status">
            {loading && !data ? "Loading…" : done ? <>Done for today. Worked <b>{fmtDuration(t.workedMinutes)}</b> ({fmtTime(t.checkInAt)} to {fmtTime(t.checkOutAt)}).</>
              : open ? <>Checked in at <b>{fmtTime(t.checkInAt)}</b>{elapsedMin != null && <> · {fmtDuration(elapsedMin)} so far</>}</>
              : "You have not checked in yet today."}
          </p>
          {(t?.checkInGeo || t?.checkOutGeo) && (
            <p className="mt-2 flex flex-wrap items-center gap-2">
              {t.checkInGeo && <GeoPin geo={t.checkInGeo} label="Check-in" />}
              {t.checkOutGeo && <GeoPin geo={t.checkOutGeo} label="Check-out" />}
            </p>
          )}
          {!t && <p className="mt-2 flex items-center gap-1.5 text-xs text-muted-foreground"><MapPin className="size-3.5" /> Your browser asks for your location once. Choose “Allow” (not “Allow this time”) and it will not ask again.</p>}
        </div>
        <div className="flex">
          {done ? (
            <Button size="lg" className="h-14 w-full px-8 text-base md:w-auto" disabled><Clock /> Attendance complete</Button>
          ) : open ? (
            <Button size="lg" variant="destructive" className="h-14 w-full px-8 text-base md:w-auto" onClick={() => start("check-out")} disabled={working}>{working ? <Loader2 className="animate-spin" /> : <LogOut />} {locating ? "Finding your location…" : "Check out"}</Button>
          ) : (
            <Button size="lg" className="h-14 w-full px-8 text-base md:w-auto" onClick={() => start("check-in")} disabled={working || (loading && !data)}>{working ? <Loader2 className="animate-spin" /> : <LogIn />} {locating ? "Finding your location…" : "Check in"}</Button>
          )}
        </div>
      </section>
      {noLocation && (
        <Dialog open onOpenChange={(o) => { if (!o) setNoLocation(null); }}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>We could not get your location</DialogTitle>
              <DialogDescription>{geoWhy[noLocation.why]}. Your {noLocation.kind} is saved with the place you mark it from, so your manager can see where you were.</DialogDescription>
            </DialogHeader>
            <ul className="list-disc space-y-1 pl-5 text-sm text-muted-foreground">
              <li>Allow location for this site in your browser (the padlock or tune icon next to the address).</li>
              <li>Switch on location / GPS on your phone or computer.</li>
              <li>The page must be opened over https.</li>
            </ul>
            <DialogFooter>
              <Button variant="outline" onClick={() => mark(noLocation.kind, { locationStatus: noLocation.why as "denied" | "unavailable" | "timeout" | "unsupported" })}>{noLocation.kind === "check-in" ? "Check in" : "Check out"} without location</Button>
              <Button onClick={() => { const k = noLocation.kind; setNoLocation(null); void start(k); }}>Try again</Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}
    </>
  );
}
