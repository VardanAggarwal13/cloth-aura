"use client";

import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useState } from "react";
import { Briefcase, Check, CalendarClock, CalendarPlus, FileText, Phone, Wallet } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { ActionDialog } from "@/components/common/action-dialog";
import { PageHeader } from "@/components/common/page-header";
import { PermissionGate } from "@/components/common/session-provider";
import { StatusBadge } from "@/components/common/status-badge";
import { useFetch } from "@/hooks/use-fetch";
import { api } from "@/lib/api/client";
import { formatDateTime, formatINR } from "@/lib/format";
import { canMoveEnquiry } from "@/modules/enquiries/enquiry.logic";
import type { EnquiryStatus } from "@/modules/enquiries/enquiry.model";
import { FollowUpDialog } from "../../follow-ups/follow-up-dialogs";
import { sourceLabel } from "@/config/lead-sources";

interface FollowUp { _id: string; scheduledAt: string; status: string; notes?: string; result?: string }
interface Enquiry {
  _id: string;
  enquiryNumber: string;
  status: EnquiryStatus;
  source: string;
  sourceDetail?: string;
  enquiryType: "B2B" | "B2C";
  customerId: string;
  customer?: { name: string; companyName?: string; customerCode: string; mobile: string };
  assignedToName?: string;
  requirements?: { description?: string; estimatedQuantity?: number; expectedBudget?: number };
  nextFollowUpAt?: string;
  lostReason?: string;
  createdAt: string;
  followUps: FollowUp[];
}

const STEPS: { value: EnquiryStatus; label: string }[] = [
  { value: "new", label: "New" }, { value: "contacted", label: "Contacted" }, { value: "interested", label: "Interested" },
  { value: "quotation_sent", label: "Quotation sent" }, { value: "converted", label: "Converted" },
];

const initials = (n?: string) => (n ?? "?").split(/s+/).filter(Boolean).slice(0, 2).map((w) => w[0]!.toUpperCase()).join("");

function Card({ title, icon, children, className = "" }: { title: string; icon?: React.ReactNode; children: React.ReactNode; className?: string }) {
  return (
    <section className={`rounded-3xl border bg-card p-5 shadow-[0_2px_12px_rgb(80_60_160/0.06)] ${className}`}>
      <h2 className="mb-4 flex items-center gap-2 text-sm font-semibold [&_svg]:size-4 [&_svg]:text-primary">{icon}{title}</h2>
      {children}
    </section>
  );
}

function Fact({ label, children }: { label: string; children: React.ReactNode }) {
  return <div className="min-w-0"><dt className="text-xs text-muted-foreground">{label}</dt><dd className="mt-0.5 truncate text-sm font-medium">{children || "—"}</dd></div>;
}

const NEXT: EnquiryStatus[] = ["contacted", "interested", "quotation_sent", "converted"];

