"use client";

import { UrlTabs } from "@/components/common/url-tabs";
import { BackLink } from "@/components/common/nav-tracker";
import type { Route } from "next";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useState } from "react";
import { CalendarClock, FileText, Mail, Pencil, Phone, ShoppingCart, Trash2, Users, Wallet } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useCan } from "@/components/common/session-provider";
import { KeyValue, StatCard } from "@/components/common/stat-card";
import { StatusBadge } from "@/components/common/status-badge";
import { useFetch } from "@/hooks/use-fetch";
import { formatDateTime, formatINR } from "@/lib/format";
import { CustomerEdit, type EditableCustomer } from "../customer-edit";
import { DeleteCustomerDialog } from "../customer-delete";

interface Address { _id?: string; label: string; addressLine1: string; addressLine2?: string; city: string; state: string; pincode: string; isDefault: boolean }
interface Customer extends EditableCustomer {
  customerCode: string;
  assignedTo?: string;
  addresses: Address[];
  lastInteractionAt?: string;
  createdAt: string;
}
interface Summary { totalEnquiries: number; totalOrders: number; totalOrderValue: number; paidAmount: number; outstandingAmount: number; pendingFollowUps: number; lastOrderAt: string | null }
interface Activity { type: string; at: string; title: string; detail?: string; entityId: string; href: string }

function ActivityTab({ id }: { id: string }) {
  const [before, setBefore] = useState<string | null>(null);
  const [pages, setPages] = useState<Activity[][]>([]);
  const { data, loading, meta } = useFetch<Activity[]>(`/customers/${id}/activities?limit=15${before ? `&before=${encodeURIComponent(before)}` : ""}`);
  const rows = [...pages.flat(), ...(data && !pages.flat().some((p) => p.entityId === data[0]?.entityId && p.type === data[0]?.type) ? data : [])];
  const next = (meta as { nextCursor?: string | null } | undefined)?.nextCursor;
  if (loading && !rows.length) return <Skeleton className="h-40" />;
  if (!rows.length) return <p className="py-8 text-center text-sm text-muted-foreground">No activity yet.</p>;
  return (
    <div>
      <ol className="relative ml-2 border-l">
        {rows.map((a) => (
          <li key={`${a.type}-${a.entityId}`} className="mb-4 ml-4">
            <span aria-hidden className="absolute -left-1.5 mt-1.5 size-3 rounded-full border bg-background" />
            <Link href={a.href as Route} className="text-sm font-medium text-primary hover:underline">{a.title}</Link>
            {a.detail && <p className="text-xs capitalize text-muted-foreground">{a.detail.replace(/_/g, " ")}</p>}
            <p className="text-xs text-muted-foreground">{formatDateTime(a.at)}</p>
          </li>
        ))}
      </ol>
      {next && <Button variant="outline" size="sm" disabled={loading} onClick={() => { setPages([rows]); setBefore(next); }}>Load older</Button>}
    </div>
  );
}

function MiniList<T extends { _id: string }>({ path, empty, render }: { path: string; empty: string; render: (r: T) => React.ReactNode }) {
  const { data, loading, error } = useFetch<T[]>(path);
  if (loading && !data) return <Skeleton className="h-32" />;
  if (error) return <p role="alert" className="text-sm text-destructive">{error}</p>;
  if (!data?.length) return <p className="py-8 text-center text-sm text-muted-foreground">{empty}</p>;
  return <ul className="divide-y rounded-lg border">{data.map((r) => <li key={r._id} className="flex items-center justify-between gap-3 px-3 py-2.5 text-sm">{render(r)}</li>)}</ul>;
}

