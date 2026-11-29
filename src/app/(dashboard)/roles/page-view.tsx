"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Loader2, Lock, Plus, Save, Search, ShieldCheck, Users } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { PageHeader } from "@/components/common/page-header";
import { useCan } from "@/components/common/session-provider";
import { api } from "@/lib/api/client";
import { cn } from "@/lib/utils";

interface RoleRow { _id: string; name: string; description?: string; isActive: boolean; isSystem: boolean; permissionCount: number; userCount: number }
interface PermDef { key: string; module: string; label: string; scoped: boolean }
type Scope = "own" | "assigned" | "department" | "branch" | "all";
type Grants = Record<string, Scope>;

const SCOPE_ITEMS: { value: Scope; label: string }[] = [
  { value: "own", label: "Own records" },
  { value: "assigned", label: "Assigned to them" },
  { value: "department", label: "Their department" },
  { value: "all", label: "Everything" },
];
const titleCase = (s: string) => s.replace(/_/g, " ").replace(/^\w/, (c) => c.toUpperCase());
const TONES = ["bg-violet-100 text-violet-700", "bg-sky-100 text-sky-700", "bg-emerald-100 text-emerald-700", "bg-amber-100 text-amber-800", "bg-rose-100 text-rose-700", "bg-indigo-100 text-indigo-700"];
const toneOf = (name: string) => TONES[[...name].reduce((a, c) => a + c.charCodeAt(0), 0) % TONES.length];
const panel = "rounded-2xl border bg-card shadow-[0_1px_3px_rgb(80_60_160/0.06),0_8px_24px_-12px_rgb(80_60_160/0.10)]";