export function EnquiryDetailPage({ initial }: { initial?: Enquiry }) {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const { data: e, loading, error, refetch } = useFetch<Enquiry>(`/enquiries/${id}`, { initial });
  const [fuOpen, setFuOpen] = useState(false);
  const [lostOpen, setLostOpen] = useState(false);

  if (error) return <p role="alert" className="text-sm text-destructive">{error}</p>;
  if (loading && !e) return <div className="grid gap-4"><Skeleton className="h-10 w-64" /><Skeleton className="h-48" /></div>;
  if (!e) return null;

  const closed = e.status === "converted" || e.status === "lost";
  const moves = NEXT.filter((s) => canMoveEnquiry(e.status, s) && s !== "converted");

  async function move(status: EnquiryStatus) {
    try {
      await api("POST", `/enquiries/${id}/change-status`, { status });
      toast.success("Status updated");
      refetch();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not change status");
    }
  }

  return (
    <>
      <PageHeader back={{ label: "Enquiries", href: "/enquiries" }}
        title={e.enquiryNumber}
        description={`${e.customer?.companyName || e.customer?.name} · ${e.customer?.customerCode}`}
        actions={
          <>
            <StatusBadge status={e.status} />
            {!closed && <Button variant="outline" onClick={() => setFuOpen(true)}><CalendarPlus /> Follow-up</Button>}
            <PermissionGate permission="quotations.quotation.create">
              {!closed && <Button onClick={() => router.push(`/quotations/new?customerId=${e.customerId}&enquiryId=${e._id}`)}><FileText /> Create quotation</Button>}
            </PermissionGate>
          </>
        }
      />

      {/* Where the enquiry is in the sales journey */}
      {e.status === "lost" ? (
        <div className="mb-5 rounded-2xl border border-red-200 bg-red-50 p-4 text-sm text-red-800 dark:border-red-900 dark:bg-red-950/30 dark:text-red-200">
          <b>Lost.</b> {e.lostReason ?? "No reason was recorded."}
        </div>
      ) : (
        <ol className="mb-5 grid grid-cols-5 gap-1 rounded-3xl border bg-card p-4 shadow-[0_2px_12px_rgb(80_60_160/0.06)] sm:gap-2" aria-label="Progress">
          {STEPS.map((st, i) => {
            const at = STEPS.findIndex((x) => x.value === e.status);
            const done = i < at || e.status === "converted";
            const current = i === at && e.status !== "converted";
            return (
              <li key={st.value} className="grid justify-items-center gap-1.5 text-center">
                <span className={`grid size-8 place-items-center rounded-full text-xs font-semibold ${done ? "bg-primary text-primary-foreground" : current ? "bg-primary/15 text-primary ring-2 ring-primary" : "bg-muted text-muted-foreground"}`}>
                  {done ? <Check className="size-4" /> : i + 1}
                </span>
                <span className={`text-[11px] leading-tight sm:text-xs ${current ? "font-semibold text-foreground" : "text-muted-foreground"}`}>{st.label}</span>
              </li>
            );
          })}
        </ol>
      )}

      <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
        <div className="grid grid-cols-1 gap-5">
          <Card title="Customer" icon={<Briefcase />}>
            <div className="flex items-center gap-4">
              <span className="grid size-12 shrink-0 place-items-center rounded-2xl bg-primary/10 text-base font-semibold text-primary">{initials(e.customer?.companyName || e.customer?.name)}</span>
              <div className="min-w-0 flex-1">
                <Link href={`/customers/${e.customerId}`} className="block truncate text-base font-semibold hover:text-primary hover:underline">{e.customer?.companyName || e.customer?.name}</Link>
                <p className="truncate text-sm text-muted-foreground">{e.customer?.customerCode} · <StatusBadge status={e.enquiryType} /></p>
              </div>
              {e.customer?.mobile && <a href={`tel:${e.customer.mobile}`} className="inline-flex h-9 items-center gap-2 rounded-xl border px-3 text-sm font-medium hover:bg-muted"><Phone className="size-4" /> {e.customer.mobile}</a>}
            </div>
          </Card>

          <Card title="What they need" icon={<FileText />}>
            <p className="whitespace-pre-wrap text-sm leading-relaxed">{e.requirements?.description || <span className="text-muted-foreground">No requirements were noted.</span>}</p>
            <dl className="mt-4 grid grid-cols-2 gap-3">
              <div className="rounded-2xl bg-muted/40 p-3"><dt className="text-xs text-muted-foreground">Estimated quantity</dt><dd className="mt-0.5 text-lg font-semibold tabular-nums">{e.requirements?.estimatedQuantity ?? "—"}</dd></div>
              <div className="rounded-2xl bg-muted/40 p-3"><dt className="text-xs text-muted-foreground">Expected budget</dt><dd className="mt-0.5 text-lg font-semibold tabular-nums">{e.requirements?.expectedBudget != null ? formatINR(e.requirements.expectedBudget) : "—"}</dd></div>
            </dl>
          </Card>

          <Card title="Follow-ups" icon={<CalendarClock />}>
            {e.followUps.length === 0 ? <p className="text-sm text-muted-foreground">No follow-ups scheduled.</p> : (
              <ul className="relative grid gap-4 border-l pl-5">
                {e.followUps.map((f) => (
                  <li key={f._id} className="relative flex items-start justify-between gap-3 text-sm">
                    <span aria-hidden className={`absolute -left-[1.62rem] mt-1.5 size-2.5 rounded-full ${f.status === "pending" ? "bg-primary" : "bg-muted-foreground/40"}`} />
                    <div className="min-w-0">
                      <div className="font-medium">{formatDateTime(f.scheduledAt)}</div>
                      {(f.notes || f.result) && <div className="text-xs text-muted-foreground">{f.result ?? f.notes}</div>}
                    </div>
                    <StatusBadge status={f.status} />
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>

        <aside className="grid grid-cols-1 gap-5 lg:sticky lg:top-4">
          {!closed && (
            <Card title="Next step" icon={<Wallet />}>
              <div className="mb-4 rounded-2xl bg-primary/5 p-3">
                <p className="text-xs text-muted-foreground">Next follow-up</p>
                <p className="mt-0.5 font-semibold">{e.nextFollowUpAt ? formatDateTime(e.nextFollowUpAt) : "Not scheduled"}</p>
              </div>
              <PermissionGate permission="enquiries.enquiry.update">
                <div className="grid gap-2">
                  {moves.map((s) => <Button key={s} variant="outline" onClick={() => move(s)} className="justify-start capitalize">Mark as {s.replace(/_/g, " ")}</Button>)}
                  {e.status === "quotation_sent" && <p className="text-xs text-muted-foreground">It becomes “converted” automatically when the quotation is turned into an order.</p>}
                  <Button variant="ghost" onClick={() => setLostOpen(true)} className="justify-start text-destructive hover:bg-destructive/10 hover:text-destructive">Mark as lost</Button>
                </div>
              </PermissionGate>
            </Card>
          )}
          {closed && <Card title="Status"><p className="text-sm text-muted-foreground">This enquiry is {e.status}; no further changes.</p></Card>}

          <Card title="Details">
            <dl className="grid grid-cols-2 gap-x-4 gap-y-4">
              <Fact label="Source">{sourceLabel(e.source, e.sourceDetail)}</Fact>
              <Fact label="Assigned to">{e.assignedToName}</Fact>
              <Fact label="Created">{formatDateTime(e.createdAt)}</Fact>
              <Fact label="Enquiry no."><span className="font-mono text-xs">{e.enquiryNumber}</span></Fact>
            </dl>
          </Card>
        </aside>
      </div>

      <FollowUpDialog open={fuOpen} onOpenChange={setFuOpen} customerId={e.customerId} enquiryId={e._id} onSaved={refetch} />
      <ActionDialog open={lostOpen} onOpenChange={setLostOpen} title="Mark enquiry as lost" description="Pending follow-ups will be cancelled." confirmLabel="Mark as lost" destructive reasonLabel="Why was it lost?"
        onConfirm={async (reason) => { await api("POST", `/enquiries/${id}/mark-lost`, { reason }); toast.success("Marked as lost"); refetch(); }} />
    </>
  );
}