export function CustomerDetailPage({ initial }: { initial?: Customer }) {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const can = useCan();
  const { data: c, loading, error, refetch } = useFetch<Customer>(`/customers/${id}`, { initial });
  const summary = useFetch<Summary>(`/customers/${id}/summary`);
  const [edit, setEdit] = useState(false);
  const [del, setDel] = useState(false);

  if (error) return <p role="alert" className="text-sm text-destructive">{error}</p>;
  if (loading && !c) return <div className="grid gap-4"><Skeleton className="h-10 w-64" /><Skeleton className="h-48" /></div>;
  if (!c) return null;
  const s = summary.data;

  return (
    <>
      <BackLink href="/customers" />
      <section className="mb-5 flex flex-wrap items-center justify-between gap-4 rounded-2xl border bg-card p-5 shadow-[0_1px_3px_rgb(80_60_160/0.06)]">
        <div className="flex min-w-0 items-center gap-4">
          <span className="grid size-16 shrink-0 place-items-center rounded-full bg-violet-100 text-violet-600"><Users className="size-8" /></span>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2"><h1 className="truncate text-2xl font-semibold">{c.companyName || c.name}</h1><StatusBadge status={c.customerType} /><StatusBadge status={c.status} /></div>
            <dl className="mt-1.5 grid gap-0.5 text-sm text-muted-foreground">
              <div>{c.customerCode}{c.customerType === "B2B" && c.gstNumber ? <> · <span className="font-medium text-foreground">GST No:</span> {c.gstNumber}</> : null}</div>
              <div className="flex flex-wrap items-center gap-x-4 gap-y-0.5">
                {c.mobile ? <a href={`tel:${c.mobile}`} className="flex items-center gap-1.5 hover:text-foreground"><Phone className="size-3.5" /> {c.mobile}</a> : <span className="flex items-center gap-1.5"><Phone className="size-3.5" /> No mobile number yet</span>}
                {c.email && <a href={`mailto:${c.email}`} className="flex items-center gap-1.5 hover:text-foreground"><Mail className="size-3.5" /> {c.email}</a>}
              </div>
            </dl>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {can("customers.customer.update") && <Button variant="outline" onClick={() => setEdit(true)}><Pencil /> Edit</Button>}
          {can("customers.customer.delete") && <Button variant="outline" className="text-destructive hover:bg-destructive/10 hover:text-destructive" onClick={() => setDel(true)}><Trash2 /> Delete</Button>}
          {can("orders.order.create") && <Button onClick={() => router.push(`/orders/new?customerId=${c._id}`)}><ShoppingCart /> Add Order</Button>}
        </div>
      </section>

      <div className="mb-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard title="Orders" value={s?.totalOrders ?? "…"} hint={s?.lastOrderAt ? `Last: ${formatDateTime(s.lastOrderAt)}` : "None yet"} icon={ShoppingCart} />
        <StatCard title="Order value" value={s ? formatINR(s.totalOrderValue) : "…"} icon={FileText} />
        <StatCard title="Outstanding" value={s ? formatINR(s.outstandingAmount) : "…"} hint={s ? `${formatINR(s.paidAmount)} paid` : undefined} icon={Wallet} tone={s && s.outstandingAmount > 0 ? "warn" : undefined} />
        <StatCard title="Pending follow-ups" value={s?.pendingFollowUps ?? "…"} hint={`${s?.totalEnquiries ?? 0} enquiries`} icon={CalendarClock} />
      </div>

      <UrlTabs defaultValue="overview">
        <TabsList>
          <TabsTrigger value="overview">Overview</TabsTrigger>
          <TabsTrigger value="orders">Orders</TabsTrigger>
          <TabsTrigger value="enquiries">Enquiries</TabsTrigger>
          <TabsTrigger value="activity">Activity</TabsTrigger>
        </TabsList>

        <TabsContent value="overview" className="mt-4 grid gap-6 lg:grid-cols-2">
          <section className="rounded-xl border bg-card p-4">
            <h2 className="mb-3 text-sm font-semibold">Contact</h2>
            <KeyValue items={[
              { label: "Name", value: c.name },
              { label: "Business", value: c.companyName },
              { label: "Mobile", value: c.mobile ? <a className="hover:underline" href={`tel:${c.mobile}`}>{c.mobile}</a> : undefined },
              { label: "Alternate", value: c.alternateMobile },
              { label: "Email", value: c.email },
              { label: "GSTIN", value: c.gstNumber },
              { label: "Last interaction", value: formatDateTime(c.lastInteractionAt) },
              { label: "Credit limit", value: c.creditSettings?.creditEnabled ? formatINR(c.creditSettings.creditLimit) : "Not enforced" },
            ]} />
          </section>
          <section className="rounded-xl border bg-card p-4">
            <h2 className="mb-3 text-sm font-semibold">Addresses</h2>
            {c.addresses.length === 0 ? <p className="text-sm text-muted-foreground">No address on file.</p> : (
              <ul className="grid gap-3">
                {c.addresses.map((a, i) => (
                  <li key={a._id ?? i} className="text-sm">
                    <p className="font-medium">{a.label}{a.isDefault && <span className="ml-2 text-xs font-normal text-muted-foreground">default</span>}</p>
                    <p className="text-muted-foreground">{[a.addressLine1, a.addressLine2, a.city, a.state, a.pincode].filter(Boolean).join(", ")}</p>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </TabsContent>

        <TabsContent value="activity" className="mt-4"><ActivityTab id={id} /></TabsContent>

        <TabsContent value="enquiries" className="mt-4">
          <MiniList<{ _id: string; enquiryNumber: string; status: string; createdAt: string }> path={`/customers/${id}/enquiries?limit=20`} empty="No enquiries yet."
            render={(e) => (<><Link href={`/enquiries/${e._id}`} className="font-medium hover:underline">{e.enquiryNumber}</Link><span className="text-xs text-muted-foreground">{formatDateTime(e.createdAt)}</span><StatusBadge status={e.status} /></>)} />
        </TabsContent>

        <TabsContent value="orders" className="mt-4">
          <MiniList<{ _id: string; orderNumber: string; status: string; grandTotal: number; paymentStatus: string }> path={`/customers/${id}/orders?limit=20`} empty="No orders yet."
            render={(o) => (<><Link href={`/orders/${o._id}`} className="font-medium hover:underline">{o.orderNumber}</Link><span className="tabular-nums">{formatINR(o.grandTotal)}</span><span className="flex gap-1"><StatusBadge status={o.status} /><StatusBadge status={o.paymentStatus} /></span></>)} />
        </TabsContent>
      </UrlTabs>

      <CustomerEdit key={String(edit)} customer={c} open={edit} onOpenChange={setEdit} onSaved={() => { refetch(); summary.refetch(); }} />
      {del && <DeleteCustomerDialog customer={c} onClose={() => setDel(false)} onDone={() => { router.push("/customers"); router.refresh(); }} />}
    </>
  );
}
