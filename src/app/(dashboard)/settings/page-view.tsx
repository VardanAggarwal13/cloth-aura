"use client";

import { useState, type ReactNode } from "react";
import { useSearchParams } from "next/navigation";
import { ArrowDown, ArrowUp, Bell, Building2, CircleAlert, Eye, EyeOff, FileText, ListOrdered, RotateCcw, Globe, Info, Landmark, Loader2, Lock, ShoppingCart, Truck, type LucideIcon } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { NAV_EXTRA, NAV_ITEMS, type NavItem } from "@/config/navigation";
import { NOTIFICATION_CATEGORIES, RETENTION_CHOICES } from "@/config/notification-categories";
import { PageHeader } from "@/components/common/page-header";
import { useCan } from "@/components/common/session-provider";
import { FormField } from "@/components/forms/form-field";
import { useFetch } from "@/hooks/use-fetch";
import { ApiError, api } from "@/lib/api/client";
import { writeUrlParams } from "@/lib/nav/url-state";
import { cn } from "@/lib/utils";

interface Settings {
  dispatchApprovalRequired: boolean; creditEnabled: boolean; moqEnforcement: boolean;
  businessName: string; businessState: string; businessGstin: string; businessAddress: string; businessPhone?: string; businessEmail?: string; businessBankDetails?: string; quotationTerms?: string; quotationValidityDays: number;
  defaultCurrency: string; businessTimezone: string;
  notificationRetentionDays: number; notificationOff: Record<string, string[]>; menuOrder: string[]; menuHidden: string[];
}
interface RoleRow { _id: string; name: string; isActive?: boolean; userCount?: number }
type Toggle = "dispatchApprovalRequired" | "moqEnforcement" | "creditEnabled";
type Form = Record<"businessName" | "businessState" | "businessGstin" | "businessAddress" | "businessPhone" | "businessEmail" | "businessBankDetails" | "quotationTerms" | "quotationValidityDays", string>;

const SECTIONS: { id: string; label: string; hint: string; icon: LucideIcon }[] = [
  { id: "business", label: "Business profile", hint: "Name, GSTIN, address, contact", icon: Building2 },
  { id: "quotations", label: "Quotations & payments", hint: "Validity, terms, bank details", icon: FileText },
  { id: "operations", label: "Operations", hint: "Dispatch, minimums, credit", icon: Truck },
  { id: "menu", label: "Sidebar menu", hint: "Order and visibility of links", icon: ListOrdered },
  { id: "notifications", label: "Notifications", hint: "Who is told what, and for how long", icon: Bell },
];

const TOGGLES: Record<Toggle, { title: string; description: string }> = {
  dispatchApprovalRequired: { title: "Require dispatch approval", description: "A dispatch can’t be packed or shipped until someone with the “Approve dispatches” permission approves it." },
  moqEnforcement: { title: "Enforce minimum order quantities", description: "Only applies where a minimum is set on a product or variant." },
  creditEnabled: { title: "Customer credit limits", description: "Off by default. When on, orders for customers who have a credit limit are blocked at confirmation if they would exceed it." },
};

const panel = "overflow-hidden rounded-2xl border bg-card shadow-[0_1px_3px_rgb(80_60_160/0.06),0_8px_24px_-12px_rgb(80_60_160/0.10)]";

/** A panel with a heading bar; the settings inside are laid out as rows. */
function Panel({ icon: Icon, title, description, children }: { icon: LucideIcon; title: string; description?: string; children: ReactNode }) {
  return (
    <section className={panel}>
      <header className="flex items-center gap-3 border-b bg-muted/30 px-6 py-4">
        <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-primary/10 text-primary"><Icon className="size-[18px]" /></span>
        <div className="min-w-0"><h2 className="text-sm font-semibold leading-tight">{title}</h2>{description && <p className="mt-0.5 text-xs text-muted-foreground">{description}</p>}</div>
      </header>
      <div className="divide-y">{children}</div>
    </section>
  );
}

/** One setting: what it is on the left, how to change it on the right. */
function Row({ title, description, children, align = "start" }: { title: string; description?: string; children: ReactNode; align?: "start" | "center" }) {
  return (
    <div className={cn("grid gap-x-10 gap-y-3 px-6 py-5 lg:grid-cols-[17rem_minmax(0,1fr)]", align === "center" && "lg:items-center")}>
      <div className="min-w-0"><h3 className="text-sm font-medium">{title}</h3>{description && <p className="mt-1 text-sm leading-relaxed text-muted-foreground">{description}</p>}</div>
      <div className="min-w-0">{children}</div>
    </div>
  );
}

