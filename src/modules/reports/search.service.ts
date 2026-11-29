import { z } from "zod";
import { prefixRegex } from "@/lib/api/pagination";
import { Customer } from "@/modules/customers/customer.model";
import { Enquiry } from "@/modules/enquiries/enquiry.model";
import { Order } from "@/modules/orders/order.model";
import { scopeFilter, scopeFor, type AuthContext } from "@/modules/permissions/permission.service";
import { Product } from "@/modules/products/product.model";
import { Quotation } from "@/modules/quotations/quotation.model";

export const searchQuery = z.object({ q: z.string().trim().min(2, "Type at least 2 characters").max(60) });

export interface SearchHit {
  id: string;
  kind: "customer" | "order" | "enquiry" | "quotation" | "product";
  title: string;
  subtitle?: string;
  href: string;
}

/**
 * Global search (Ctrl/Cmd+K). Prefix matches only (index-friendly, input escaped), at most 5 hits per module,
 * and each module is searched only if the caller may read it, within their data scope.
 */
export async function globalSearch(ctx: AuthContext, q: string): Promise<SearchHit[]> {
  const re = prefixRegex(q);
  const scopes = await Promise.all(["customers.customer.read", "orders.order.read", "enquiries.enquiry.read", "quotations.quotation.read", "products.product.read"].map((k) => scopeFor(ctx, k)));
  const [cs, os, es, qs, ps] = scopes;
  const f = async (s: typeof cs) => (s ? scopeFilter(ctx, s) : null);
  const [cf, of, ef, qf] = await Promise.all([f(cs), f(os), f(es), f(qs)]);
  const withScope = (scope: object, or: object[]) => ({ ...scope, $and: [{ $or: or }] });

  const [customers, orders, enquiries, quotations, products] = await Promise.all([
    cf ? Customer.find(withScope(cf, [{ name: re }, { companyName: re }, { customerCode: re }, { mobile: re }])).select("name companyName customerCode mobile").limit(5).lean() : [],
    of ? Order.find(withScope(of, [{ orderNumber: re }, { "customerSnapshot.name": re }, { "customerSnapshot.companyName": re }])).select("orderNumber customerSnapshot.name customerSnapshot.companyName status").limit(5).lean() : [],
    ef ? Enquiry.find(withScope(ef, [{ enquiryNumber: re }])).select("enquiryNumber status").limit(5).lean() : [],
    qf ? Quotation.find(withScope(qf, [{ quotationNumber: re }, { "customerSnapshot.companyName": re }])).select("quotationNumber customerSnapshot.name customerSnapshot.companyName status").limit(5).lean() : [],
    ps ? Product.find({ status: { $ne: "archived" }, $or: [{ name: re }, { productCode: re }] }).select("name productCode").limit(5).lean() : [],
  ]);
  return [
    ...customers.map((c) => ({ id: String(c._id), kind: "customer" as const, title: c.companyName || c.name, subtitle: `${c.customerCode} · ${c.mobile}`, href: `/customers/${c._id}` })),
    ...orders.map((o) => ({ id: String(o._id), kind: "order" as const, title: o.orderNumber, subtitle: `${o.customerSnapshot?.companyName || o.customerSnapshot?.name} · ${o.status}`, href: `/orders/${o._id}` })),
    ...enquiries.map((e) => ({ id: String(e._id), kind: "enquiry" as const, title: e.enquiryNumber, subtitle: e.status, href: `/enquiries/${e._id}` })),
    ...quotations.map((x) => ({ id: String(x._id), kind: "quotation" as const, title: x.quotationNumber, subtitle: `${x.customerSnapshot?.companyName || x.customerSnapshot?.name} · ${x.status}`, href: `/quotations/${x._id}` })),
    ...products.map((p) => ({ id: String(p._id), kind: "product" as const, title: p.name, subtitle: p.productCode, href: `/products/${p._id}` })),
  ];
}