export default function RolesPage() {
  const canManage = useCan()("roles.role.manage");
  const [roles, setRoles] = useState<RoleRow[] | null>(null);
  const [catalogue, setCatalogue] = useState<PermDef[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [grants, setGrants] = useState<Grants>({});
  const [saved, setSaved] = useState<Grants>({});
  const [loadedFor, setLoadedFor] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [newName, setNewName] = useState("");
  const [q, setQ] = useState("");

  const loadRoles = useCallback(async () => {
    const r = await api<RoleRow[]>("GET", "/roles");
    setRoles(r.data);
    setActiveId((cur) => cur ?? r.data[0]?._id ?? null);
  }, []);

  useEffect(() => {
    api<RoleRow[]>("GET", "/roles")
      .then((r) => {
        setRoles(r.data);
        setActiveId((cur) => cur ?? r.data[0]?._id ?? null);
      })
      .catch((e) => toast.error(e.message));
    api<{ permissions: PermDef[] }>("GET", "/permissions").then((r) => setCatalogue(r.data.permissions)).catch((e) => toast.error(e.message));
  }, []);

  useEffect(() => {
    if (!activeId) return;
    api<{ key: string; scope: Scope }[]>("GET", `/roles/${activeId}/permissions`)
      .then((r) => {
        const g = Object.fromEntries(r.data.map((p) => [p.key, p.scope])) as Grants;
        setGrants(g);
        setSaved(g);
        setLoadedFor(activeId);
      })
      .catch((e) => toast.error(e.message));
  }, [activeId]);

  const modules = useMemo(() => {
    const m = new Map<string, PermDef[]>();
    for (const p of catalogue) m.set(p.module, [...(m.get(p.module) ?? []), p]);
    return [...m];
  }, [catalogue]);

  const needle = q.trim().toLowerCase();
  const shown = useMemo(() => modules
    .map(([module, perms]) => [module, needle ? perms.filter((p) => `${p.label} ${module}`.toLowerCase().includes(needle)) : perms] as [string, PermDef[]])
    .filter(([, perms]) => perms.length), [modules, needle]);

  const loadingGrants = loadedFor !== activeId;
  const dirty = JSON.stringify(grants) !== JSON.stringify(saved);
  const active = roles?.find((r) => r._id === activeId);
  const granted = Object.keys(grants).length;

  const setModule = (perms: PermDef[], on: boolean) =>
    setGrants((g) => { const next = { ...g }; for (const p of perms) { if (on) next[p.key] ??= "all"; else delete next[p.key]; } return next; });

  async function save() {
    setSaving(true);
    try {
      await api("PUT", `/roles/${activeId}/permissions`, { permissions: Object.entries(grants).map(([key, scope]) => ({ key, scope })) });
      setSaved(grants);
      toast.success("Permissions saved. They apply on the user’s next request.");
      loadRoles();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not save permissions");
    } finally {
      setSaving(false);
    }
  }

  async function addRole() {
    if (newName.trim().length < 2) return;
    try {
      const r = await api<RoleRow>("POST", "/roles", { name: newName });
      setNewName("");
      setActiveId(r.data._id);
      await loadRoles();
      toast.success("Role created. Now choose what it can do.");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not create role");
    }
  }

  return (
    <>
      <PageHeader title="Roles & permissions" description="Decide what each role can see and do, and how much data it covers. Changes apply the next time that person loads a page." />
      <div className="grid items-start gap-6 lg:grid-cols-[18rem_minmax(0,1fr)]">
        {/* roles */}
        <aside className="grid content-start gap-2.5 lg:sticky lg:top-4">
          <p className="px-1 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">Roles</p>
          {!roles && Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-16 rounded-2xl" />)}
          {roles?.map((r) => (
            <button key={r._id} type="button" onClick={() => setActiveId(r._id)} aria-pressed={r._id === activeId}
              className={cn("flex items-center gap-3 rounded-2xl border bg-card p-3.5 text-left shadow-[0_1px_3px_rgb(80_60_160/0.05)] transition-all hover:border-primary/40 focus-visible:outline-2 focus-visible:outline-ring", r._id === activeId && "border-primary bg-primary/5 ring-1 ring-primary/30")}>
              <span aria-hidden className={cn("grid size-10 shrink-0 place-items-center rounded-xl text-sm font-bold", toneOf(r.name))}>{r.name.trim().charAt(0).toUpperCase()}</span>
              <span className="min-w-0 flex-1">
                <span className="flex items-center gap-2"><span className="truncate text-sm font-semibold">{r.name}</span>{!r.isActive && <span className="rounded-full bg-muted px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground">Inactive</span>}{r.isSystem && <Lock className="size-3 shrink-0 text-muted-foreground" aria-label="System role" />}</span>
                <span className="mt-0.5 flex items-center gap-3 text-xs text-muted-foreground"><span className="flex items-center gap-1"><ShieldCheck className="size-3" />{r.permissionCount}</span><span className="flex items-center gap-1"><Users className="size-3" />{r.userCount}</span></span>
              </span>
            </button>
          ))}
          {canManage && (
            <div className="mt-1 flex items-center gap-2 rounded-2xl border border-dashed bg-muted/20 p-2">
              <Input aria-label="New role name" placeholder="New role name" value={newName} onChange={(e) => setNewName(e.target.value)} onKeyDown={(e) => e.key === "Enter" && addRole()} className="border-0 bg-transparent shadow-none focus-visible:ring-0" />
              <Button size="icon" aria-label="Add role" disabled={newName.trim().length < 2} onClick={addRole}><Plus /></Button>
            </div>
          )}
        </aside>

        {/* permissions */}
        <div className="grid min-w-0 gap-5">
          <section className={cn(panel, "p-5")}>
            <div className="flex flex-wrap items-center gap-4">
              <span aria-hidden className={cn("grid size-14 shrink-0 place-items-center rounded-2xl text-xl font-bold", toneOf(active?.name ?? "?"))}>{(active?.name ?? "?").trim().charAt(0).toUpperCase()}</span>
              <div className="min-w-0 flex-1">
                <h2 className="truncate text-lg font-semibold leading-tight">{active?.name ?? "Select a role"}</h2>
                <p className="mt-0.5 text-sm text-muted-foreground">{active?.description || "Switch permissions on to give this role access."}</p>
              </div>
              <dl className="flex gap-6 text-center">
                <div><dt className="text-xs text-muted-foreground">Permissions</dt><dd className="text-xl font-semibold tabular-nums">{loadingGrants ? "—" : granted}<span className="text-sm font-normal text-muted-foreground"> / {catalogue.length}</span></dd></div>
                <div><dt className="text-xs text-muted-foreground">People</dt><dd className="text-xl font-semibold tabular-nums">{active?.userCount ?? "—"}</dd></div>
              </dl>
            </div>
            <div className="relative mt-5">
              <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input aria-label="Search permissions" placeholder="Search permissions, for example “orders” or “delete”" value={q} onChange={(e) => setQ(e.target.value)} className="pl-9" />
            </div>
          </section>

          {loadingGrants ? (
            <div className="grid gap-4 md:grid-cols-2">{Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-48 rounded-2xl" />)}</div>
          ) : shown.length === 0 ? (
            <p className={cn(panel, "p-10 text-center text-sm text-muted-foreground")}>No permission matches “{q}”.</p>
          ) : (
            <div className="grid gap-4 xl:grid-cols-2">
              {shown.map(([module, perms]) => {
                const all = modules.find(([m]) => m === module)?.[1] ?? perms;
                const on = all.filter((p) => p.key in grants).length;
                return (
                  <section key={module} className={cn(panel, "overflow-hidden")}>
                    <header className="flex items-center justify-between gap-3 border-b bg-muted/30 px-5 py-3">
                      <div className="flex items-center gap-2.5"><h3 className="text-sm font-semibold">{titleCase(module)}</h3><span className={cn("rounded-full px-2 py-0.5 text-[11px] font-semibold tabular-nums", on === all.length ? "bg-emerald-100 text-emerald-800" : on ? "bg-primary/10 text-primary" : "bg-muted text-muted-foreground")}>{on}/{all.length}</span></div>
                      {canManage && <div className="flex gap-1 text-xs font-medium"><button type="button" className="rounded-md px-2 py-1 text-primary hover:bg-primary/10" onClick={() => setModule(all, true)}>All</button><button type="button" className="rounded-md px-2 py-1 text-muted-foreground hover:bg-muted" onClick={() => setModule(all, false)}>None</button></div>}
                    </header>
                    <ul className="divide-y">
                      {perms.map((p) => {
                        const has = p.key in grants;
                        return (
                          <li key={p.key} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 px-5 py-3">
                            <label htmlFor={`perm-${p.key}`} className={cn("flex min-w-0 flex-1 items-center gap-3 text-sm", has ? "font-medium" : "text-muted-foreground")}>
                              <Switch id={`perm-${p.key}`} disabled={!canManage} checked={has} onCheckedChange={(c) => setGrants((g) => { const next = { ...g }; if (c) next[p.key] = "all"; else delete next[p.key]; return next; })} />
                              <span className="truncate">{p.label}</span>
                            </label>
                            {has && p.scoped && (
                              <Select items={SCOPE_ITEMS} value={grants[p.key]} onValueChange={(v) => setGrants((g) => ({ ...g, [p.key]: v as Scope }))} disabled={!canManage}>
                                <SelectTrigger aria-label={`Data scope for ${p.label}`} className="h-8 w-44"><SelectValue /></SelectTrigger>
                                <SelectContent>{SCOPE_ITEMS.map((s) => <SelectItem key={s.value} value={s.value}>{s.label}</SelectItem>)}</SelectContent>
                              </Select>
                            )}
                          </li>
                        );
                      })}
                    </ul>
                  </section>
                );
              })}
            </div>
          )}
          {!canManage && <p className="flex items-center gap-2 px-1 text-sm text-muted-foreground"><Lock className="size-4" /> You can view roles but not change them.</p>}
        </div>
      </div>

      {canManage && dirty && (
        <div className="sticky bottom-[max(1rem,env(safe-area-inset-bottom))] z-20 mt-6 flex justify-center px-2">
          <div role="status" className="flex w-full max-w-2xl flex-wrap items-center justify-between gap-3 rounded-2xl border bg-card/95 p-3 pl-5 shadow-[0_10px_30px_rgb(80_60_160/0.2)] backdrop-blur">
            <p className="text-sm font-medium">Unsaved changes to “{active?.name}”</p>
            <div className="flex items-center gap-2">
              <Button variant="ghost" disabled={saving} onClick={() => setGrants(saved)}>Discard</Button>
              <Button onClick={save} disabled={saving}>{saving ? <Loader2 className="animate-spin" /> : <Save />} Save changes</Button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
