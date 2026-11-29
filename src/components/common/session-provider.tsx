"use client";

import { createContext, useContext, type ReactNode } from "react";
import type { Me } from "@/modules/permissions/me";

const SessionContext = createContext<Me | null>(null);

export function SessionProvider({ me, children }: { me: Me; children: ReactNode }) {
  return <SessionContext.Provider value={me}>{children}</SessionContext.Provider>;
}

export function useMe() {
  const me = useContext(SessionContext);
  if (!me) throw new Error("useMe must be used inside the dashboard layout");
  return me;
}

/** UI-only check. The backend independently enforces every permission. */
export function useCan() {
  const { permissions } = useMe();
  return (key: string) => permissions.some((p) => p.key === key);
}

export function PermissionGate({ permission, children, fallback = null }: { permission: string; children: ReactNode; fallback?: ReactNode }) {
  const can = useCan();
  return can(permission) ? <>{children}</> : <>{fallback}</>;
}