export default function SettingsPage() {
  const canManage = useCan()("settings.settings.manage");
  const { data, loading, refetch } = useFetch<Settings>("/settings");
  const initial = useSearchParams().get("tab");
  const [tab, setTab] = useState(SECTION_IDS.includes(initial ?? "") ? (initial as string) : "business");
  const [pending, setPending] = useState<string | null>(null);
  const [edits, setEdits] = useState<Partial<Form>>({});
  const [saving, setSaving] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});

  const saved: Form | null = data ? {
    businessName: data.businessName, businessState: data.businessState, businessGstin: data.businessGstin, businessAddress: data.businessAddress, businessPhone: data.businessPhone ?? "",
    businessEmail: data.businessEmail ?? "", businessBankDetails: data.businessBankDetails ?? "", quotationTerms: data.quotationTerms ?? "", quotationValidityDays: String(data.quotationValidityDays),
  } : null;
  const f = saved ? { ...saved, ...edits } : null;
  const dirty = !!saved && (Object.keys(edits) as (keyof Form)[]).some((k) => edits[k] !== saved[k]);
  const set = (k: keyof Form) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setEdits((cur) => ({ ...cur, [k]: e.target.value }));
  const go = (id: string) => { setTab(id); writeUrlParams({ tab: id === "business" ? undefined : id }); };

  async function toggle(key: Toggle, value: boolean) {
    setPending(key);
    try {
      await api("PATCH", "/settings", { [key]: value });
      toast.success("Setting saved");
      refetch();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not save setting");
    } finally {
      setPending(null);
    }
  }

  const roles = useFetch<RoleRow[]>(canManage ? "/roles" : null);

  /** Saves at once (these controls have no Save button). */
  async function patchNow(patch: Partial<Settings>, key = "patch") {
    setPending(key);
    try { await api("PATCH", "/settings", patch); toast.success("Saved"); refetch(); }
    catch (e) { toast.error(e instanceof Error ? e.message : "Could not save"); }
    finally { setPending(null); }
  }

  // Sidebar: the current order of each group (the saved order first, anything new after, in default order).
  const arranged = (items: NavItem[]) => {
    const order = data?.menuOrder ?? [];
    const rank = (i: NavItem) => { const k = order.indexOf(i.href); return k < 0 ? Number.MAX_SAFE_INTEGER : k; };
    return items.map((i, k) => ({ i, k })).sort((a, b) => rank(a.i) - rank(b.i) || a.k - b.k).map((x) => x.i);
  };
  function moveLink(group: NavItem[], index: number, dir: -1 | 1) {
    const list = arranged(group);
    const j = index + dir;
    if (j < 0 || j >= list.length) return;
    [list[index], list[j]] = [list[j], list[index]];
    const other = arranged(group === NAV_ITEMS ? NAV_EXTRA : NAV_ITEMS);
    const all = group === NAV_ITEMS ? [...list, ...other] : [...other, ...list];
    void patchNow({ menuOrder: all.map((i) => i.href) }, "menu");
  }
  function toggleLink(href: string, show: boolean) {
    const hidden = new Set(data?.menuHidden ?? []);
    if (show) hidden.delete(href); else hidden.add(href);
    void patchNow({ menuHidden: [...hidden] }, "menu");
  }
  function setRoleReceives(category: string, roleId: string, receives: boolean) {
    const off = { ...(data?.notificationOff ?? {}) };
    const list = new Set(off[category] ?? []);
    if (receives) list.delete(roleId); else list.add(roleId);
    if (list.size) off[category] = [...list]; else delete off[category];
    void patchNow({ notificationOff: off }, `n-${category}-${roleId}`);
  }

  async function save() {
    if (!f) return;
    setErrors({});
    const days = Number(f.quotationValidityDays);
    if (!Number.isInteger(days) || days < 1 || days > 365) { go("quotations"); return setErrors({ quotationValidityDays: "A whole number of days, from 1 to 365" }); }
    setSaving(true);
    try {
      await api("PATCH", "/settings/general", { businessName: f.businessName, businessState: f.businessState, businessGstin: f.businessGstin.toUpperCase(), businessAddress: f.businessAddress, businessPhone: f.businessPhone, businessEmail: f.businessEmail, businessBankDetails: f.businessBankDetails, quotationTerms: f.quotationTerms, quotationValidityDays: days });
      toast.success("Settings saved");
      setEdits({});
      refetch();
    } catch (e) {
      if (e instanceof ApiError && e.fieldErrors.length) setErrors(Object.fromEntries(e.fieldErrors.map((x) => [x.field, x.message])));
      else toast.error(e instanceof Error ? e.message : "Could not save");
    } finally {
      setSaving(false);
    }
  }

  const field = (k: keyof Form, label: string, id: string, o: { hint?: string; max?: number; upper?: boolean; textarea?: boolean; rows?: number; mode?: "tel" | "email" | "numeric"; className?: string; suffix?: string } = {}) => (
    <div className={o.className}>
      <FormField label={label} htmlFor={id} hint={o.hint} error={{ message: errors[k] }}>
        {o.textarea
          ? <Textarea id={id} rows={o.rows ?? 3} maxLength={o.max} disabled={!canManage} value={f![k]} onChange={set(k)} />
          : <div className="relative"><Input id={id} inputMode={o.mode} maxLength={o.max} disabled={!canManage} value={f![k]} onChange={set(k)} className={cn(o.upper && "uppercase", o.suffix && "pr-14")} />{o.suffix && <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-xs text-muted-foreground">{o.suffix}</span>}</div>}
      </FormField>
    </div>
  );

  const toggleRow = (key: Toggle) => (
    <Row key={key} title={TOGGLES[key].title} description={TOGGLES[key].description} align="center">
      <div className="flex items-center gap-3 lg:justify-end">
        <label htmlFor={key} className={cn("rounded-full px-2.5 py-0.5 text-xs font-semibold", data![key] ? "bg-emerald-100 text-emerald-800" : "bg-muted text-muted-foreground")}>{data![key] ? "On" : "Off"}</label>
        <Switch id={key} checked={data![key]} disabled={!canManage || pending === key} onCheckedChange={(v) => toggle(key, v)} />
      </div>
    </Row>
  );

  // Is everything a printed quotation needs filled in?
  const checks = f ? [
    { label: "Business name", ok: !!f.businessName.trim() && f.businessName.trim() !== "Showroom", go: "business" },
    { label: "GSTIN", ok: !!f.businessGstin.trim(), go: "business" },
    { label: "Address", ok: !!f.businessAddress.trim(), go: "business" },
    { label: "Phone", ok: !!f.businessPhone.trim(), go: "business" },
    { label: "Email", ok: !!f.businessEmail.trim(), go: "business" },
    { label: "Bank details", ok: !!f.businessBankDetails.trim(), go: "quotations" },
    { label: "Terms", ok: !!f.quotationTerms.trim(), go: "quotations" },
  ] : [];
  const done = checks.filter((c) => c.ok).length;
  const missing = checks.filter((c) => !c.ok);
  const name = f?.businessName.trim() || "Your business";

  return (
    <>
      <PageHeader title="Settings" description="Business details and rules that change how the system behaves. Every change is recorded in the audit log." />
      {loading && !data ? (
        <div className="grid gap-5"><Skeleton className="h-36 rounded-2xl" /><Skeleton className="h-96 rounded-2xl" /></div>
      ) : data && f && (
        <div className="grid gap-6">
          {/* who this is, and how complete it is */}
          <section className={cn(panel, "p-6")}>
            <div className="flex flex-wrap items-center gap-x-5 gap-y-4">
              <span aria-hidden className="grid size-16 shrink-0 place-items-center rounded-2xl bg-primary text-2xl font-bold text-primary-foreground shadow-sm">{name.charAt(0).toUpperCase()}</span>
              <div className="min-w-0 flex-1">
                <h2 className="truncate text-xl font-semibold leading-tight">{name}</h2>
                <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted-foreground">
                  {f.businessGstin && <span className="font-mono text-xs">GSTIN {f.businessGstin.toUpperCase()}</span>}
                  {f.businessState && <span>{f.businessState}</span>}
                  {!f.businessGstin && !f.businessState && <span>Add your business details so quotations look complete.</span>}
                </p>
              </div>
              <div className="w-full sm:w-64">
                <div className="mb-1.5 flex items-baseline justify-between text-sm"><span className="font-medium">Profile complete</span><span className="font-semibold tabular-nums">{done}<span className="font-normal text-muted-foreground"> / {checks.length}</span></span></div>
                <div className="h-2 overflow-hidden rounded-full bg-muted" role="progressbar" aria-valuenow={done} aria-valuemin={0} aria-valuemax={checks.length} aria-label="Profile complete"><div className="h-full rounded-full bg-primary transition-all" style={{ width: `${(done / Math.max(1, checks.length)) * 100}%` }} /></div>
              </div>
            </div>
            {missing.length > 0 && (
              <p className="mt-4 flex flex-wrap items-center gap-2 border-t pt-4 text-sm text-muted-foreground">
                <CircleAlert className="size-4 text-amber-600" /> Still to fill in:
                {missing.map((c) => <button key={c.label} type="button" onClick={() => go(c.go)} className="rounded-full border border-amber-200 bg-amber-50 px-2.5 py-0.5 text-xs font-medium text-amber-800 hover:bg-amber-100 focus-visible:outline-2 focus-visible:outline-ring">{c.label}</button>)}
              </p>
            )}
          </section>

          {/* sections */}
          <div role="tablist" aria-label="Settings sections" className="-mt-1 flex w-fit max-w-full gap-1 overflow-x-auto rounded-xl bg-muted p-1 [scrollbar-width:none]">
            {SECTIONS.map((x) => (
              <button key={x.id} role="tab" aria-selected={tab === x.id} type="button" onClick={() => go(x.id)}
                className={cn("inline-flex shrink-0 items-center gap-2 rounded-lg px-4 py-1.5 text-sm font-medium text-foreground/60 transition-all hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring", tab === x.id && "bg-background text-foreground shadow-sm")}>
                <x.icon className="size-4" /> {x.label}
              </button>
            ))}
          </div>

          {tab === "business" && (
            <>
              <Panel icon={Building2} title="Business profile" description="Printed at the top of every quotation.">
                <Row title="Identity" description="Your registered name and GST number.">
                  <div className="grid gap-4 sm:grid-cols-2">
                    {field("businessName", "Business name", "s-name", { max: 120 })}
                    {field("businessGstin", "GSTIN", "s-gstin", { max: 15, upper: true, hint: "15 letters and digits" })}
                  </div>
                </Row>
                <Row title="Tax state" description="Decides whether GST is split into CGST + SGST or charged as IGST.">
                  <div className="max-w-sm">{field("businessState", "State", "s-state", { max: 60, hint: "Where you are registered for GST" })}</div>
                </Row>
                <Row title="Contact" description="How customers reach you from a quotation.">
                  <div className="grid gap-4 sm:grid-cols-2">
                    {field("businessPhone", "Phone", "s-phone", { max: 30, mode: "tel" })}
                    {field("businessEmail", "Email", "s-email", { max: 100, mode: "email" })}
                  </div>
                </Row>
                <Row title="Address" description="Shown under your name on quotations and invoices.">
                  {field("businessAddress", "Address", "s-addr", { max: 300, textarea: true, rows: 3 })}
                </Row>
              </Panel>
              <Panel icon={Globe} title="Region" description="Fixed for now. Dates, reports and amounts use these.">
                <Row title="Currency and time" description="Cannot be changed.">
                  <dl className="grid gap-3 text-sm sm:grid-cols-2">
                    <div className="rounded-xl bg-muted/40 px-4 py-3"><dt className="text-xs text-muted-foreground">Currency</dt><dd className="mt-0.5 flex items-center gap-1.5 font-medium">{data.defaultCurrency} (₹) <Lock className="size-3 text-muted-foreground" /></dd></div>
                    <div className="rounded-xl bg-muted/40 px-4 py-3"><dt className="text-xs text-muted-foreground">Timezone</dt><dd className="mt-0.5 flex items-center gap-1.5 font-medium">{data.businessTimezone} <Lock className="size-3 text-muted-foreground" /></dd></div>
                  </dl>
                </Row>
              </Panel>
            </>
          )}

          {tab === "quotations" && (
            <>
              <Panel icon={FileText} title="Quotation defaults" description="Used for every new quotation. Your team can still change them on each one.">
                <Row title="Validity" description="A new quotation expires this many days after it is made.">
                  <div className="grid max-w-sm gap-3">
                    {field("quotationValidityDays", "Valid for", "s-days", { mode: "numeric", max: 3, suffix: "days" })}
                    <div className="flex flex-wrap gap-1.5" role="group" aria-label="Validity shortcuts">
                      {[7, 15, 30, 60].map((d) => (
                        <button key={d} type="button" disabled={!canManage} onClick={() => setEdits((cur) => ({ ...cur, quotationValidityDays: String(d) }))}
                          className={cn("rounded-full border px-3 py-1 text-xs font-medium transition-colors hover:bg-muted disabled:opacity-50", f.quotationValidityDays === String(d) && "border-primary bg-primary/10 text-primary")}>{d} days</button>
                      ))}
                    </div>
                  </div>
                </Row>
                <Row title="Terms & conditions" description="Printed at the bottom of every quotation. One point per line.">
                  {field("quotationTerms", "Terms", "s-terms", { max: 1500, textarea: true, rows: 6 })}
                </Row>
              </Panel>
              <Panel icon={Landmark} title="Payment details" description="So customers know where to send the advance.">
                <Row title="Bank details" description="Account name, number, IFSC and UPI.">
                  {field("businessBankDetails", "Bank details", "s-bank", { max: 400, textarea: true, rows: 4 })}
                </Row>
              </Panel>
            </>
          )}

          {tab === "operations" && (
            <>
              <Panel icon={Truck} title="Dispatch" description="How goods leave the showroom.">{toggleRow("dispatchApprovalRequired")}</Panel>
              <Panel icon={ShoppingCart} title="Orders & credit" description="Rules applied when an order is confirmed.">{toggleRow("creditEnabled")}</Panel>
              <p className="flex items-center gap-2 px-1 text-xs text-muted-foreground"><Info className="size-3.5 shrink-0" /> These switches save as soon as you change them.</p>
            </>
          )}

          {tab === "menu" && (
            <>
              {[{ title: "Main menu", items: NAV_ITEMS, hint: "The links at the top of the sidebar." }, { title: "More", items: NAV_EXTRA, hint: "The links under the divider." }].map((g) => {
                const list = arranged(g.items);
                return (
                  <Panel key={g.title} icon={ListOrdered} title={g.title} description={g.hint}>
                    <ul className="divide-y">
                      {list.map((i, k) => {
                        const shown = !(data.menuHidden ?? []).includes(i.href);
                        const locked = i.href === "/settings";
                        return (
                          <li key={i.href} className={cn("flex items-center gap-3 px-6 py-3", !shown && "bg-muted/30")}>
                            <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-primary/10 text-primary"><i.icon className="size-4" /></span>
                            <div className="min-w-0 flex-1"><p className={cn("text-sm font-medium", !shown && "text-muted-foreground line-through")}>{i.label}</p>{locked && <p className="text-xs text-muted-foreground">Always shown, so you can never lock yourself out</p>}</div>
                            <div className="flex items-center gap-1">
                              <Button type="button" variant="ghost" size="icon-sm" aria-label={`Move ${i.label} up`} disabled={!canManage || k === 0 || pending === "menu"} onClick={() => moveLink(g.items, k, -1)}><ArrowUp /></Button>
                              <Button type="button" variant="ghost" size="icon-sm" aria-label={`Move ${i.label} down`} disabled={!canManage || k === list.length - 1 || pending === "menu"} onClick={() => moveLink(g.items, k, 1)}><ArrowDown /></Button>
                              <span className="ml-2 flex items-center gap-2 text-xs text-muted-foreground">{shown ? <Eye className="size-4" /> : <EyeOff className="size-4" />}
                                <Switch aria-label={`Show ${i.label}`} checked={shown} disabled={!canManage || locked || pending === "menu"} onCheckedChange={(v) => toggleLink(i.href, v)} />
                              </span>
                            </div>
                          </li>
                        );
                      })}
                    </ul>
                  </Panel>
                );
              })}
              <div className="flex flex-wrap items-center justify-between gap-3 px-1">
                <p className="flex items-center gap-2 text-xs text-muted-foreground"><Info className="size-3.5 shrink-0" /> Applies to everyone. People still only see the links their role allows. Changes save at once.</p>
                <Button variant="outline" size="sm" disabled={!canManage || pending === "menu" || (!(data.menuOrder ?? []).length && !(data.menuHidden ?? []).length)} onClick={() => patchNow({ menuOrder: [], menuHidden: [] }, "menu")}><RotateCcw /> Reset to default</Button>
              </div>
            </>
          )}

          {tab === "notifications" && (
            <>
              <Panel icon={Bell} title="How long they stay" description="Notifications disappear on their own after this many days.">
                <Row title="Keep notifications for" description="Anything older is removed from everyone's list." align="center">
                  <div className="max-w-xs">
                    <Select items={RETENTION_CHOICES.map((d) => ({ value: String(d), label: d === 1 ? "1 day" : `${d} days` }))} value={String(data.notificationRetentionDays)} disabled={!canManage || pending === "retention"} onValueChange={(v) => v && patchNow({ notificationRetentionDays: Number(v) }, "retention")}>
                      <SelectTrigger aria-label="Keep notifications for" className="w-full"><SelectValue /></SelectTrigger>
                      <SelectContent>{RETENTION_CHOICES.map((d) => <SelectItem key={d} value={String(d)}>{d === 1 ? "1 day" : `${d} days`}</SelectItem>)}</SelectContent>
                    </Select>
                  </div>
                </Row>
              </Panel>

              <Panel icon={Bell} title="Who is told what" description="Switch a kind of notification off for a role. Someone with several roles still gets it if any one of them has it on.">
                {!canManage ? <p className="px-6 py-5 text-sm text-muted-foreground">Only people who can change settings see this.</p> : roles.loading && !roles.data ? <div className="p-6"><Skeleton className="h-40 rounded-xl" /></div> : roles.error ? <p role="alert" className="px-6 py-5 text-sm text-destructive">{roles.error}</p> : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-sm">
                      <thead><tr className="bg-muted/40 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground"><th className="px-6 py-3 text-left">Notification</th>{(roles.data ?? []).filter((r) => r.isActive !== false).map((r) => <th key={r._id} className="whitespace-nowrap px-4 py-3 text-center">{r.name}</th>)}</tr></thead>
                      <tbody className="divide-y">
                        {NOTIFICATION_CATEGORIES.map((c) => (
                          <tr key={c.id} className="hover:bg-primary/[0.03]">
                            <td className="px-6 py-3.5"><p className="font-medium">{c.label}</p><p className="text-xs text-muted-foreground">{c.hint}</p></td>
                            {(roles.data ?? []).filter((r) => r.isActive !== false).map((r) => {
                              const on = !(data.notificationOff?.[c.id] ?? []).includes(r._id);
                              return <td key={r._id} className="px-4 py-3.5 text-center"><Switch aria-label={`${r.name}: ${c.label}`} checked={on} disabled={pending === `n-${c.id}-${r._id}`} onCheckedChange={(v) => setRoleReceives(c.id, r._id, v)} /></td>;
                            })}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </Panel>
              <p className="flex items-center gap-2 px-1 text-xs text-muted-foreground"><Info className="size-3.5 shrink-0" /> Changes save at once and apply to notifications created from now on. Approvals and other system messages are always delivered. Email and WhatsApp delivery will be added later.</p>
            </>
          )}

          {!canManage && <p className="flex items-center gap-2 px-1 text-sm text-muted-foreground"><Lock className="size-4" /> You can view these settings but not change them.</p>}
        </div>
      )}

      {/* Appears only when there is something to save, and stays in view. */}
      {canManage && dirty && (
        <div className="sticky bottom-[max(1rem,env(safe-area-inset-bottom))] z-20 mt-6 flex justify-center px-2">
          <div role="status" className="flex w-full max-w-2xl flex-wrap items-center justify-between gap-3 rounded-2xl border bg-card/95 p-3 pl-5 shadow-[0_10px_30px_rgb(80_60_160/0.2)] backdrop-blur">
            <p className="text-sm font-medium">You have unsaved changes</p>
            <div className="flex items-center gap-2">
              <Button variant="ghost" onClick={() => { setEdits({}); setErrors({}); }} disabled={saving}>Discard</Button>
              <Button onClick={save} disabled={saving}>{saving && <Loader2 className="animate-spin" />} Save changes</Button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}

const SECTION_IDS = SECTIONS.map((s) => s.id);
