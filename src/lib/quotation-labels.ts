/**
 * Every fixed word printed on a quotation (headings, column titles, the footer line). A quotation can change any of them for
 * itself; whatever is not changed uses these defaults. Shared by the live preview, the Word file and the PDF so all three
 * always say the same thing.
 */
export const LABEL_DEFAULTS = {
  title: "QUOTATION",
  quotationNo: "Quotation no.",
  date: "Date",
  validUntil: "Valid until",
  quotationFor: "Quotation for",
  attn: "Attn:",
  supplyDetails: "Supply details",
  placeOfSupply: "Place of supply",
  gstType: "GST type",
  gstTypeIntra: "CGST + SGST (within state)",
  gstTypeInter: "IGST (inter-state)",
  colNo: "#",
  colItem: "Item",
  colQty: "Qty",
  colRate: "Rate",
  colDiscount: "Discount",
  colTaxable: "Taxable",
  colGst: "GST",
  colAmount: "Amount",
  itemsTotal: "Items total",
  discount: "Discount",
  taxableValue: "Taxable value",
  total: "Total",
  amountInWords: "Amount in words",
  notes: "Notes",
  terms: "Terms & conditions",
  bankDetails: "Bank details",
  signatoryFor: "For",
  signatory: "Authorised signatory",
  footer: "This is a computer-generated quotation and does not require a signature.",
} as const;

export type LabelKey = keyof typeof LABEL_DEFAULTS;
export type Labels = Record<LabelKey, string>;
export const LABEL_KEYS = Object.keys(LABEL_DEFAULTS) as LabelKey[];

/** The words as the team sees them in the editor, grouped like the quotation itself. */
export const LABEL_GROUPS: { title: string; fields: { key: LabelKey; label: string }[] }[] = [
  { title: "Heading", fields: [
    { key: "title", label: "Document title" }, { key: "quotationNo", label: "Number label" }, { key: "date", label: "Date label" }, { key: "validUntil", label: "Valid-until label" },
  ] },
  { title: "Customer and supply", fields: [
    { key: "quotationFor", label: "Customer heading" }, { key: "attn", label: "Contact-person label" }, { key: "supplyDetails", label: "Supply heading" },
    { key: "placeOfSupply", label: "Place-of-supply label" }, { key: "gstType", label: "GST-type label" }, { key: "gstTypeIntra", label: "Text for CGST + SGST" }, { key: "gstTypeInter", label: "Text for IGST" },
  ] },
  { title: "Product table", fields: [
    { key: "colNo", label: "Number column" }, { key: "colItem", label: "Item column" }, { key: "colQty", label: "Quantity column" }, { key: "colRate", label: "Rate column" },
    { key: "colDiscount", label: "Discount column" }, { key: "colTaxable", label: "Taxable column" }, { key: "colGst", label: "GST column" }, { key: "colAmount", label: "Amount column" },
  ] },
  { title: "Totals", fields: [
    { key: "itemsTotal", label: "Items total" }, { key: "discount", label: "Discount" }, { key: "taxableValue", label: "Taxable value" }, { key: "total", label: "Total" }, { key: "amountInWords", label: "Amount in words" },
  ] },
  { title: "Sections and signature", fields: [
    { key: "notes", label: "Notes heading" }, { key: "terms", label: "Terms heading" }, { key: "bankDetails", label: "Bank-details heading" },
    { key: "signatoryFor", label: "“For …” text" }, { key: "signatory", label: "Signature label" }, { key: "footer", label: "Footer line" },
  ] },
];

/** Defaults overlaid with whatever the quotation changed. A label set to an empty string prints nothing. */
export function withLabels(overrides?: Partial<Record<string, unknown>> | null): Labels {
  const out = { ...LABEL_DEFAULTS } as Labels;
  if (overrides) for (const k of LABEL_KEYS) if (typeof overrides[k] === "string") out[k] = overrides[k] as string;
  return out;
}
