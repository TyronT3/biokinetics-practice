import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from "pdf-lib";
import type { FullInvoice } from "./invoices";
import { invoiceLabel, lineTotal } from "./invoices";
import { formatMoney } from "./money";
import type { Settings } from "./settings";
import { formatDate } from "./time";

const A4: [number, number] = [595.28, 841.89];
const M = 40; // page margin
const RIGHT = A4[0] - M;
const GREY = rgb(0.4, 0.4, 0.4);
const LINE = rgb(0.8, 0.8, 0.8);

// The built-in PDF fonts only cover Latin-1; replace anything else.
const clean = (s: string) =>
  s
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/[–—]/g, "-")
    .replace(/[^\x20-\x7E\xA0-\xFF\n]/g, "?");

export async function renderInvoicePdf(inv: FullInvoice, settings: Settings): Promise<Uint8Array> {
  const p = settings.practice;
  const pdf = await PDFDocument.create();
  pdf.setTitle(`Invoice ${invoiceLabel(inv)}`);
  pdf.setAuthor(p.name);
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);

  let page: PDFPage = pdf.addPage(A4);
  let y = A4[1] - M;

  const text = (s: string, x: number, yy: number, opts: { size?: number; f?: PDFFont; color?: typeof GREY } = {}) =>
    page.drawText(clean(s), { x, y: yy, size: opts.size ?? 9, font: opts.f ?? font, color: opts.color ?? rgb(0, 0, 0) });

  const textRight = (s: string, xRight: number, yy: number, opts: { size?: number; f?: PDFFont } = {}) => {
    const f = opts.f ?? font;
    const size = opts.size ?? 9;
    text(s, xRight - f.widthOfTextAtSize(clean(s), size), yy, { size, f });
  };

  const wrap = (s: string, width: number, size = 9, f = font): string[] => {
    const out: string[] = [];
    for (const para of clean(s).split("\n")) {
      let line = "";
      for (const word of para.split(/\s+/)) {
        const next = line ? `${line} ${word}` : word;
        if (f.widthOfTextAtSize(next, size) > width && line) {
          out.push(line);
          line = word;
        } else line = next;
      }
      out.push(line);
    }
    return out;
  };

  const hr = (yy: number) =>
    page.drawLine({ start: { x: M, y: yy }, end: { x: RIGHT, y: yy }, thickness: 0.5, color: LINE });

  // ---- Header: practice details (left) and invoice title (right)
  text(p.name, M, y, { size: 16, f: bold });
  textRight(inv.status === "draft" ? "DRAFT INVOICE" : p.vatNumber ? "TAX INVOICE" : "INVOICE", RIGHT, y, {
    size: 16,
    f: bold,
  });
  y -= 16;
  const practiceLines = [
    [p.practitioner, p.qualification].filter(Boolean).join(", "),
    p.practiceNumber && `Practice no: ${p.practiceNumber}`,
    p.hpcsaNumber && `HPCSA no: ${p.hpcsaNumber}`,
    p.vatNumber && `VAT no: ${p.vatNumber}`,
    ...p.address.split("\n"),
    [p.phone, p.email].filter(Boolean).join("  |  "),
  ].filter(Boolean) as string[];
  const metaLines: [string, string][] = [
    ["Invoice no:", invoiceLabel(inv)],
    ["Date:", formatDate(inv.issue_date)],
    ["Due:", formatDate(inv.due_date)],
  ];
  const headerTop = y;
  for (const l of practiceLines) {
    text(l, M, y, { color: GREY });
    y -= 12;
  }
  let my = headerTop;
  for (const [k, v] of metaLines) {
    textRight(k, RIGHT - 90, my, { f: bold });
    textRight(v, RIGHT, my);
    my -= 12;
  }
  y = Math.min(y, my) - 10;
  hr(y);
  y -= 18;

  // ---- Patient and medical aid details
  const c = inv.client;
  const patient: [string, string][] = [
    ["Patient", `${c.first_name} ${c.last_name}`],
    ["ID number", c.id_number],
    ["Date of birth", c.date_of_birth ? formatDate(c.date_of_birth) : ""],
    ["Phone", c.phone],
    ["Email", c.email],
    ["Address", c.address.replace(/\n/g, ", ")],
  ];
  const aid: [string, string][] = [
    ["Medical aid", [c.medical_aid_name, c.medical_aid_plan].filter(Boolean).join(" - ")],
    ["Member no", c.medical_aid_number],
    ["Dependant code", c.dependant_code],
    ["Main member", c.main_member_name],
    ["Main member ID", c.main_member_id_number],
    ["Referred by", c.referring_doctor],
  ];
  const block = (title: string, rows: [string, string][], x: number, startY: number) => {
    let yy = startY;
    text(title, x, yy, { f: bold, size: 10 });
    yy -= 14;
    for (const [k, v] of rows.filter(([, v]) => v)) {
      text(k, x, yy, { color: GREY });
      for (const l of wrap(v, 165)) {
        text(l, x + 80, yy);
        yy -= 12;
      }
    }
    return yy;
  };
  const yLeft = block("Patient", patient, M, y);
  const yRight = c.medical_aid_name || c.medical_aid_number ? block("Medical aid", aid, 300, y) : y;
  y = Math.min(yLeft, yRight) - 8;

  // ---- Line items
  const cols = { date: M, tariff: 105, icd: 155, desc: 215, qty: 425, unit: 490, amount: RIGHT };
  const tableHeader = () => {
    page.drawRectangle({ x: M, y: y - 4, width: RIGHT - M, height: 16, color: rgb(0.94, 0.95, 0.96) });
    text("Date", cols.date + 4, y, { f: bold });
    text("Tariff", cols.tariff, y, { f: bold });
    text("ICD-10", cols.icd, y, { f: bold });
    text("Description", cols.desc, y, { f: bold });
    textRight("Qty", cols.qty, y, { f: bold });
    textRight("Unit", cols.unit, y, { f: bold });
    textRight("Amount", cols.amount - 4, y, { f: bold });
    y -= 18;
  };
  tableHeader();

  for (const l of inv.lines) {
    const desc = wrap(l.description, cols.qty - cols.desc - 30);
    const icd = wrap(l.icd10.replace(/\s*[,;]\s*/g, ", "), cols.desc - cols.icd - 6);
    const rows = Math.max(desc.length, icd.length);
    if (y - rows * 11 < 150) {
      page = pdf.addPage(A4);
      y = A4[1] - M;
      tableHeader();
    }
    text(formatDate(l.service_date).replace(/^\w+, /, ""), cols.date + 4, y);
    text(l.tariff_code, cols.tariff, y);
    icd.forEach((s, i) => text(s, cols.icd, y - i * 11));
    desc.forEach((s, i) => text(s, cols.desc, y - i * 11));
    textRight(String(l.quantity), cols.qty, y);
    textRight(formatMoney(l.unit_price_cents), cols.unit, y);
    textRight(formatMoney(lineTotal(l)), cols.amount - 4, y);
    y -= rows * 11 + 6;
    hr(y + 3);
    y -= 4;
  }

  // ---- Totals
  y -= 6;
  const totals: [string, number][] = [
    ["Total", inv.totalCents],
    ["Paid", inv.paidCents],
    ["Balance due", inv.balanceCents],
  ];
  for (const [label, cents] of totals) {
    const isBalance = label === "Balance due";
    textRight(label, cols.unit, y, { f: bold, size: isBalance ? 11 : 9 });
    textRight(formatMoney(cents), cols.amount - 4, y, { f: bold, size: isBalance ? 11 : 9 });
    y -= isBalance ? 16 : 13;
  }
  // ---- Notes, banking, footer
  y -= 10;
  if (inv.notes) {
    text("Notes", M, y, { f: bold });
    y -= 12;
    for (const l of wrap(inv.notes, RIGHT - M)) {
      text(l, M, y);
      y -= 11;
    }
    y -= 8;
  }
  if (p.bankAccountNumber) {
    text("Banking details", M, y, { f: bold });
    y -= 12;
    for (const l of [
      p.bankAccountName && `Account name: ${p.bankAccountName}`,
      p.bankName && `Bank: ${p.bankName}`,
      `Account no: ${p.bankAccountNumber}`,
      p.bankBranchCode && `Branch code: ${p.bankBranchCode}`,
      `Reference: ${invoiceLabel(inv)}`,
    ].filter(Boolean) as string[]) {
      text(l, M, y);
      y -= 11;
    }
  }
  if (p.invoiceFooter) {
    const lines = wrap(p.invoiceFooter, RIGHT - M, 8);
    lines.forEach((l, i) => text(l, M, M + (lines.length - 1 - i) * 10, { size: 8, color: GREY }));
  }

  return pdf.save();
}
