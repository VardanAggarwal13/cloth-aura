"use client";

import { Pencil } from "lucide-react";
import type { PreviewLine, LineEstimate } from "@/components/common/line-items-editor";
import { formatINR } from "@/lib/format";
import { rupeesInWords } from "@/lib/pdf/words";
import { isIntraState, splitTax } from "@/lib/tax/money";
import { withLabels } from "@/lib/quotation-labels";
import { cn } from "@/lib/utils";

/** The business details from Settings (what a new quotation starts with). */
export interface BusinessInfo {
  businessName: string; businessState: string; businessGstin: string; businessAddress: string;
  businessPhone?: string; businessEmail?: string; businessBankDetails?: string; quotationTerms?: string; quotationValidityDays: number;
}

/** Everything printed on a quotation besides the product lines, totals, notes and dates. Each quotation owns its copy. */
export interface QuotationDoc {
  seller: { name: string; address: string; phone: string; email: string; gstin: string; state: string };
  buyer: { companyName: string; contactName: string; address: string; mobile: string; email: string; gstNumber: string; state: string };
  terms: string;
  bankDetails: string;
}

export const EMPTY_DOC: QuotationDoc = {
  seller: { name: "", address: "", phone: "", email: "", gstin: "", state: "" },
  buyer: { companyName: "", contactName: "", address: "", mobile: "", email: "", gstNumber: "", state: "" },
  terms: "", bankDetails: "",
};

/** Which part of the quotation a click on the preview should take you to. */
export type DocSection = "business" | "customer" | "validity" | "date" | "wording" | "items" | "notes" | "terms" | "bank";

export interface CustomerForDoc {
  name?: string; companyName?: string; mobile?: string; email?: string; gstNumber?: string;
  addresses?: { addressLine1: string; addressLine2?: string; city: string; state: string; pincode: string; isDefault?: boolean }[];
}

/** The starting values for a new quotation's details: the business from Settings, the buyer from the customer record. */
export function defaultDoc(b: BusinessInfo | null, c: CustomerForDoc | null): QuotationDoc {
  const a = c?.addresses?.find((x) => x.isDefault) ?? c?.addresses?.[0];
  return {
    seller: { name: b?.businessName ?? "", address: b?.businessAddress ?? "", phone: b?.businessPhone ?? "", email: b?.businessEmail ?? "", gstin: b?.businessGstin ?? "", state: b?.businessState ?? "" },
    buyer: {
      companyName: c ? c.companyName || c.name || "" : "", contactName: c && c.companyName && c.name !== c.companyName ? c.name ?? "" : "", mobile: c?.mobile ?? "", email: c?.email ?? "", gstNumber: c?.gstNumber ?? "",
      state: a?.state ?? "", address: a ? [a.addressLine1, a.addressLine2, a.city, `${a.state} ${a.pincode}`].filter(Boolean).join(", ") : "",
    },
    terms: b?.quotationTerms ?? "", bankDetails: b?.businessBankDetails ?? "",
  };
}

const day = (d: Date) => d.toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });
const Empty = ({ children }: { children: React.ReactNode }) => <span className="italic text-slate-400">{children}</span>;
const Label = ({ children }: { children: React.ReactNode }) => <p className="text-[8px] font-bold uppercase tracking-[0.12em] text-slate-500">{children}</p>;

/** A block of the paper that can be clicked to edit its fields (when the page supplies `onEdit`). */
function Block({ section, onEdit, className, children }: { section: DocSection; onEdit?: (s: DocSection) => void; className?: string; children: React.ReactNode }) {
  if (!onEdit) return <div className={className}>{children}</div>;
  return (
    <div role="button" tabIndex={0} title="Click to edit" aria-label={`Edit ${section}`} onClick={() => onEdit(section)} onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onEdit(section); } }}
      className={cn("group relative -m-1 cursor-pointer rounded-md p-1 outline-none transition-shadow hover:bg-[#4f3fd6]/[0.04] hover:ring-2 hover:ring-[#4f3fd6]/40 focus-visible:ring-2 focus-visible:ring-[#4f3fd6]", className)}>
      {children}
      <span className="pointer-events-none absolute -right-1 -top-1 hidden items-center gap-1 rounded-full bg-[#4f3fd6] px-1.5 py-0.5 text-[8px] font-semibold text-white shadow group-hover:flex group-focus-visible:flex"><Pencil className="size-2.5" /> Edit</span>
    </div>
  );
}

