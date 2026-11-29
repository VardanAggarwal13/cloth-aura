import type { Route } from "next";
import Link from "next/link";
import { ChevronRight } from "lucide-react";
import { BackLink } from "@/components/common/nav-tracker";
import type { ReactNode } from "react";

interface Props {
  title: string;
  description?: string;
  actions?: ReactNode;
  /** e.g. [{label:"Customers", href:"/customers"}, {label:"All Customers"}] */
  breadcrumbs?: { label: string; href?: Route }[];
  /** Detail pages: "← Back" above the title. Goes to the previous page when you came from inside the app; `href` is the fallback. */
  back?: { label: string; href: Route };
  /** Rendered next to the title (status pill etc.) */
  badge?: ReactNode;
}

export function PageHeader({ title, description, actions, breadcrumbs, back, badge }: Props) {
  return (
    <div className="mb-7">
      {back && <BackLink href={back.href} />}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="text-[clamp(1.375rem,1.05rem+1.1vw,1.75rem)] font-semibold leading-tight tracking-tight">{title}</h1>
            {badge}
          </div>
          {breadcrumbs && (
            <nav aria-label="Breadcrumb" className="mt-1 flex items-center gap-1 text-sm text-muted-foreground">
              {breadcrumbs.map((b, i) => (
                <span key={i} className="flex items-center gap-1">
                  {i > 0 && <ChevronRight className="size-3.5" />}
                  {b.href ? <Link href={b.href} className="hover:text-foreground">{b.label}</Link> : <span>{b.label}</span>}
                </span>
              ))}
            </nav>
          )}
          {description && <p className="mt-1.5 max-w-2xl text-sm leading-relaxed text-muted-foreground">{description}</p>}
        </div>
        {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
      </div>
    </div>
  );
}
