"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { ActionDialog } from "@/components/common/action-dialog";
import { PageHeader } from "@/components/common/page-header";
import { PermissionGate } from "@/components/common/session-provider";
import { KeyValue } from "@/components/common/stat-card";
import { StatusBadge } from "@/components/common/status-badge";
import { useFetch } from "@/hooks/use-fetch";
import { api } from "@/lib/api/client";
import { formatDateTime } from "@/lib/format";
import { FeedbackDialog, ShareDialog } from "../sample-dialogs";

interface Product { productId: string; productName?: string; decision: string; sharedImages: string[]; sharedVideos: string[] }
interface Req {
  _id: string; requestNumber: string; status: string; customerId: string; customer?: { name: string; companyName?: string; mobile: string }; feedback?: string; responseDeadline?: string; createdAt: string;
  products: Product[]; events: { _id: string; channel: string; channelDetail?: string; sharedBy?: string; message?: string; createdAt: string; deliveryStatus: string; products: { mediaIds: string[] }[] }[];
}
type Dlg = "share" | "feedback" | "close" | null;

export function SampleDetailPage({ initial }: { initial?: Req }) {
  const { id } = useParams<{ id: string }>();
  const { data: r, loading, error, refetch } = useFetch<Req>(`/digital-samples/${id}`, { initial });
  const [dlg, setDlg] = useState<Dlg>(null);
  const productIds = useMemo(() => r?.products.map((p) => p.productId) ?? [], [r]);

  if (error) return <p role="alert" className="text-sm text-destructive">{error}</p>;
  if (loading && !r) return <div className="grid gap-4"><Skeleton className="h-10 w-64" /><Skeleton className="h-48" /></div>;
  if (!r) return null;

  const canShare = ["requested", "preparing"].includes(r.status);
  const canFeedback = ["shared", "feedback_pending"].includes(r.status);
  const approved = r.products.filter((p) => p.decision === "approved");

  return (
    <>
      <PageHeader back={{ label: "Digital samples", href: "/digital-samples" }}
        title={r.requestNumber}
        description={`${r.customer?.companyName || r.customer?.name} · ${r.customer?.mobile}`}
        actions={
          <>
            <StatusBadge status={r.status} />
            <PermissionGate permission="digital_samples.request.manage">
              {r.status === "requested" && <Button variant="outline" onClick={async () => { try { await api("POST", `/digital-samples/${id}/prepare`); toast.success("Marked as preparing"); refetch(); } catch (e) { toast.error(e instanceof Error ? e.message : "Failed"); } }}>Start preparing</Button>}
              {canShare && <Button onClick={() => setDlg("share")}>Share media</Button>}
              {canFeedback && <Button onClick={() => setDlg("feedback")}>Record feedback</Button>}
              {r.status !== "closed" && <Button variant="ghost" onClick={() => setDlg("close")}>Close</Button>}
            </PermissionGate>
          </>
        }
      />
      <div className="grid gap-6 lg:grid-cols-[2fr_1fr]">
        <div className="grid content-start gap-6">
          <section className="rounded-xl border bg-card p-4">
            <h2 className="mb-3 text-sm font-semibold">Products</h2>
            <ul className="divide-y">
              {r.products.map((p) => (
                <li key={p.productId} className="flex items-center justify-between gap-3 py-2 text-sm">
                  <div><Link href={`/products/${p.productId}`} className="font-medium hover:underline">{p.productName}</Link><p className="text-xs text-muted-foreground">{p.sharedImages.length} photo(s), {p.sharedVideos.length} video(s) shared</p></div>
                  <StatusBadge status={p.decision} />
                </li>
              ))}
            </ul>
            {approved.length > 0 && <p className="mt-3 rounded-lg bg-emerald-50 p-3 text-sm text-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-200">{approved.length} approved. <Link className="font-medium underline" href={`/quotations/new?customerId=${r.customerId}`}>Create a quotation</Link> with these products.</p>}
          </section>
          <section className="rounded-xl border bg-card p-4">
            <h2 className="mb-3 text-sm font-semibold">Sharing history</h2>
            {r.events.length === 0 ? <p className="text-sm text-muted-foreground">Nothing shared yet.</p> : (
              <ul className="divide-y">
                {r.events.map((e) => (
                  <li key={e._id} className="py-2 text-sm">
                    <p className="font-medium capitalize">{e.channel === "other" && e.channelDetail ? e.channelDetail : e.channel.replace(/_/g, " ")} · {e.products.reduce((a, p) => a + p.mediaIds.length, 0)} file(s)</p>
                    <p className="text-xs text-muted-foreground">{formatDateTime(e.createdAt)} · recorded as sent (delivery not tracked)</p>
                    {e.message && <p className="mt-1 text-muted-foreground">{e.message}</p>}
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
        <aside className="rounded-xl border bg-card p-4 content-start">
          <h2 className="mb-3 text-sm font-semibold">Details</h2>
          <KeyValue items={[{ label: "Respond by", value: formatDateTime(r.responseDeadline) }, { label: "Created", value: formatDateTime(r.createdAt) }, { label: "Customer feedback", value: r.feedback }]} />
        </aside>
      </div>
      {dlg === "share" && <ShareDialog requestId={id} productIds={productIds} onClose={() => setDlg(null)} onDone={refetch} />}
      {dlg === "feedback" && <FeedbackDialog requestId={id} products={r.products} onClose={() => setDlg(null)} onDone={refetch} />}
      {dlg === "close" && <ActionDialog open onOpenChange={(o) => { if (!o) setDlg(null); }} title="Close request" description="No more changes can be made once it is closed." confirmLabel="Close request" onConfirm={async () => { await api("POST", `/digital-samples/${id}/close`); toast.success("Request closed"); refetch(); }} />}
    </>
  );
}