/**
 * A paper-style copy of the quotation as it will be printed. It always uses a white page with dark text (like the Word and PDF
 * files), whatever the app theme is. On the builder page each block is clickable and takes you to its fields.
 */
export function QuotationPreview({ doc, lines, estimate, validUntil, notes, number, issuedAt, defaultValidDays, labels, onEdit }: {
  doc: QuotationDoc; lines: (PreviewLine | null)[]; estimate: LineEstimate | null; validUntil?: string | Date | null; notes?: string;
  /** Set for a saved quotation: shows its number and hides the "draft" ribbon. */
  number?: string; issuedAt?: string | Date; defaultValidDays?: number; onEdit?: (s: DocSection) => void;
  /** Only the words this quotation changed; everything else uses the defaults. */
  labels?: Partial<Record<string, unknown>> | null;
}) {
  const L = withLabels(labels);
  const today = issuedAt ? new Date(issuedAt) : new Date();
  const until = validUntil instanceof Date ? validUntil : validUntil ? new Date(validUntil.length <= 10 ? validUntil + "T00:00:00" : validUntil) : !number && defaultValidDays ? new Date(today.getTime() + defaultValidDays * 86_400_000) : null;
  const { seller, buyer } = doc;
  const done = lines.filter((l): l is PreviewLine => !!l);
  const intra = isIntraState(seller.state, buyer.state);
  const hasDiscount = done.some((l) => l.discount > 0);

  const byRate = new Map<number, number>();
  for (const l of done) if (l.taxRate) byRate.set(l.taxRate, (byRate.get(l.taxRate) ?? 0) + l.tax);
  const taxRows: [string, number][] = [];
  for (const [rate, tax] of [...byRate.entries()].sort((a, b) => a[0] - b[0])) {
    const s = splitTax(tax, intra);
    if (intra) taxRows.push([`CGST @ ${rate / 2}%`, s.cgst], [`SGST @ ${rate / 2}%`, s.sgst]);
    else taxRows.push([`IGST @ ${rate}%`, s.igst]);
  }
  const terms = doc.terms.trim();
  const bank = doc.bankDetails.trim();
  const sellerContact = [seller.phone && `Phone: ${seller.phone}`, seller.email && `Email: ${seller.email}`].filter(Boolean).join("   ");
  const buyerContact = [buyer.mobile && `Mobile: ${buyer.mobile}`, buyer.email && `Email: ${buyer.email}`].filter(Boolean).join("   ");
  const hasBuyer = !!(buyer.companyName || buyer.contactName);

  return (
    <article aria-label={number ? `Quotation ${number}` : "Live quotation preview"} className="relative overflow-hidden rounded-xl border border-slate-200 bg-white p-5 text-[10.5px] leading-snug text-slate-900 shadow-[0_8px_30px_rgb(80_60_160/0.12)] sm:p-6">
      {!number && <span className="absolute right-0 top-0 rounded-bl-lg bg-amber-100 px-2.5 py-1 text-[8px] font-bold uppercase tracking-wider text-amber-800">Draft preview</span>}

      {/* header */}
      <header className="flex items-start justify-between gap-4">
        <Block section="business" onEdit={onEdit} className="min-w-0 flex-1">
          <p className="text-[14px] font-bold leading-tight">{seller.name || <Empty>Your business name</Empty>}</p>
          {seller.address && <p className="mt-0.5 whitespace-pre-line text-slate-500">{seller.address}</p>}
          {sellerContact && <p className="text-slate-500">{sellerContact}</p>}
          {seller.gstin && <p className="font-semibold">GSTIN: {seller.gstin}</p>}
          {!seller.address && !seller.gstin && !sellerContact && <p className="mt-0.5"><Empty>Add address, GSTIN and contact</Empty></p>}
        </Block>
        <div className="shrink-0 pt-4 text-right">
          <Block section="wording" onEdit={onEdit}><p className={cn("max-w-[15rem] break-words font-extrabold leading-tight tracking-tight text-[#4f3fd6]", L.title.length > 14 ? "text-[15px]" : "text-[20px]")}>{L.title}</p></Block>
          <dl className="mt-2 grid grid-cols-[auto_auto] justify-end gap-x-3 gap-y-0.5 text-right">
            <dt className="text-slate-500">{L.quotationNo}</dt><dd className="font-semibold">{number ?? <Empty>Assigned on save</Empty>}</dd>
          </dl>
          <Block section="date" onEdit={onEdit} className="mt-0.5"><p><span className="text-slate-500">{L.date}</span> <span className="ml-3 font-semibold">{day(today)}</span></p></Block>
          <Block section="validity" onEdit={onEdit} className="mt-0.5"><p><span className="text-slate-500">{L.validUntil}</span> <span className="ml-3 font-semibold">{until ? day(until) : "—"}</span></p></Block>
        </div>
      </header>
      <hr className="my-3 border-t-[1.5px] border-[#4f3fd6]" />

      {/* parties */}
      <Block section="customer" onEdit={onEdit}>
        <section className="grid grid-cols-2 gap-4">
          <div className="min-w-0">
            <Label>{L.quotationFor}</Label>
            {hasBuyer ? (
              <div className="mt-1">
                <p className="text-[12px] font-bold leading-tight">{buyer.companyName || buyer.contactName}</p>
                {buyer.companyName && buyer.contactName && <p>{L.attn} {buyer.contactName}</p>}
                {buyer.address && <p className="whitespace-pre-line text-slate-500">{buyer.address}</p>}
                {buyerContact && <p>{buyerContact}</p>}
                {buyer.gstNumber && <p className="font-semibold">GSTIN: {buyer.gstNumber}</p>}
              </div>
            ) : <p className="mt-1"><Empty>Choose a customer on the left</Empty></p>}
          </div>
          <div className="min-w-0">
            <Label>{L.supplyDetails}</Label>
            <dl className="mt-1 grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5">
              <dt className="text-slate-500">{L.placeOfSupply}</dt><dd className="font-semibold">{buyer.state || seller.state || "—"}</dd>
              <dt className="text-slate-500">{L.gstType}</dt><dd className="font-semibold">{intra ? L.gstTypeIntra : L.gstTypeInter}</dd>
            </dl>
          </div>
        </section>
      </Block>

      {/* items */}
      <Block section="items" onEdit={onEdit} className="mt-4">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[26rem] border-collapse text-[10px]">
            <thead>
              <tr className="bg-[#f1f0fd] text-[8.5px] font-bold uppercase tracking-wide text-[#4f3fd6]">
                <th className="px-1.5 py-1.5 text-left">{L.colNo}</th>
                <th className="px-1.5 py-1.5 text-left">{L.colItem}</th>
                <th className="px-1.5 py-1.5 text-right">{L.colQty}</th>
                <th className="px-1.5 py-1.5 text-right">{L.colRate}</th>
                {hasDiscount && <th className="px-1.5 py-1.5 text-right">{L.colDiscount}</th>}
                <th className="px-1.5 py-1.5 text-right">{L.colGst}</th>
                <th className="px-1.5 py-1.5 text-right">{L.colAmount}</th>
              </tr>
            </thead>
            <tbody>
              {done.length === 0 ? (
                <tr><td colSpan={hasDiscount ? 7 : 6} className="border-b border-slate-200 px-2 py-5 text-center"><Empty>Products you add appear here</Empty></td></tr>
              ) : lines.map((l, i) => l && (
                <tr key={i} className="border-b border-slate-200 align-top">
                  <td className="px-1.5 py-1.5 text-slate-400">{i + 1}</td>
                  <td className="px-1.5 py-1.5"><p className="font-semibold">{l.name}</p>{l.description && <p className="whitespace-pre-line text-[9px] text-slate-500">{l.description}</p>}{(l.variant || l.code) && <p className="text-[8.5px] text-slate-500">{[l.code, l.variant].filter(Boolean).join(" · ")}</p>}</td>
                  <td className="px-1.5 py-1.5 text-right tabular-nums">{l.quantity}</td>
                  <td className="px-1.5 py-1.5 text-right tabular-nums">{formatINR(l.unitPrice)}</td>
                  {hasDiscount && <td className="px-1.5 py-1.5 text-right tabular-nums">{l.discount ? formatINR(l.discount) : "—"}</td>}
                  <td className="px-1.5 py-1.5 text-right tabular-nums">{l.taxRate ? `${l.taxRate}%` : "—"}</td>
                  <td className="px-1.5 py-1.5 text-right font-semibold tabular-nums">{formatINR(l.total)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Block>

      {/* totals */}
      <section className="mt-3 grid gap-4 sm:grid-cols-[1fr_13rem]">
        <div className="order-2 min-w-0 sm:order-1">
          {estimate && <><Label>{L.amountInWords}</Label><p className="mt-0.5 font-semibold">{rupeesInWords(estimate.grandTotal)}</p></>}
          <Block section="notes" onEdit={onEdit} className="mt-2">
            <Label>{L.notes}</Label>
            {notes?.trim() ? <p className="mt-0.5 whitespace-pre-wrap break-words">{notes}</p> : <p className="mt-0.5"><Empty>{onEdit ? "Add a note" : "No notes"}</Empty></p>}
          </Block>
        </div>
        <dl className="order-1 grid content-start gap-1 sm:order-2">
          {estimate ? (
            <>
              <div className="flex justify-between"><dt className="text-slate-500">{L.itemsTotal}</dt><dd className="tabular-nums">{formatINR(estimate.subtotal)}</dd></div>
              {estimate.discountTotal > 0 && <div className="flex justify-between"><dt className="text-slate-500">{L.discount}</dt><dd className="tabular-nums">− {formatINR(estimate.discountTotal)}</dd></div>}
              <div className="flex justify-between"><dt className="text-slate-500">{L.taxableValue}</dt><dd className="tabular-nums">{formatINR(estimate.taxableTotal)}</dd></div>
              {taxRows.length ? taxRows.map(([k, v]) => <div key={k} className="flex justify-between"><dt className="text-slate-500">{k}</dt><dd className="tabular-nums">{formatINR(v)}</dd></div>) : <div className="flex justify-between"><dt className="text-slate-500">GST</dt><dd className="tabular-nums">{formatINR(0)}</dd></div>}
              <div className="mt-1 flex items-center justify-between rounded-lg bg-[#4f3fd6] px-3 py-2 text-[12px] font-bold text-white"><dt>{L.total}</dt><dd className="tabular-nums">{formatINR(estimate.grandTotal)}</dd></div>
            </>
          ) : (
            <div className="flex items-center justify-between rounded-lg bg-slate-100 px-3 py-2 text-[12px] font-bold text-slate-400"><dt>{L.total}</dt><dd>—</dd></div>
          )}
        </dl>
      </section>

      {/* terms and bank */}
      {(terms || bank || onEdit) && (
        <section className={cn("mt-4 grid gap-4", (terms || onEdit) && (bank || onEdit) && "sm:grid-cols-[1.6fr_1fr]")}>
          {(terms || onEdit) && <Block section="terms" onEdit={onEdit}><Label>{L.terms}</Label>{terms ? <p className="mt-0.5 whitespace-pre-line text-[9.5px] text-slate-700">{terms}</p> : <p className="mt-0.5"><Empty>Add terms</Empty></p>}</Block>}
          {(bank || onEdit) && <Block section="bank" onEdit={onEdit}><Label>{L.bankDetails}</Label>{bank ? <p className="mt-0.5 whitespace-pre-line text-[9.5px] text-slate-700">{bank}</p> : <p className="mt-0.5"><Empty>Add bank details</Empty></p>}</Block>}
        </section>
      )}

      <div className="mt-6 flex justify-end">
        <div className="w-40 text-right">
          <p className="text-slate-500">{[L.signatoryFor, seller.name || "the business"].filter(Boolean).join(" ")}</p>
          <div className="mt-8 border-t border-slate-400 pt-1 text-[9.5px] font-semibold">{L.signatory}</div>
        </div>
      </div>
      {L.footer && <p className="mt-4 border-t border-slate-200 pt-2 text-[8.5px] text-slate-400">{L.footer}</p>}
    </article>
  );
}
