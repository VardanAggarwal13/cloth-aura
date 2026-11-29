import { AlignmentType, BorderStyle, Document, Footer, Packer, PageNumber, Paragraph, ShadingType, Table, TableCell, TableLayoutType, TableRow, TextRun, VerticalAlign, WidthType } from "docx";
import type { DocData } from "@/lib/pdf/documents";
import { isIntraState, splitTax } from "@/lib/tax/money";
import { rupeesInWords } from "@/lib/pdf/words";
import { withLabels } from "@/lib/quotation-labels";

/**
 * An editable Word (.docx) copy of a quotation. It is built from real Word paragraphs and tables (not an image),
 * so the team can change any line, rate, note or term before it is sent to the customer.
 */
const money = (paise: number) => "₹" + new Intl.NumberFormat("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(paise / 100);
const date = (d?: Date | string | null) => (d ? new Intl.DateTimeFormat("en-IN", { dateStyle: "medium", timeZone: "Asia/Kolkata" }).format(new Date(d)) : "-");

const INK = "111827";
const MUTED = "6B7280";
const LINE = "E5E7EB";
const BRAND = "4F3FD6";
const TINT = "F1F0FD";
const FONT = "Calibri";

const PAGE_W = 11906; // A4 in twips
const MARGIN = 720; // 0.5 inch
const W = PAGE_W - MARGIN * 2;

const NONE = { style: BorderStyle.NONE, size: 0, color: "FFFFFF" };
type Edge = { style: (typeof BorderStyle)[keyof typeof BorderStyle]; size: number; color: string };
type Borders = { top: Edge; bottom: Edge; left: Edge; right: Edge };
const noBorders: Borders = { top: NONE, bottom: NONE, left: NONE, right: NONE };
const tableNoBorders = { ...noBorders, insideHorizontal: NONE, insideVertical: NONE };

type RunOpts = { bold?: boolean; size?: number; color?: string; italics?: boolean; caps?: boolean };
const run = (text: string, o: RunOpts = {}) => new TextRun({ text, font: FONT, bold: o.bold, size: o.size ?? 19, color: o.color ?? INK, italics: o.italics, allCaps: o.caps });
const para = (children: TextRun[] | string, o: { align?: (typeof AlignmentType)[keyof typeof AlignmentType]; before?: number; after?: number; opts?: RunOpts } = {}) =>
  new Paragraph({ alignment: o.align, spacing: { before: o.before ?? 0, after: o.after ?? 40 }, children: typeof children === "string" ? [run(children, o.opts)] : children });
const label = (text: string) => para([run(text, { bold: true, size: 15, color: MUTED, caps: true })], { after: 40 });

const cell = (children: (Paragraph | Table)[], o: { width: number; fill?: string; borders?: Borders; v?: "top" | "center" | "bottom"; span?: number } = { width: 0 }) =>
  new TableCell({
    children: children.length ? children : [para("")],
    width: { size: o.width, type: WidthType.DXA },
    columnSpan: o.span,
    verticalAlign: o.v ?? VerticalAlign.TOP,
    shading: o.fill ? { type: ShadingType.CLEAR, fill: o.fill, color: "auto" } : undefined,
    borders: o.borders ?? noBorders,
    margins: { top: 60, bottom: 60, left: 80, right: 80 },
  });

export async function renderDocx(d: DocData): Promise<Buffer> {
  const L = withLabels(d.labels);
  const c = d.customer;
  const intra = isIntraState(d.seller.state, c.state);

  // ---- header: seller (left), title and numbers (right) ----
  const sellerContact = [d.seller.phone && `Phone: ${d.seller.phone}`, d.seller.email && `Email: ${d.seller.email}`].filter(Boolean).join("   ");
  const customerContact = [c.mobile && `Mobile: ${c.mobile}`, c.email && `Email: ${c.email}`].filter(Boolean).join("   ");
  const sellerLines: Paragraph[] = [
    para([run(d.seller.name || "Your business", { bold: true, size: 32 })], { after: 40 }),
    ...(d.seller.address ? [para([run(d.seller.address, { color: MUTED, size: 17 })])] : []),
    ...(sellerContact ? [para([run(sellerContact, { color: MUTED, size: 17 })])] : []),
    ...(d.seller.gstin ? [para([run(`GSTIN: ${d.seller.gstin}`, { bold: true, size: 17 })])] : []),
  ];
  const kv = (k: string, v: string) => para([run(`${k}: `, { color: MUTED, size: 17 }), run(v, { bold: true, size: 17 })], { align: AlignmentType.RIGHT, after: 20 });
  const header = new Table({
    width: { size: W, type: WidthType.DXA }, columnWidths: [Math.round(W * 0.6), W - Math.round(W * 0.6)], layout: TableLayoutType.FIXED, borders: tableNoBorders,
    rows: [new TableRow({ children: [
      cell(sellerLines, { width: Math.round(W * 0.6) }),
      cell([
        para([run(L.title || d.title, { bold: true, size: 48, color: BRAND })], { align: AlignmentType.RIGHT, after: 80 }),
        kv(L.quotationNo, d.number),
        kv(L.date, date(d.issuedAt ?? new Date())),
        ...(d.validUntil ? [kv(L.validUntil, date(d.validUntil))] : []),
      ], { width: W - Math.round(W * 0.6) }),
    ] })],
  });
  const rule = new Paragraph({ spacing: { before: 120, after: 160 }, border: { bottom: { style: BorderStyle.SINGLE, size: 12, color: BRAND, space: 1 } }, children: [] });

  // ---- parties ----
  const half = Math.round(W / 2);
  const billTo: Paragraph[] = [
    label(L.quotationFor),
    para([run(c.companyName || c.name || "", { bold: true, size: 22 })]),
    ...(c.companyName && c.name && c.name !== c.companyName ? [para(`${L.attn} ${c.name}`)] : []),
    ...(c.address ? [para([run(c.address, { color: MUTED })])] : []),
    ...(customerContact ? [para(customerContact)] : []),
    ...(c.gstNumber ? [para([run(`GSTIN: ${c.gstNumber}`, { bold: true })])] : []),
  ];
  const supply: Paragraph[] = [
    label(L.supplyDetails),
    para([run(`${L.placeOfSupply}: `, { color: MUTED }), run(c.state || d.seller.state || "-", { bold: true })]),
    para([run(`${L.gstType}: `, { color: MUTED }), run(intra ? L.gstTypeIntra : L.gstTypeInter, { bold: true })]),
  ];
  const parties = new Table({ width: { size: W, type: WidthType.DXA }, columnWidths: [half, W - half], layout: TableLayoutType.FIXED, borders: tableNoBorders, rows: [new TableRow({ children: [cell(billTo, { width: half }), cell(supply, { width: W - half })] })] });

  // ---- items ----
  const cols = [450, 3250, 700, 1350, 1200, 1500, 700, 1316];
  const aligns = [AlignmentType.LEFT, AlignmentType.LEFT, AlignmentType.RIGHT, AlignmentType.RIGHT, AlignmentType.RIGHT, AlignmentType.RIGHT, AlignmentType.RIGHT, AlignmentType.RIGHT];
  const bottom = { ...noBorders, bottom: { style: BorderStyle.SINGLE, size: 4, color: LINE } };
  const head = new TableRow({
    tableHeader: true, cantSplit: true,
    children: [L.colNo, L.colItem, L.colQty, L.colRate, L.colDiscount, L.colTaxable, L.colGst, L.colAmount].map((h, i) => cell([para([run(h, { bold: true, size: 16, color: BRAND })], { align: aligns[i], after: 0 })], { width: cols[i], fill: TINT, v: VerticalAlign.CENTER })),
  });
  const body = d.lines.map((l, i) => new TableRow({
    cantSplit: true,
    children: [
      cell([para([run(String(i + 1), { color: MUTED })], { after: 0 })], { width: cols[0], borders: bottom }),
      cell([para([run(l.productName, { bold: true })], { after: 0 }), ...(l.description ? l.description.split("\n").map((t) => para([run(t, { color: MUTED, size: 16 })], { after: 0 })) : []), ...(l.sku ? [para([run(`SKU: ${l.sku}`, { color: MUTED, size: 15 })], { after: 0 })] : [])], { width: cols[1], borders: bottom }),
      ...[String(l.quantity), money(l.unitPrice), l.discountAmount ? money(l.discountAmount) : "-", money(l.taxableValue ?? l.lineTotal), l.taxRate ? `${l.taxRate}%` : "-"]
        .map((v, k) => cell([para([run(v)], { align: AlignmentType.RIGHT, after: 0 })], { width: cols[k + 2], borders: bottom })),
      cell([para([run(money(l.lineTotal), { bold: true })], { align: AlignmentType.RIGHT, after: 0 })], { width: cols[7], borders: bottom }),
    ],
  }));
  const items = new Table({ width: { size: W, type: WidthType.DXA }, columnWidths: cols, layout: TableLayoutType.FIXED, borders: tableNoBorders, rows: [head, ...body] });

  // ---- totals ----
  const gross = d.lines.reduce((a, l) => a + l.quantity * l.unitPrice, 0);
  const discount = d.lines.reduce((a, l) => a + (l.discountAmount ?? 0), 0);
  const taxable = d.lines.reduce((a, l) => a + (l.taxableValue ?? l.lineTotal), 0);
  const byRate = new Map<number, number>();
  for (const l of d.lines) if (l.taxRate) byRate.set(l.taxRate, (byRate.get(l.taxRate) ?? 0) + (l.taxAmount ?? 0));
  const taxRows: [string, number][] = [];
  for (const [rate, tax] of [...byRate.entries()].sort((a, b) => a[0] - b[0])) {
    const s = splitTax(tax, intra);
    if (intra) taxRows.push([`CGST @ ${rate / 2}%`, s.cgst], [`SGST @ ${rate / 2}%`, s.sgst]);
    else taxRows.push([`IGST @ ${rate}%`, s.igst]);
  }
  const totalsW = 3600;
  const tw = [2000, totalsW - 2000];
  const trow = (k: string, v: string) => new TableRow({ children: [cell([para([run(k, { color: MUTED })], { after: 0 })], { width: tw[0] }), cell([para([run(v)], { align: AlignmentType.RIGHT, after: 0 })], { width: tw[1] })] });
  const totals = new Table({
    width: { size: totalsW, type: WidthType.DXA }, columnWidths: tw, layout: TableLayoutType.FIXED, borders: tableNoBorders,
    rows: [
      trow(L.itemsTotal, money(gross)),
      ...(discount ? [trow(L.discount, "- " + money(discount))] : []),
      trow(L.taxableValue, money(taxable)),
      ...(taxRows.length ? taxRows.map(([k, v]) => trow(k, money(v))) : [trow("GST", money(0))]),
      new TableRow({ children: [
        cell([para([run(L.total, { bold: true, size: 23, color: "FFFFFF" })], { after: 0 })], { width: tw[0], fill: BRAND, v: VerticalAlign.CENTER }),
        cell([para([run(money(d.grandTotal), { bold: true, size: 23, color: "FFFFFF" })], { align: AlignmentType.RIGHT, after: 0 })], { width: tw[1], fill: BRAND, v: VerticalAlign.CENTER }),
      ] }),
    ],
  });
  const leftW = W - totalsW - 200;
  const leftCol: Paragraph[] = [label(L.amountInWords), para([run(rupeesInWords(d.grandTotal), { bold: true })], { after: 120 }), ...(d.notes ? [label(L.notes), ...d.notes.split("\n").map((t) => para(t))] : [])];
  const summary = new Table({ width: { size: W, type: WidthType.DXA }, columnWidths: [leftW, W - leftW], layout: TableLayoutType.FIXED, borders: tableNoBorders, rows: [new TableRow({ children: [cell(leftCol, { width: leftW }), cell([totals], { width: W - leftW })] })] });

  // ---- terms and bank ----
  const terms = (d.terms ?? "").trim();
  const bank = (d.seller.bankDetails ?? "").trim();
  const lines = (t: string) => t.split("\n").map((x) => para([run(x, { size: 17 })], { after: 20 }));
  const tbW = [Math.round(W * 0.62), W - Math.round(W * 0.62)];
  const termsBank = terms || bank ? new Table({
    width: { size: W, type: WidthType.DXA }, columnWidths: tbW, layout: TableLayoutType.FIXED, borders: tableNoBorders,
    rows: [new TableRow({ children: [cell(terms ? [label(L.terms), ...lines(terms)] : [], { width: tbW[0] }), cell(bank ? [label(L.bankDetails), ...lines(bank)] : [], { width: tbW[1] })] })],
  }) : null;

  const footer = new Footer({
    children: [new Paragraph({
      border: { top: { style: BorderStyle.SINGLE, size: 4, color: LINE, space: 4 } },
      tabStops: [{ type: "right", position: W }],
      children: [
        run(L.footer, { size: 14, color: MUTED }),
        new TextRun({ children: [`\t${d.number}  ·  Page `, PageNumber.CURRENT, " of ", PageNumber.TOTAL_PAGES], font: FONT, size: 14, color: MUTED }),
      ],
    })],
  });

  const spacer = (n = 160) => new Paragraph({ spacing: { before: n, after: 0 }, children: [] });
  const doc = new Document({
    creator: d.seller.name ?? "Showroom CRM",
    title: `${d.title} ${d.number}`,
    styles: { default: { document: { run: { font: FONT, size: 19 } } } },
    sections: [{
      properties: { page: { size: { width: PAGE_W, height: 16838 }, margin: { top: MARGIN, bottom: MARGIN + 200, left: MARGIN, right: MARGIN } } },
      footers: { default: footer },
      children: [
        header, rule, parties, spacer(200), items, spacer(200), summary,
        ...(termsBank ? [spacer(240), termsBank] : []),
        spacer(360),
        para([run(`${L.signatoryFor} ${d.seller.name || "the business"}`.trim(), { color: MUTED })], { align: AlignmentType.RIGHT, after: 480 }),
        para([run(L.signatory, { bold: true, size: 17 })], { align: AlignmentType.RIGHT }),
      ],
    }],
  });
  return Buffer.from(await Packer.toBuffer(doc));
}
