"use client";

import { useState } from "react";
import { CalendarClock, Clock } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { PageHeader } from "@/components/common/page-header";
import { StatCard } from "@/components/common/stat-card";
import { useMe } from "@/components/common/session-provider";
import { CheckInCard, type MyAttendance } from "@/components/attendance/check-in-card";
import { fmtDay, fmtDuration, fmtTime, monthLabel, todayIst } from "@/components/attendance/format";
import { GeoPin } from "@/components/attendance/geo-pin";
import { useFetch } from "@/hooks/use-fetch";

export default function MyAttendancePage() {
  const { user } = useMe();
  const [month, setMonth] = useState(todayIst().slice(0, 7));
  const { data, loading, error, refetch } = useFetch<MyAttendance>(`/attendance/me?month=${month}`);

  if (!user.attendanceRequired || (data && !data.required))
    return (
      <>
        <PageHeader title="My Attendance" />
        <p className="rounded-2xl border bg-card p-6 text-sm text-muted-foreground">Attendance is not enabled for your account. If you should be marking attendance, ask your administrator to switch it on.</p>
      </>
    );

  const days = data?.records.length ?? 0;
  const minutes = data?.records.reduce((n, r) => n + (r.workedMinutes ?? 0), 0) ?? 0;

  return (
    <>
      <PageHeader title="My Attendance" description="Check in when you start work and check out when you finish. Times are recorded by the server in Indian time." />
      {error && <p role="alert" className="mb-4 text-sm text-destructive">{error}</p>}

      <CheckInCard data={data} loading={loading} refetch={refetch} />

      <div className="mb-3 flex flex-wrap items-end justify-between gap-3">
        <h2 className="text-lg font-semibold">{monthLabel(month)}</h2>
        <label className="grid gap-1 text-xs font-medium text-muted-foreground">Month<Input type="month" value={month} max={todayIst().slice(0, 7)} onChange={(e) => e.target.value && setMonth(e.target.value)} className="w-44" /></label>
      </div>
      <div className="mb-4 grid grid-cols-2 gap-3 sm:gap-4">
        <StatCard title="Days present" value={days} icon={CalendarClock} />
        <StatCard title="Hours worked" value={fmtDuration(minutes)} icon={Clock} />
      </div>

      {loading && !data ? <Skeleton className="h-48 rounded-2xl" /> : (
        <ul className="divide-y overflow-hidden rounded-2xl border bg-card">
          {data?.records.length === 0 && <li className="p-8 text-center text-sm text-muted-foreground">No attendance recorded for this month.</li>}
          {data?.records.map((r) => (
            <li key={r._id} className="flex flex-wrap items-center justify-between gap-x-6 gap-y-1 px-4 py-3 text-sm">
              <span className="min-w-28 font-medium">{fmtDay(r.date)}</span>
              <span className="tabular-nums text-muted-foreground">{fmtTime(r.checkInAt)} → {r.checkOutAt ? fmtTime(r.checkOutAt) : <span className="text-amber-700">no check-out</span>}</span>
              <span className="flex flex-wrap items-center gap-2 tabular-nums">
                <GeoPin geo={r.checkInGeo} label="In" />
                {r.checkOutAt && <GeoPin geo={r.checkOutGeo} label="Out" />}
                {r.source === "admin" && <span className="rounded-full bg-muted px-2 py-0.5 text-xs text-muted-foreground" title={r.correctionReason ?? undefined}>Edited by admin</span>}
                <b className="min-w-14 text-right">{r.checkOutAt ? fmtDuration(r.workedMinutes) : "Open"}</b>
              </span>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
