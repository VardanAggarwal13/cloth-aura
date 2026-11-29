/** Downloading a table as CSV or Excel. Runs in the browser; the Excel library is loaded only when someone exports. */

export type Cell = string | number | null | undefined;
export interface ExportColumn { header: string; /** "money" cells hold rupees and get a ₹ number format in Excel. */ kind?: "text" | "int" | "money" | "percent"; width?: number }
export interface ExportSheet { name: string; title?: string; columns: ExportColumn[]; rows: Cell[][]; /** An optional last row, e.g. totals. */ totals?: Cell[] }

function save(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** A cell that starts with = + - @ would run as a formula when the file is opened, so it is written as plain text. */
const safe = (v: string) => (/^[=+\-@\t\r]/.test(v) ? `'${v}` : v);
const csvCell = (v: Cell) => {
  if (v === null || v === undefined) return "";
  const s = typeof v === "number" ? String(v) : safe(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

/** The CSV text for a sheet. The first line is the column names; amounts are plain rupee numbers. */
export function toCsv(sheet: ExportSheet): string {
  const lines = [sheet.columns.map((c) => csvCell(c.header)), ...sheet.rows, ...(sheet.totals ? [sheet.totals] : [])].map((r) => r.map(csvCell).join(","));
  // The BOM makes Excel read ₹ and other characters correctly.
  return "\uFEFF" + lines.join("\r\n");
}

export function downloadCsv(filename: string, sheet: ExportSheet) {
  save(new Blob([toCsv(sheet)], { type: "text/csv;charset=utf-8" }), `${filename}.csv`);
}

const FORMAT: Record<NonNullable<ExportColumn["kind"]>, string | undefined> = { text: undefined, int: "#,##0", money: "\"₹\"#,##,##0.00", percent: "0.0\"%\"" };

/** The .xlsx bytes for a sheet. */
export async function toXlsx(sheet: ExportSheet): Promise<ArrayBuffer> {
  // exceljs is a CommonJS package: depending on the bundler its API is on `default` or on the module itself
  const mod = await import("exceljs");
  const ExcelJS = (mod as unknown as { default?: typeof mod }).default ?? mod;
  const wb = new ExcelJS.Workbook();
  wb.creator = "Showroom CRM";
  wb.created = new Date();
  const ws = wb.addWorksheet(sheet.name.slice(0, 31), { views: [{ state: "frozen", ySplit: sheet.title ? 3 : 1 }] });

  let headRow = 1;
  if (sheet.title) {
    ws.mergeCells(1, 1, 1, sheet.columns.length);
    const t = ws.getCell(1, 1);
    t.value = sheet.title;
    t.font = { bold: true, size: 14, color: { argb: "FF3B2BA8" } };
    ws.getRow(1).height = 24;
    headRow = 3;
  }
  const head = ws.getRow(headRow);
  sheet.columns.forEach((c, i) => {
    const cell = head.getCell(i + 1);
    cell.value = c.header;
    cell.font = { bold: true, color: { argb: "FFFFFFFF" } };
    cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF5B3FD9" } };
    cell.alignment = { vertical: "middle", horizontal: c.kind && c.kind !== "text" ? "right" : "left" };
    ws.getColumn(i + 1).width = c.width ?? Math.max(14, c.header.length + 4);
  });
  head.height = 22;

  const put = (values: Cell[], bold = false) => {
    const row = ws.addRow(values.map((v) => (v === undefined ? null : v)));
    row.eachCell({ includeEmpty: true }, (cell, col) => {
      const kind = sheet.columns[col - 1]?.kind ?? "text";
      const fmt = FORMAT[kind];
      if (fmt && typeof cell.value === "number") cell.numFmt = fmt;
      if (kind !== "text") cell.alignment = { horizontal: "right" };
      if (bold) { cell.font = { bold: true }; cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFF1EEFF" } }; cell.border = { top: { style: "thin", color: { argb: "FFB8AEF0" } } }; }
    });
  };
  sheet.rows.forEach((r) => put(r));
  if (sheet.totals) put(sheet.totals, true);

  return (await wb.xlsx.writeBuffer()) as ArrayBuffer;
}

export async function downloadXlsx(filename: string, sheet: ExportSheet) {
  save(new Blob([await toXlsx(sheet)], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }), `${filename}.xlsx`);
}
