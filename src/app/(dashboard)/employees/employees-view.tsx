"use client";

import { useEffect, useMemo, useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { Loader2, Plus } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Sheet, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { DataTable, type AppColumn } from "@/components/common/data-table";
import { PageHeader } from "@/components/common/page-header";
import { PermissionGate, useCan, useMe } from "@/components/common/session-provider";
import { SearchInput } from "@/components/common/search-input";
import { StatusBadge } from "@/components/common/status-badge";
import { FormField, applyServerErrors } from "@/components/forms/form-field";
import { useList, type ListInitialData } from "@/hooks/use-list";
import { api } from "@/lib/api/client";

interface EmployeeRow {
  _id: string;
  name: string;
  email: string;
  mobile?: string;
  status: "active" | "inactive";
  attendanceRequired?: boolean;
  roles: { id: string; name: string }[];
}
interface RoleRow {
  _id: string;
  name: string;
  isActive: boolean;
}

const schema = z.object({
  name: z.string().trim().min(2, "Enter at least 2 characters"),
  email: z.string().trim().email("Enter a valid email"),
  password: z.string().min(8, "At least 8 characters"),
});
type Values = z.infer<typeof schema>;

function EmployeeForm({ open, onOpenChange, onSaved }: { open: boolean; onOpenChange: (o: boolean) => void; onSaved: () => void }) {
  const [roles, setRoles] = useState<RoleRow[]>([]);
  const [selected, setSelected] = useState<string[]>([]);
  const [departments, setDepartments] = useState<{ _id: string; name: string }[]>([]);
  const [departmentId, setDepartmentId] = useState<string | null>(null);
  const [attendanceRequired, setAttendanceRequired] = useState(false);
  const [newDept, setNewDept] = useState("");
  const { register, handleSubmit, reset, setError, formState: { errors, isSubmitting } } = useForm<Values>({ resolver: zodResolver(schema) });

  useEffect(() => {
    if (!open) return;
    api<RoleRow[]>("GET", "/roles").then((r) => setRoles(r.data.filter((x) => x.isActive))).catch(() => toast.error("Could not load roles"));
    api<{ _id: string; name: string }[]>("GET", "/departments").then((r) => setDepartments(r.data)).catch(() => undefined);
  }, [open]);

  async function addDepartment() {
    if (newDept.trim().length < 2) return;
    try {
      const r = await api<{ _id: string; name: string }>("POST", "/departments", { name: newDept });
      setDepartments((d) => [...d, r.data]);
      setDepartmentId(r.data._id);
      setNewDept("");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not add the department");
    }
  }

  async function onSubmit(v: Values) {
    try {
      await api("POST", "/employees", { ...v, roleIds: selected, departmentId: departmentId ?? undefined, attendanceRequired });
      toast.success("Employee created");
      reset();
      setSelected([]);
      setDepartmentId(null);
      setAttendanceRequired(false);
      onOpenChange(false);
      onSaved();
    } catch (e) {
      if (!applyServerErrors(e, setError)) toast.error(e instanceof Error ? e.message : "Could not create employee");
    }
  }

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent className="data-[side=right]:w-full overflow-y-auto data-[side=right]:sm:max-w-md">
        <SheetHeader>
          <SheetTitle>New employee</SheetTitle>
          <SheetDescription>They sign in with this email and the temporary password you set.</SheetDescription>
        </SheetHeader>
        <form onSubmit={handleSubmit(onSubmit)} noValidate className="grid gap-4 px-4">
          <FormField label="Full name" htmlFor="name" error={errors.name} required><Input id="name" {...register("name")} /></FormField>
          <FormField label="Email" htmlFor="email" error={errors.email} required><Input id="email" type="email" autoComplete="off" {...register("email")} /></FormField>
          <FormField label="Temporary password" htmlFor="password" error={errors.password} required><Input id="password" type="password" autoComplete="new-password" {...register("password")} /></FormField>
          <FormField label="Department" htmlFor="emp-dept" hint="Used by roles whose data access is limited to a department">
            <Select items={departments.map((d) => ({ value: d._id, label: d.name }))} value={departmentId} onValueChange={setDepartmentId}>
              <SelectTrigger id="emp-dept" className="w-full"><SelectValue placeholder="No department" /></SelectTrigger>
              <SelectContent>{departments.map((d) => <SelectItem key={d._id} value={d._id}>{d.name}</SelectItem>)}</SelectContent>
            </Select>
            <div className="mt-1 flex gap-2"><Input aria-label="New department name" placeholder="Or add a new department" value={newDept} onChange={(e) => setNewDept(e.target.value)} /><Button type="button" variant="outline" onClick={addDepartment}>Add</Button></div>
          </FormField>
          <div className="flex items-start gap-2.5 rounded-xl border bg-muted/30 p-3">
            <Checkbox id="emp-attendance" className="mt-0.5" checked={attendanceRequired} onCheckedChange={(c) => setAttendanceRequired(!!c)} />
            <div><Label htmlFor="emp-attendance" className="font-medium">Attendance required</Label><p className="mt-0.5 text-xs text-muted-foreground">This employee checks in and out from their own dashboard, and their attendance is recorded for salary.</p></div>
          </div>
          <fieldset className="grid gap-2">
            <legend className="mb-1 text-sm font-medium">Roles</legend>
            {roles.map((r) => (
              <div key={r._id} className="flex items-center gap-2">
                <Checkbox id={`role-${r._id}`} checked={selected.includes(r._id)} onCheckedChange={(c) => setSelected((s) => (c ? [...s, r._id] : s.filter((x) => x !== r._id)))} />
                <Label htmlFor={`role-${r._id}`} className="font-normal">{r.name}</Label>
              </div>
            ))}
            <p className="text-xs text-muted-foreground">With no role, the employee can sign in but can’t access anything.</p>
          </fieldset>
          <SheetFooter className="px-0">
            <Button type="submit" disabled={isSubmitting}>{isSubmitting && <Loader2 className="animate-spin" />} Create employee</Button>
          </SheetFooter>
        </form>
      </SheetContent>
    </Sheet>
  );
}

