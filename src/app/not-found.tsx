import Link from "next/link";
import { HangerMark } from "@/components/common/brand-logo";

export default function NotFound() {
  return (
    <main className="grid min-h-dvh place-items-center bg-background p-6 text-center">
      <div className="max-w-sm">
        <HangerMark className="mx-auto mb-4 size-12 text-primary" />
        <h1 className="text-2xl font-semibold">Page not found</h1>
        <p className="mt-2 text-muted-foreground">The page you’re looking for doesn’t exist or has moved.</p>
        <Link href="/dashboard" className="mt-6 inline-flex h-10 items-center rounded-xl bg-primary px-5 text-sm font-medium text-primary-foreground hover:bg-primary/90">Go to dashboard</Link>
      </div>
    </main>
  );
}
