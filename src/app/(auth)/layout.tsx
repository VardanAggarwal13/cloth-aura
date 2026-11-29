import type { Metadata } from "next";
import type { ReactNode } from "react";

// Server-side layout whose only job is the browser-tab title (the login page itself is a client component).
export const metadata: Metadata = { title: "Sign in" };

export default function Layout({ children }: { children: ReactNode }) {
  return children;
}