/** Change the roles of an existing employee. Only offered to the Owner; the server enforces it too (roles.role.manage, and nobody can change their own roles). */
function RolesSheet({ employee, onClose, onSaved }: { employee: EmployeeRow; onClose: () => void; onSaved: () => void }) {
  const [roles, setRoles] = useState<RoleRow[]>([]);
  const [selected, setSelected] = useState<string[] | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let live = true;
    Promise.all([api<RoleRow[]>("GET", "/roles"), api<string[]>("GET", `/users/${employee._id}/roles`)])
      .then(([all, mine]) => { if (!live) return; setRoles(all.data.filter((r) => r.isActive)); setSelected(mine.data.map(String)); })
      .catch(() => { if (live) { toast.error("Could not load the roles"); onClose(); } });
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- load once per employee (the sheet is remounted for each)
  }, [employee._id]);

  async function save() {
    if (!selected) return;
    setSaving(true);
    try {
      await api("PUT", `/users/${employee._id}/roles`, { roleIds: selected });
      toast.success(`Roles updated for ${employee.name}`);
      onSaved();
      onClose();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not update the roles");
      setSaving(false);
    }
  }

  return (
    <Sheet open onOpenChange={(o) => { if (!o) onClose(); }}>
      <SheetContent className="data-[side=right]:w-full overflow-y-auto data-[side=right]:sm:max-w-md">
        <SheetHeader>
          <SheetTitle>Roles for {employee.name}</SheetTitle>
          <SheetDescription>{employee.email}. Changes apply the next time they open a page.</SheetDescription>
        </SheetHeader>
        <div className="grid gap-2 px-4">
          {!selected ? <p className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="size-4 animate-spin" /> Loading…</p> : roles.map((r) => (
            <div key={r._id} className="flex items-center gap-2 pointer-coarse:py-1.5">
              <Checkbox id={`er-${r._id}`} checked={selected.includes(r._id)} onCheckedChange={(c) => setSelected((cur) => (c ? [...(cur ?? []), r._id] : (cur ?? []).filter((x) => x !== r._id)))} />
              <Label htmlFor={`er-${r._id}`} className="font-normal">{r.name}</Label>
            </div>
          ))}
          {selected && <p className="text-xs text-muted-foreground">With no role, the employee can sign in but can&apos;t access anything.</p>}
        </div>
        <SheetFooter className="px-4">
          <Button className="pointer-coarse:h-11" onClick={save} disabled={!selected || saving}>{saving && <Loader2 className="animate-spin" />} Save roles</Button>
        </SheetFooter>
      </SheetContent>
    </Sheet>
  );
}

/** Accounts that are not shown in this list. */
const HIDDEN_EMAILS = ["vardanaggarwal13@gmail.com"];

