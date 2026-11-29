"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useState } from "react";
import { Check, ExternalLink, Package, Truck } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { ActionDialog } from "@/components/common/action-dialog";
import { PageHeader } from "@/components/common/page-header";
import { PermissionGate } from "@/components/common/session-provider";
import { KeyValue } from "@/components/common/stat-card";
import { StatusBadge } from "@/components/common/status-badge";
import { FormField } from "@/components/forms/form-field";
import { useFetch } from "@/hooks/use-fetch";
import { api } from "@/lib/api/client";
import { formatDateTime } from "@/lib/format";
import { cn } from "@/lib/utils";

interface Dispatch {
  _id: string; dispatchNumber: string; orderId: string; orderNumber?: string; status: string;
  items: { productName?: string; sku?: string; quantity: number }[];
  approval: { required: boolean; status: string; reason?: string; decidedAt?: string };
  courier?: { provider?: string; trackingNumber?: string; trackingUrl?: string };
  dispatchedAt?: string; deliveredAt?: string; failureReason?: string; createdAt: string;
  history?: { status: string; at: string; note?: string }[];
}

type Act = "review" | "pack" | "ship" | "deliver" | "fail" | "cancel";

function ShipDialog({ id, onClose, onDone }: { id: string; onClose: () => void; onDone: () => void }) {
  const [provider, setProvider] = useState("");
  const [tracking, setTracking] = useState("");
  const key = useState(() => crypto.randomUUID())[0];
  return (
    <ActionDialog open onOpenChange={(o) => { if (!o) onClose(); }} title="Mark as dispatched" description="The shipment is recorded as sent. This can’t be repeated: a second click is ignored safely." confirmLabel="Mark dispatched"
      onConfirm={async () => {
        await api("POST", `/dispatches/${id}/mark-dispatched`, { courier: { ...(provider.trim() ? { provider: provider.trim() } : {}), ...(tracking.trim() ? { trackingNumber: tracking.trim() } : {}) } }, { headers: { "Idempotency-Key": key } });
        toast.success("Dispatched");
        onDone();
      }}>
      <div className="grid gap-3">
        <FormField label="Courier" htmlFor="ship-courier"><Input id="ship-courier" value={provider} onChange={(e) => setProvider(e.target.value)} /></FormField>
        <FormField label="Tracking number" htmlFor="ship-track"><Input id="ship-track" value={tracking} onChange={(e) => setTracking(e.target.value)} /></FormField>
      </div>
    </ActionDialog>
  );
}

