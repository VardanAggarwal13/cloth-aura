import PDFDocument from "pdfkit";
import { isIntraState, splitTax } from "@/lib/tax/money";
import { rupeesInWords } from "@/lib/pdf/words";
import { withLabels, type Labels } from "@/lib/quotation-labels";

/** Built-in PDF fonts have no ₹ glyph, so amounts print as "Rs." */
const money = (paise: number) => "Rs. " + new Intl.NumberFormat("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(paise / 100);
const date = (d?: Date | string | null) => (d ? new Intl.DateTimeFormat("en-IN", { dateStyle: "medium", timeZone: "Asia/Kolkata" }).format(new Date(d)) : "-");

const INK = "#111827";
const MUTED = "#6b7280";
const LINE = "#e5e7eb";
const BRAND = "#4f3fd6";
const TINT = "#f1f0fd";

export interface PdfLine {
  productName: string;
  description?: string;
  sku?: string;
  quantity: number;
  unitPrice: number;
  discountAmount?: number;
  taxRate?: number;
  taxableValue?: number;
  taxAmount?: number;
  lineTotal: number;
}

export interface DocData {
  title: string;
  number: string;
  issuedAt?: Date | string;
  validUntil?: Date | string | null;
  seller: { name?: string; gstin?: string; address?: string; state?: string; phone?: string; email?: string; bankDetails?: string };
  customer: { name?: string; companyName?: string; mobile?: string; email?: string; gstNumber?: string; address?: string; state?: string };
  lines: PdfLine[];
  /** Sum of the line totals (paise), as stored with the document. */
  grandTotal: number;
  notes?: string;
  terms?: string;
  /** The words printed (headings, column titles, footer). Defaults are used for anything not given. */
  labels?: Labels;
}

const M = 40;

function render(doc: PDFKit.PDFDocument, d: DocData) {
  const L = withLabels(d.labels);
  const W = doc.page.width - M * 2;
  const bottom = () => doc.page.height - 70; // leave room for the footer
  let y = M;

  const text = (s: string, x: number, yy: number, o: PDFKit.Mixins.TextOptions = {}) => doc.text(s, x, yy, o);
  const label = (s: string, x: number, yy: number, w: number) => { doc.font("Helvetica-Bold").fontSize(7.5).fillColor(MUTED); text(s.toUpperCase(), x, yy, { width: w, characterSpacing: 0.6 }); };

  // ---- Header: seller on the left, document title and numbers on the right ----
  const leftW = 290;
  doc.font("Helvetica-Bold").fontSize(15).fillColor(INK);
  text(d.seller.name || "Your business", M, y, { width: leftW });
  doc.font("Helvetica").fontSize(8.5).fillColor(MUTED);
  if (d.seller.address) text(d.seller.address, M, doc.y + 2, { width: leftW });
  const contact = [d.seller.phone && `Phone: ${d.seller.phone}`, d.seller.email && `Email: ${d.seller.email}`].filter(Boolean).join("   ");
  if (contact) text(contact, M, doc.y + 2, { width: leftW });
  if (d.seller.gstin) { doc.font("Helvetica-Bold").fillColor(INK); text(`GSTIN: ${d.seller.gstin}`, M, doc.y + 2, { width: leftW }); }
  const leftEnd = doc.y;

  const rx = M + W - 200;
  doc.font("Helvetica-Bold").fontSize(22).fillColor(BRAND);
  text(L.title || d.title, rx, y - 2, { width: 200, align: "right" });
  let ry = y + 30;
  const kv = (k: string, v: string) => {
    doc.font("Helvetica").fontSize(8.5).fillColor(MUTED); text(k, rx, ry, { width: 80 });
    doc.font("Helvetica-Bold").fillColor(INK); text(v, rx + 80, ry, { width: 120, align: "right" });
    ry += 14;
  };
  kv(L.quotationNo, d.number);
  kv(L.date, date(d.issuedAt ?? new Date()));
  if (d.validUntil) kv(L.validUntil, date(d.validUntil));

  y = Math.max(leftEnd, ry) + 12;
  doc.moveTo(M, y).lineTo(M + W, y).lineWidth(1.2).strokeColor(BRAND).stroke();
  y += 14;

  // ---- Parties ----
  const c = d.customer;
  const half = (W - 20) / 2;
  label(L.quotationFor, M, y, half);
  doc.font("Helvetica-Bold").fontSize(11).fillColor(INK);
  text(c.companyName || c.name || "", M, y + 12, { width: half });
  doc.font("Helvetica").fontSize(9).fillColor(INK);
  if (c.companyName && c.name && c.name !== c.companyName) text(`${L.attn} ${c.name}`, M, doc.y + 1, { width: half });
  if (c.address) { doc.fillColor(MUTED); text(c.address, M, doc.y + 1, { width: half }); doc.fillColor(INK); }
  const contactLine = [c.mobile && `Mobile: ${c.mobile}`, c.email && `Email: ${c.email}`].filter(Boolean).join("   ");
  if (contactLine) text(contactLine, M, doc.y + 1, { width: half });
  if (c.gstNumber) { doc.font("Helvetica-Bold"); text(`GSTIN: ${c.gstNumber}`, M, doc.y + 1, { width: half }); }
  const partiesLeftEnd = doc.y;

  const intra = isIntraState(d.seller.state, c.state);
  const bx = M + half + 20;
  label(L.supplyDetails, bx, y, half);
  doc.font("Helvetica").fontSize(9).fillColor(INK);
  let by = y + 12;
  const row = (k: string, v: string) => { doc.fillColor(MUTED).font("Helvetica"); text(k, bx, by, { width: 90 }); doc.fillColor(INK).font("Helvetica-Bold"); text(v, bx + 90, by, { width: half - 90 }); by = Math.max(by + 13, doc.y + 2); };
  row(L.placeOfSupply, c.state || d.seller.state || "-");
  row(L.gstType, intra ? L.gstTypeIntra : L.gstTypeInter);
  y = Math.max(partiesLeftEnd, by) + 16;

  // ---- Items table ----
  const cols = [
    { h: L.colNo, w: 22, a: "left" as const },
    { h: L.colItem, w: 165, a: "left" as const },
    { h: L.colQty, w: 34, a: "right" as const },
    { h: L.colRate, w: 66, a: "right" as const },
    { h: L.colDiscount, w: 58, a: "right" as const },
    { h: L.colTaxable, w: 64, a: "right" as const },
    { h: L.colGst, w: 34, a: "right" as const },
    { h: L.colAmount, w: 68, a: "right" as const },
  ];
  const xs: number[] = [];
  cols.reduce((x, col) => { xs.push(x); return x + col.w; }, M);
  const tableHeader = () => {
    doc.rect(M, y, W, 20).fill(TINT);
    doc.font("Helvetica-Bold").fontSize(8).fillColor(BRAND);
    cols.forEach((col, i) => text(col.h, xs[i] + (i === 0 ? 6 : 0), y + 6.5, { width: col.w - (i === 0 ? 6 : 6), align: col.a }));
    y += 24;
  };
  tableHeader();
  d.lines.forEach((l, i) => {
    doc.font("Helvetica-Bold").fontSize(9);
    const nameH = doc.heightOfString(l.productName, { width: cols[1].w - 8 });
    doc.font("Helvetica").fontSize(8);
    const descH = l.description ? doc.heightOfString(l.description, { width: cols[1].w - 8 }) + 1 : 0;
    const rowH = nameH + descH + (l.sku ? 11 : 0) + 10;
    if (y + rowH > bottom()) { doc.addPage(); y = M; tableHeader(); }
    const top = y + 4;
    doc.font("Helvetica").fontSize(9).fillColor(MUTED); text(String(i + 1), xs[0] + 6, top, { width: cols[0].w - 6 });
    doc.font("Helvetica-Bold").fontSize(9).fillColor(INK); text(l.productName, xs[1], top, { width: cols[1].w - 8 });
    if (l.description) { doc.font("Helvetica").fontSize(8).fillColor(MUTED); text(l.description, xs[1], top + nameH + 1, { width: cols[1].w - 8 }); }
    if (l.sku) { doc.font("Helvetica").fontSize(7.5).fillColor(MUTED); text(`SKU: ${l.sku}`, xs[1], top + nameH + descH + 1, { width: cols[1].w - 8 }); }
    doc.font("Helvetica").fontSize(9).fillColor(INK);
    const cells = [String(l.quantity), money(l.unitPrice), l.discountAmount ? money(l.discountAmount) : "-", money(l.taxableValue ?? l.lineTotal), l.taxRate ? `${l.taxRate}%` : "-"];
    cells.forEach((v, k) => text(v, xs[k + 2], top, { width: cols[k + 2].w - 6, align: "right" }));
    doc.font("Helvetica-Bold"); text(money(l.lineTotal), xs[7], top, { width: cols[7].w - 6, align: "right" });
    y += rowH;
    doc.moveTo(M, y).lineTo(M + W, y).lineWidth(0.5).strokeColor(LINE).stroke();
  });
  y += 12;

  // ---- Totals (right) with notes and amount in words (left) ----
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
  const totalsW = 210;
  const tx = M + W - totalsW;
  const need = 40 + (3 + taxRows.length) * 15 + 34;
  if (y + need > bottom()) { doc.addPage(); y = M; }
  const totalsTop = y;
  const trow = (k: string, v: string, o: { bold?: boolean; color?: string } = {}) => {
    doc.font(o.bold ? "Helvetica-Bold" : "Helvetica").fontSize(9).fillColor(o.color ?? (o.bold ? INK : MUTED));
    text(k, tx, y, { width: 110 }); doc.fillColor(INK).font(o.bold ? "Helvetica-Bold" : "Helvetica"); text(v, tx + 100, y, { width: totalsW - 100, align: "right" });
    y += 15;
  };
  trow(L.itemsTotal, money(gross));
  if (discount) trow(L.discount, "- " + money(discount));
  trow(L.taxableValue, money(taxable));
  if (taxRows.length) taxRows.forEach(([k, v]) => trow(k, money(v)));
  else trow("GST", money(0));
  y += 2;
  doc.roundedRect(tx - 8, y - 4, totalsW + 8, 28, 6).fill(BRAND);
  doc.font("Helvetica-Bold").fontSize(11).fillColor("#ffffff");
  text(L.total, tx + 4, y + 4, { width: 80 }); text(money(d.grandTotal), tx + 60, y + 4, { width: totalsW - 66, align: "right" });
  y += 34;
  const totalsEnd = y;

  // left column: amount in words + notes
  let ly = totalsTop;
  const lw = W - totalsW - 24;
  label(L.amountInWords, M, ly, lw);
  doc.font("Helvetica-Bold").fontSize(9).fillColor(INK); text(rupeesInWords(d.grandTotal), M, ly + 11, { width: lw });
  ly = doc.y + 10;
  if (d.notes) {
    label(L.notes, M, ly, lw);
    doc.font("Helvetica").fontSize(9).fillColor(INK); text(d.notes, M, ly + 11, { width: lw });
    ly = doc.y + 6;
  }
  y = Math.max(totalsEnd, ly) + 10;

  // ---- Terms and bank details ----
  const block = (title: string, body: string, x: number, w: number) => {
    label(title, x, y, w);
    doc.font("Helvetica").fontSize(8.5).fillColor(INK); text(body, x, y + 11, { width: w, lineGap: 2 });
    return doc.y;
  };
  const terms = (d.terms ?? "").trim();
  const bank = (d.seller.bankDetails ?? "").trim();
  if (terms || bank) {
    doc.font("Helvetica").fontSize(8.5);
    const th = terms ? doc.heightOfString(terms, { width: bank ? W * 0.58 : W, lineGap: 2 }) : 0;
    const bh = bank ? doc.heightOfString(bank, { width: W * 0.36, lineGap: 2 }) : 0;
    if (y + Math.max(th, bh) + 20 > bottom()) { doc.addPage(); y = M; }
    const e1 = terms ? block(L.terms, terms, M, bank ? W * 0.58 : W) : y;
    const e2 = bank ? block(L.bankDetails, bank, M + W * 0.64, W * 0.36) : y;
    y = Math.max(e1, e2) + 16;
  }

  // ---- Signature ----
  if (y + 70 > bottom()) { doc.addPage(); y = M; }
  doc.font("Helvetica").fontSize(9).fillColor(MUTED); text(`${L.signatoryFor} ${d.seller.name || "the business"}`.trim(), M + W - 190, y, { width: 190, align: "right" });
  doc.moveTo(M + W - 170, y + 48).lineTo(M + W, y + 48).lineWidth(0.7).strokeColor(MUTED).stroke();
  doc.font("Helvetica-Bold").fontSize(8.5).fillColor(INK); text(L.signatory, M + W - 190, y + 53, { width: 190, align: "right" });
}

function addFooters(doc: PDFKit.PDFDocument, d: DocData) {
  const range = doc.bufferedPageRange();
  for (let i = range.start; i < range.start + range.count; i++) {
    doc.switchToPage(i);
    const W = doc.page.width - M * 2;
    const y = doc.page.height - 44;
    doc.page.margins.bottom = 0; // writing in the footer must not trigger a new page
    doc.moveTo(M, y - 8).lineTo(M + W, y - 8).lineWidth(0.5).strokeColor(LINE).stroke();
    doc.font("Helvetica").fontSize(7.5).fillColor(MUTED);
    doc.text(withLabels(d.labels).footer, M, y, { width: W * 0.75, lineBreak: false });
    doc.text(`${d.number}  ·  Page ${i - range.start + 1} of ${range.count}`, M + W - 170, y, { width: 170, align: "right", lineBreak: false });
  }
}

export function renderPdf(data: DocData): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: "A4", margin: M, bufferPages: true, info: { Title: `${data.title} ${data.number}`, Author: data.seller.name ?? "" } });
    const chunks: Buffer[] = [];
    doc.on("data", (c: Buffer) => chunks.push(c));
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);
    render(doc, data);
    addFooters(doc, data);
    doc.end();
  });
}