export function EmployeesPage({ initial }: { initial?: ListInitialData<EmployeeRow> }) {
  const list = useList<EmployeeRow>("/employees", { initialSort: "name", initial });
  const [open, setOpen] = useState(false);
  const canManage = useCan()("employees.employee.manage");
  const me = useMe();
  const myId = me.user.id;
  // Changing roles later is for the Owner only (the server needs roles.role.manage as well).
  const canEditRoles = useCan()("roles.role.manage") && me.roles.some((r) => /^owner$/i.test(r.name));
  const [editRoles, setEditRoles] = useState<EmployeeRow | null>(null);
  const refetch = list.refetch;
  const rows = useMemo(() => list.rows.filter((e) => !HIDDEN_EMAILS.includes(e.email.toLowerCase())), [list.rows]);
  const hiddenCount = list.rows.length - rows.length;

  const columns = useMemo<AppColumn<EmployeeRow>[]>(() => {
    async function toggle(e: EmployeeRow) {
      const next = e.status === "active" ? "inactive" : "active";
      try {
        await api("PATCH", `/employees/${e._id}`, { status: next });
        toast.success(next === "inactive" ? "Employee deactivated and signed out" : "Employee reactivated");
        refetch();
      } catch (err) {
        toast.error(err instanceof Error ? err.message : "Could not update employee");
      }
    }
    async function setAttendance(e: EmployeeRow, value: boolean) {
      try {
        await api("PATCH", `/employees/${e._id}`, { attendanceRequired: value });
        toast.success(value ? `${e.name} must now mark attendance` : `${e.name} no longer needs to mark attendance`);
        refetch();
      } catch (err) {
        toast.error(err instanceof Error ? err.message : "Could not update attendance setting");
      }
    }
    return [
    { accessorKey: "name", header: "Employee", cell: ({ row }) => (<div><div className="flex items-center gap-2 font-medium">{row.original.name}{row.original._id === myId && <Badge className="px-1.5 py-0 text-[10px]">You</Badge>}</div><div className="text-xs text-muted-foreground">{row.original.email}</div></div>) },
    { id: "roles", header: "Roles", cell: ({ row }) => row.original.roles.length ? <div className="flex flex-wrap gap-1">{row.original.roles.map((r) => <Badge key={r.id} variant="outline">{r.name}</Badge>)}</div> : <span className="text-muted-foreground">None</span> },
    {
      id: "attendance",
      header: "Attendance",
      cell: ({ row }) => {
        const e = row.original;
        return canManage ? (
          <label className="flex w-fit cursor-pointer items-center gap-2 text-sm">
            <Checkbox checked={!!e.attendanceRequired} onCheckedChange={(c) => setAttendance(e, !!c)} aria-label={`Attendance required for ${e.name}`} />
            <span className={e.attendanceRequired ? "" : "text-muted-foreground"}>{e.attendanceRequired ? "Required" : "Not required"}</span>
          </label>
        ) : <span className={e.attendanceRequired ? "" : "text-muted-foreground"}>{e.attendanceRequired ? "Required" : "Not required"}</span>;
      },
    },
    { accessorKey: "status", header: "Status", cell: ({ row }) => <StatusBadge status={row.original.status} /> },
    {
      id: "actions",
      header: "",
      cell: ({ row }) =>
        row.original._id === myId ? (
          <span className="whitespace-nowrap text-xs text-muted-foreground" title="You can't deactivate or change the roles of your own account">Your account</span>
        ) : canManage || canEditRoles ? (
          <div className="flex justify-end gap-1">
            {canEditRoles && <Button variant="ghost" size="sm" className="pointer-coarse:h-11" onClick={() => setEditRoles(row.original)}>Roles</Button>}
            {canManage && <Button variant="ghost" size="sm" className="pointer-coarse:h-11" onClick={() => toggle(row.original)}>{row.original.status === "active" ? "Deactivate" : "Reactivate"}</Button>}
          </div>
        ) : null,
    },
    ];
  }, [canManage, canEditRoles, myId, refetch]);

  return (
    <>
      <PageHeader title="Employees" description="Staff accounts. Roles are assigned here; what each role can do is set under Roles & permissions."
        actions={<PermissionGate permission="employees.employee.manage"><Button onClick={() => setOpen(true)}><Plus /> New employee</Button></PermissionGate>} />
      <div className="mb-4"><SearchInput value={list.searchInput} onChange={list.setSearchInput} placeholder="Search name or email" /></div>
      <DataTable columns={columns} data={rows} loading={list.loading} error={list.error} onRetry={list.refetch} page={list.page} totalPages={list.totalPages} total={Math.max(0, list.total - hiddenCount)} onPageChange={list.setPage} pageSize={list.limit} onPageSizeChange={list.setLimit} emptyTitle="No employees found" />
      <EmployeeForm open={open} onOpenChange={setOpen} onSaved={list.refetch} />
      {editRoles && <RolesSheet key={editRoles._id} employee={editRoles} onClose={() => setEditRoles(null)} onSaved={list.refetch} />}
    </>
  );
}
