import type { Route } from "next";
import {
  BarChart3, Bell, CalendarCheck, CalendarClock, CheckSquare, Clock, FileText, Home, Image as ImageIcon, MessageSquareText, Package, ScrollText,
  Settings, ShieldCheck, ShoppingCart, Truck, UserCog, Users, Wallet, type LucideIcon,
} from "lucide-react";

export interface NavItem {
  label: string;
  href: Route;
  icon: LucideIcon;
  /** Item is shown only when the user holds this permission (UI hint; APIs enforce independently). */
  permission: string;
  /** Item is shown only to employees whose account has attendance switched on. */
  needs?: "attendance";
  /** Show the unread-notification count on this item. */
  badge?: "notifications";
}

/** Flat list in the same order as the approved design. Anything not in the design sits below the divider. */
export const NAV_ITEMS: NavItem[] = [
  { label: "Dashboard", href: "/dashboard", icon: Home, permission: "dashboard.dashboard.read" },
  { label: "Customers", href: "/customers", icon: Users, permission: "customers.customer.read" },
  { label: "Enquiries", href: "/enquiries", icon: MessageSquareText, permission: "enquiries.enquiry.read" },
  { label: "Payments", href: "/payments", icon: Wallet, permission: "payments.payment.read" },
  { label: "Follow-ups", href: "/follow-ups", icon: CalendarCheck, permission: "enquiries.enquiry.read" },
  { label: "Products", href: "/products", icon: Package, permission: "products.product.read" },
  { label: "Quotations", href: "/quotations", icon: FileText, permission: "quotations.quotation.read" },
  { label: "Orders", href: "/orders", icon: ShoppingCart, permission: "orders.order.read" },
  { label: "Dispatches", href: "/dispatches", icon: Truck, permission: "dispatch.dispatch.read" },
  { label: "My Attendance", href: "/my-attendance", icon: Clock, permission: "", needs: "attendance" },
  { label: "Attendance", href: "/attendance", icon: CalendarClock, permission: "attendance.record.read" },
  { label: "Tasks", href: "/tasks", icon: CheckSquare, permission: "tasks.task.read" },
  { label: "Notifications", href: "/notifications", icon: Bell, permission: "", badge: "notifications" },
  { label: "Reports", href: "/reports", icon: BarChart3, permission: "reports.report.read" },
  { label: "Settings", href: "/settings", icon: Settings, permission: "settings.settings.read" },
];

export const NAV_EXTRA: NavItem[] = [
  { label: "Digital Samples", href: "/digital-samples", icon: ImageIcon, permission: "digital_samples.request.read" },
  { label: "Employees", href: "/employees", icon: UserCog, permission: "employees.employee.read" },
  { label: "Roles & Permissions", href: "/roles", icon: ShieldCheck, permission: "roles.role.read" },
  { label: "Audit Log", href: "/audit", icon: ScrollText, permission: "audit.log.read" },
];

/** Where a notification should take you. */
export function entityHref(type?: string, id?: string): Route | null {
  if (!type) return null;
  const map: Record<string, string> = { Order: "/orders", Enquiry: "/enquiries", Dispatch: "/dispatches", Quotation: "/quotations", DigitalSampleRequest: "/digital-samples" };
  if (map[type] && id) return `${map[type]}/${id}` as Route;
  if (type === "Task") return "/tasks";
  if (type === "FollowUp") return "/follow-ups";
  if (type === "Payment") return "/payments";
  return null;
}
