import type { ExportSheet } from "@/lib/export";

/** Turns what the report APIs return into tables for Excel / CSV. Amounts arrive in paise and leave in rupees. */

export interface SalesData {
  totals: { orders: number; grossOrderValue: number; cashCollected: number };
  rows: { period: string; orders: number; grossOrderValue: number; cashCollected: number }[];
}
export interface ProductsData { rows: { rank: number; productName?: string; productCode?: string; quantitySold: number; grossRevenue: number; discounts: number; netSales: number }[] }
export interface EmployeesData { rows: { name: string; enquiriesHandled: number; enquiriesConverted: number; conversionRate: number | null; followUpsCompleted: number; quotationsCreated: number; ordersConfirmed: number; orderValue: number }[] }

const rupees = (paise: number) => Math.round(paise) / 100;
const sum = <T,>(rows: T[], f: (r: T) => number) => rows.reduce((a, r) => a + f(r), 0);
const scope = (from: string, to: string, type: string) => `${from} to ${to}${type === "all" ? "" : ` (${type} customers)`}`;

export function salesSheet(d: SalesData, label: (period: string) => string, from: string, to: string, type: string): ExportSheet {
  return {
    name: "Sales", title: `Sales report, ${scope(from, to, type)}`,
    columns: [{ header: "Period", width: 18 }, { header: "Orders", kind: "int" }, { header: "Order value (incl. GST)", kind: "money", width: 24 }, { header: "Cash collected", kind: "money", width: 18 }],
    rows: d.rows.map((r) => [label(r.period), r.orders, rupees(r.grossOrderValue), rupees(r.cashCollected)]),
    totals: ["Total", d.totals.orders, rupees(d.totals.grossOrderValue), rupees(d.totals.cashCollected)],
  };
}

export function productsSheet(d: ProductsData, from: string, to: string, type: string): ExportSheet {
  return {
    name: "Products", title: `Product report, ${scope(from, to, type)}`,
    columns: [{ header: "Rank", kind: "int", width: 8 }, { header: "Product", width: 32 }, { header: "Code", width: 14 }, { header: "Qty sold", kind: "int" }, { header: "Gross", kind: "money" }, { header: "Discounts", kind: "money" }, { header: "Net sales", kind: "money" }],
    rows: d.rows.map((r) => [r.rank, r.productName ?? "", r.productCode ?? "", r.quantitySold, rupees(r.grossRevenue), rupees(r.discounts), rupees(r.netSales)]),
    totals: ["", "Total", "", sum(d.rows, (r) => r.quantitySold), rupees(sum(d.rows, (r) => r.grossRevenue)), rupees(sum(d.rows, (r) => r.discounts)), rupees(sum(d.rows, (r) => r.netSales))],
  };
}

export function employeesSheet(d: EmployeesData, from: string, to: string): ExportSheet {
  return {
    name: "Employees", title: `Employee report, ${scope(from, to, "all")}`,
    columns: [{ header: "Employee", width: 26 }, { header: "Enquiries", kind: "int" }, { header: "Converted", kind: "int" }, { header: "Conversion", kind: "percent" }, { header: "Follow-ups done", kind: "int", width: 18 }, { header: "Quotations", kind: "int" }, { header: "Orders", kind: "int" }, { header: "Order value", kind: "money", width: 18 }],
    rows: d.rows.map((r) => [r.name, r.enquiriesHandled, r.enquiriesConverted, r.conversionRate, r.followUpsCompleted, r.quotationsCreated, r.ordersConfirmed, rupees(r.orderValue)]),
  };
}
