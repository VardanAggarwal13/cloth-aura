import type { Metadata } from "next";
import type { ReactNode } from "react";

// Server-side layout whose only job is the browser-tab title (the pages themselves are client components).
export const metadata: Metadata = { title: "Roles & Permissions" };

export default function Layout({ children }: { children: ReactNode }) {
  return children;
}