function ReviewDialog({ id, number, orderNumber, onClose, onDone }: { id: string; number: string; orderNumber?: string; onClose: () => void; onDone: () => void }) {
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState<"approve" | "reject" | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function decide(kind: "approve" | "reject") {
    setError(null);
    if (kind === "reject" && reason.trim().length < 3) return setError("Please give a reason for rejecting.");
    setBusy(kind);
    try {
      await api("POST", `/dispatches/${id}/${kind}`, kind === "reject" ? { reason: reason.trim() } : { reason: reason.trim() || undefined });
      toast.success(kind === "approve" ? "Dispatch approved" : "Dispatch rejected");
      onClose();
      onDone();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not record the decision");
    } finally {
      setBusy(null);
    }
  }

  return (
    <Dialog open onOpenChange={(o) => { if (!o && !busy) onClose(); }}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Dispatch approval</DialogTitle>
          <DialogDescription>Check the shipment, then approve it or send it back with a reason.</DialogDescription>
        </DialogHeader>
        <div className="grid grid-cols-2 gap-3 rounded-2xl bg-muted/40 p-4 text-sm">
          <div><p className="text-xs text-muted-foreground">Dispatch</p><p className="font-semibold">{number}</p></div>
          <div><p className="text-xs text-muted-foreground">Order</p><p className="font-semibold">{orderNumber ?? "—"}</p></div>
        </div>
        <div className="grid gap-1.5">
          <label htmlFor="appr-reason" className="text-sm font-medium">Reason <span className="font-normal text-muted-foreground">(optional when approving)</span></label>
          <Textarea id="appr-reason" rows={4} maxLength={300} placeholder="Add a note for the team" value={reason} onChange={(e) => setReason(e.target.value)} />
          {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        </div>
        <div className="flex items-center justify-end gap-2">
          <Button variant="outline" className="text-destructive hover:bg-destructive/10 hover:text-destructive" disabled={!!busy} onClick={() => decide("reject")}>Reject</Button>
          <Button disabled={!!busy} onClick={() => decide("approve")}>Approve</Button>
        </div>
      </DialogContent>
    </Dialog>
  );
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
  const { data: d, loading, error, refetch } = useFetch<Dispatch>(`/dispatches/${id}`, { initial });
  const [act, setAct] = useState<Act | null>(null);

  if (error) return <p role="alert" className="text-sm text-destructive">{error}</p>;
  if (loading && !d) return <div className="grid gap-4"><Skeleton className="h-10 w-64" /><Skeleton className="h-48" /></div>;
  if (!d) return null;

  const post = async (path: string, body?: unknown) => { await api("POST", `/dispatches/${id}/${path}`, body); refetch(); };
  const COPY: Record<Exclude<Act, "ship" | "review">, { title: string; desc: string; cta: string; reason?: string; destructive?: boolean; run: (r: string) => Promise<void> }> = {
    pack: { title: "Mark as packed", desc: "The goods are packed and ready to hand to the courier.", cta: "Mark packed", run: async () => { await post("mark-packed"); toast.success("Marked as packed"); } },
    deliver: { title: "Mark as delivered", desc: "The customer received this shipment.", cta: "Mark delivered", run: async () => { await post("mark-delivered", {}); toast.success("Marked as delivered"); } },
    fail: { title: "Delivery failed", desc: "The quantities can be dispatched again.", cta: "Record failure", destructive: true, reason: "What went wrong?", run: async (r) => { await post("mark-failed", { reason: r }); toast.success("Failure recorded"); } },
    cancel: { title: "Cancel dispatch", desc: "Releases the quantities for a new dispatch.", cta: "Cancel dispatch", destructive: true, reason: undefined, run: async () => { await post("cancel", {}); toast.success("Dispatch cancelled"); } },
  };

  const pieces = d.items.reduce((a, i) => a + i.quantity, 0);
  const closed = d.status === "failed" || d.status === "cancelled";
  return (
    <>
      <PageHeader back={{ label: "Dispatches", href: "/dispatches" }}
        title={d.dispatchNumber}
        badge={<StatusBadge status={d.status} />}
        description={d.orderNumber ? `Shipment for order ${d.orderNumber}` : undefined}
        actions={
          <>
            <PermissionGate permission="dispatch.dispatch.create">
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
      {d.status === "failed" && <p className="mb-5 rounded-2xl border border-red-300 bg-red-50 p-3.5 text-sm dark:border-red-800 dark:bg-red-950/40">Delivery failed{d.failureReason ? `: ${d.failureReason}` : "."} The quantities can be dispatched again.</p>}

      <section className={cn(card, "mb-5")}>
        <div className="grid grid-cols-2 gap-x-6 gap-y-4 sm:grid-cols-4">
          <div><p className="text-xs text-muted-foreground">Order</p><Link href={`/orders/${d.orderId}`} className="text-base font-semibold text-primary hover:underline">{d.orderNumber ?? "View order"}</Link></div>
          <div><p className="text-xs text-muted-foreground">Pieces</p><p className="text-base font-semibold tabular-nums">{pieces}</p></div>
          <div><p className="text-xs text-muted-foreground">Courier</p><p className="text-base font-semibold">{d.courier?.provider || "—"}</p></div>
          <div><p className="text-xs text-muted-foreground">{d.deliveredAt ? "Delivered" : "Dispatched"}</p><p className="text-base font-semibold">{formatDateTime(d.deliveredAt ?? d.dispatchedAt)}</p></div>
        </div>
        {!closed && <div className="mt-6 border-t pt-5"><Progress status={d.status} /></div>}
      </section>

      <div className="grid gap-5 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <section className={card}>
          <Title icon={Package}>Items in this shipment</Title>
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
        </section>

        <aside className="grid content-start gap-5">
          <section className={card}>
            <Title icon={Truck}>Shipment details</Title>
            <KeyValue items={[
              { label: "Approval", value: d.approval.required ? <StatusBadge status={d.approval.status} /> : "Not required" },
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
                  {h.note && h.note !== "Set from the orders list" && <p className="mt-0.5 text-xs text-muted-foreground">{h.note}</p>}
                </li>
              ))}
            </ol>
          </section>
        </aside>
      </div>
      {act === "review" && <ReviewDialog id={id} number={d.dispatchNumber} orderNumber={d.orderNumber} onClose={() => setAct(null)} onDone={refetch} />}
      {act === "ship" && <ShipDialog id={id} onClose={() => setAct(null)} onDone={refetch} />}
      {act && act !== "ship" && act !== "review" && <ActionDialog open onOpenChange={(o) => { if (!o) setAct(null); }} title={COPY[act].title} description={COPY[act].desc} confirmLabel={COPY[act].cta} destructive={COPY[act].destructive} reasonLabel={COPY[act].reason} onConfirm={COPY[act].run} />}
    </>
  );
}
