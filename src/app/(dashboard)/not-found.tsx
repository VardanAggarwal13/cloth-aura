import Link from "next/link";
import { SearchX } from "lucide-react";

export default function DashboardNotFound() {
  return (
    <div className="grid place-items-center py-24 text-center">
      <div className="max-w-md">
        <span className="mx-auto mb-4 grid size-12 place-items-center rounded-full bg-violet-100 text-violet-600"><SearchX className="size-6" /></span>
        <h1 className="text-xl font-semibold">We couldn’t find that</h1>
        <p className="mt-2 text-sm text-muted-foreground">The record may have been removed, or you may not have access to it.</p>
        <Link href="/dashboard" className="mt-5 inline-flex h-10 items-center rounded-xl bg-primary px-5 text-sm font-medium text-primary-foreground hover:bg-primary/90">Back to dashboard</Link>
      </div>
    </div>
  );
}
