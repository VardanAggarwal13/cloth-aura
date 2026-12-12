"use client";

import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useState } from "react";
import { Check, ExternalLink, Package, Pencil, Trash2, Truck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { PageHeader } from "@/components/common/page-header";
import { PermissionGate } from "@/components/common/session-provider";
import { KeyValue } from "@/components/common/stat-card";
import { StatusBadge } from "@/components/common/status-badge";
import {
  DeleteDispatchDialog,
  DispatchStatusDialog,
  EditDispatchDialog,
  ReviewDialog,
  ShipDialog,
  canDeleteDispatch,
  canEditDispatch,
  type DispatchAction,
} from "@/components/sales/dispatch-dialogs";
import { useFetch } from "@/hooks/use-fetch";
import { formatDate, formatDateTime } from "@/lib/format";
import { cn } from "@/lib/utils";

interface Dispatch {
  _id: string; dispatchNumber: string; orderId?: string | null; orderNumber?: string; status: string;
  /** Direct dispatch (no order): who it goes to and how many packages. */
  customerId?: string | null; partyName?: string; packageCount?: number; expectedDeliveryDate?: string;
  items: { productName?: string; sku?: string; quantity: number }[];
  approval: { required: boolean; status: string; reason?: string; decidedAt?: string };
  courier?: { provider?: string; trackingNumber?: string; trackingUrl?: string };
  dispatchedAt?: string; deliveredAt?: string; failureReason?: string; createdAt: string;
  history?: { status: string; at: string; note?: string }[];
}

const STEPS = ["Created", "Approved", "Packed", "Dispatched", "Delivered"];
const RANK: Record<string, number> = { draft: 0, pending_approval: 0, approved: 1, packed: 2, dispatched: 3, delivered: 4 };

/** Where the shipment is, as five steps. */
function Progress({ status }: { status: string }) {
  const at = RANK[status];
  return (
    <ol className="flex items-start" aria-label="Shipment progress">
      {STEPS.map((label, i) => {
        const done = at !== undefined && i <= at;
        return (
          <li key={label} className="relative flex flex-1 flex-col items-center gap-2 text-center">
            {i < STEPS.length - 1 && <span aria-hidden className={cn("absolute left-1/2 top-3.5 h-0.5 w-full", at !== undefined && i < at ? "bg-emerald-500" : "bg-border")} />}
            <span className={cn("relative z-10 grid size-7 place-items-center rounded-full border-2 bg-card", done ? "border-emerald-500 bg-emerald-500 text-white" : "border-border")}>
              {done ? <Check className="size-4" /> : <span className="size-2 rounded-full bg-border" />}
            </span>
            <span className={cn("text-[11px] leading-tight sm:text-sm", done ? "font-medium text-foreground" : "text-muted-foreground")}>{label}</span>
          </li>
        );
      })}
    </ol>
  );
}

const card = "rounded-2xl border bg-card p-5 shadow-[0_1px_3px_rgb(80_60_160/0.06)]";
const Title = ({ icon: Icon, children }: { icon: typeof Package; children: React.ReactNode }) => <h2 className="mb-4 flex items-center gap-2 text-sm font-semibold"><span className="grid size-7 place-items-center rounded-lg bg-primary/10 text-primary"><Icon className="size-4" /></span>{children}</h2>;

export function DispatchDetailPage({ initial }: { initial?: Dispatch }) {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const { data: d, loading, error, refetch } = useFetch<Dispatch>(`/dispatches/${id}`, { initial });
  const [act, setAct] = useState<DispatchAction | null>(null);
  const [editing, setEditing] = useState(false);
  const [deleting, setDeleting] = useState(false);

  if (error) return <p role="alert" className="text-sm text-destructive">{error}</p>;
  if (loading && !d) return <div className="grid gap-4"><Skeleton className="h-10 w-64" /><Skeleton className="h-48" /></div>;
  if (!d) return null;

  const pieces = d.items.reduce((a, i) => a + i.quantity, 0);
  const closed = d.status === "failed" || d.status === "cancelled";
  const direct = !d.orderId; // entered on the dispatches page: a party and a package count, no order lines
  return (
    <>
      <PageHeader back={{ label: "Dispatches", href: "/dispatches" }}
        title={d.dispatchNumber}
        badge={<StatusBadge status={d.status} />}
        description={d.orderNumber ? `Shipment for order ${d.orderNumber}` : d.partyName ? `Shipment to ${d.partyName}` : undefined}
        actions={
          <>
            <PermissionGate permission="dispatch.dispatch.create">
              {canEditDispatch(d.status) && <Button variant="outline" onClick={() => setEditing(true)}><Pencil className="size-4" /> Edit</Button>}
              {canDeleteDispatch(d) && <Button variant="outline" className="text-destructive hover:bg-destructive/10 hover:text-destructive" onClick={() => setDeleting(true)}><Trash2 className="size-4" /> Delete</Button>}
              {d.status === "draft" && <Button onClick={() => setAct("submit")}>Submit</Button>}
              {["pending_approval", "approved", "packed", "draft"].includes(d.status) && <Button variant="outline" onClick={() => setAct("cancel")}>Cancel dispatch</Button>}
            </PermissionGate>
            <PermissionGate permission="dispatch.dispatch.approve">
              {d.status === "pending_approval" && <Button onClick={() => setAct("review")}>Review &amp; decide</Button>}
            </PermissionGate>
            <PermissionGate permission="dispatch.dispatch.execute">
              {d.status === "approved" && <Button onClick={() => setAct("pack")}>Mark packed</Button>}
              {d.status === "packed" && <Button onClick={() => setAct("ship")}>Mark dispatched</Button>}
              {d.status === "dispatched" && (<><Button variant="outline" className="text-destructive hover:bg-destructive/10 hover:text-destructive" onClick={() => setAct("fail")}>Delivery failed</Button><Button onClick={() => setAct("deliver")}>Mark delivered</Button></>)}
            </PermissionGate>
          </>
        }
      />
      {d.status === "pending_approval" && <p className="mb-5 rounded-2xl border border-amber-300 bg-amber-50 p-3.5 text-sm dark:border-amber-800 dark:bg-amber-950/40">Waiting for approval from someone who holds the “Approve dispatches” permission.</p>}
      {d.status === "failed" && <p className="mb-5 rounded-2xl border border-red-300 bg-red-50 p-3.5 text-sm dark:border-red-800 dark:bg-red-950/40">Delivery failed{d.failureReason ? `: ${d.failureReason}` : "."}{d.orderId ? " The quantities can be dispatched again." : ""}</p>}

      <section className={cn(card, "mb-5")}>
        <div className="grid grid-cols-2 gap-x-6 gap-y-4 sm:grid-cols-4">
          {direct
            ? <div><p className="text-xs text-muted-foreground">Party</p><p className="text-base font-semibold">{d.partyName || "—"}</p></div>
            : <div><p className="text-xs text-muted-foreground">Order</p><Link href={`/orders/${d.orderId}`} className="text-base font-semibold text-primary hover:underline">{d.orderNumber ?? "View order"}</Link></div>}
          <div><p className="text-xs text-muted-foreground">{direct ? "Packages" : "Pieces"}</p><p className="text-base font-semibold tabular-nums">{direct ? d.packageCount ?? 0 : pieces}</p></div>
          <div><p className="text-xs text-muted-foreground">Deliver by</p><p className="text-base font-semibold">{formatDate(d.expectedDeliveryDate) || "—"}</p></div>
          <div><p className="text-xs text-muted-foreground">{d.deliveredAt ? "Delivered" : "Dispatched"}</p><p className="text-base font-semibold">{formatDateTime(d.deliveredAt ?? d.dispatchedAt)}</p></div>
        </div>
        {!closed && <div className="mt-6 border-t pt-5"><Progress status={d.status} /></div>}
      </section>

      <div className="grid gap-5 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <section className={card}>
          <Title icon={Package}>{direct ? "What is going out" : "Items in this shipment"}</Title>
          {direct ? (
            <div className="rounded-xl border px-4 py-5 text-sm">
              <p className="text-xs text-muted-foreground">Packages for {d.partyName || "this party"}</p>
              <p className="mt-1 text-2xl font-semibold tabular-nums">{d.packageCount ?? 0}</p>
              <p className="mt-3 text-xs text-muted-foreground">This dispatch was entered directly, so it has no order lines behind it.</p>
            </div>
          ) : (
          <div className="overflow-hidden rounded-xl border">
            <div className="grid grid-cols-[minmax(0,1fr)_5rem] bg-muted/40 px-4 py-2.5 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground"><span>Product</span><span className="text-right">Qty</span></div>
            <ul className="divide-y">
              {d.items.map((i, k) => (
                <li key={k} className="grid grid-cols-[minmax(0,1fr)_5rem] items-center gap-3 px-4 py-3.5 text-sm">
                  <div className="min-w-0"><p className="truncate font-medium">{i.productName}</p>{i.sku && <p className="text-xs text-muted-foreground">{i.sku}</p>}</div>
                  <span className="text-right font-semibold tabular-nums">{i.quantity}</span>
                </li>
              ))}
            </ul>
            <div className="grid grid-cols-[minmax(0,1fr)_5rem] border-t bg-muted/20 px-4 py-3 text-sm font-semibold"><span>Total pieces</span><span className="text-right tabular-nums">{pieces}</span></div>
          </div>
          )}
        </section>

        <aside className="grid content-start gap-5">
          <section className={card}>
            <Title icon={Truck}>Shipment details</Title>
            <KeyValue items={[
              { label: "Approval", value: d.approval.required ? <StatusBadge status={d.approval.status} /> : "Not required" },
              { label: "Courier", value: d.courier?.provider },
              { label: "Deliver by", value: formatDate(d.expectedDeliveryDate) },
              { label: "Tracking", value: d.courier?.trackingUrl ? <a className="inline-flex items-center gap-1 text-primary hover:underline" href={d.courier.trackingUrl} target="_blank" rel="noreferrer">{d.courier.trackingNumber ?? "Track"}<ExternalLink className="size-3" /></a> : d.courier?.trackingNumber },
              { label: "Created", value: formatDateTime(d.createdAt) },
              { label: "Dispatched", value: formatDateTime(d.dispatchedAt) },
              { label: "Delivered", value: formatDateTime(d.deliveredAt) },
              ...(d.failureReason ? [{ label: "Failure", value: d.failureReason }] : []),
            ]} />
          </section>
          <section className={card}>
            <h2 className="mb-4 text-sm font-semibold">History</h2>
            <ol className="relative ml-1.5 grid gap-5 border-l pl-6">
              {(d.history ?? []).map((h, i, all) => (
                <li key={i} className="relative">
                  <span aria-hidden className={cn("absolute -left-[31px] top-1 size-3 rounded-full border-2 bg-card", i === all.length - 1 ? "border-primary bg-primary" : "border-border")} />
                  <p className="text-sm font-medium capitalize">{h.status.replace(/_/g, " ")}</p>
                  <p className="text-xs text-muted-foreground">{formatDateTime(h.at)}</p>
                  {h.note && h.note !== "Set from the orders list" && h.note !== "Entered on the dispatches page" && <p className="mt-0.5 text-xs text-muted-foreground">{h.note}</p>}
                </li>
              ))}
            </ol>
          </section>
        </aside>
      </div>
      {editing && <EditDispatchDialog dispatch={d} onClose={() => setEditing(false)} onSaved={refetch} />}
      {deleting && <DeleteDispatchDialog dispatch={d} onClose={() => setDeleting(false)} onDeleted={() => router.push("/dispatches")} />}
      {act === "review" && <ReviewDialog id={id} number={d.dispatchNumber} orderNumber={d.orderNumber} partyName={d.partyName} onClose={() => setAct(null)} onDone={refetch} />}
      {act === "ship" && <ShipDialog dispatch={d} onClose={() => setAct(null)} onDone={refetch} />}
      {act && act !== "ship" && act !== "review" && <DispatchStatusDialog dispatch={d} action={act} onClose={() => setAct(null)} onDone={refetch} />}
    </>
  );
}
