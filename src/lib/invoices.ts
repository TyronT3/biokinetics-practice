import { supabase, must } from "./supabase";
import { todayLocal } from "./time";
import type { Client, Invoice, InvoiceLine, InvoiceRow, Payment } from "./types";

export type PaymentStatus = "draft" | "void" | "paid" | "partial" | "unpaid" | "overdue";

export const lineTotal = (l: Pick<InvoiceLine, "quantity" | "unit_price_cents">) => l.quantity * l.unit_price_cents;

export function paymentStatus(inv: Pick<Invoice, "status" | "due_date">, totalCents: number, paidCents: number): PaymentStatus {
  if (inv.status === "draft") return "draft";
  if (inv.status === "void") return "void";
  if (totalCents - paidCents <= 0) return "paid";
  if (inv.due_date < todayLocal()) return "overdue";
  return paidCents > 0 ? "partial" : "unpaid";
}

export const rowStatus = (r: InvoiceRow) => paymentStatus(r, r.total_cents, r.paid_cents);

export function invoiceLabel(inv: Pick<Invoice, "id" | "number">): string {
  return inv.number ?? `Draft #${inv.id}`;
}

export type FullInvoice = Invoice & {
  client: Client;
  lines: InvoiceLine[];
  payments: Payment[];
  totalCents: number;
  paidCents: number;
  balanceCents: number;
  paymentStatus: PaymentStatus;
};

export async function loadInvoice(id: number): Promise<FullInvoice> {
  const inv = must(
    await supabase
      .from("invoices")
      .select("*, client:clients(*), lines:invoice_lines(*), payments(*)")
      .eq("id", id)
      .single(),
  ) as unknown as Invoice & { client: Client; lines: InvoiceLine[]; payments: Payment[] };
  inv.lines.sort((a, b) => a.sort_order - b.sort_order || a.service_date.localeCompare(b.service_date) || a.id - b.id);
  inv.payments.sort((a, b) => a.paid_on.localeCompare(b.paid_on) || a.id - b.id);
  const totalCents = inv.lines.reduce((s, l) => s + lineTotal(l), 0);
  const paidCents = inv.payments.reduce((s, p) => s + p.amount_cents, 0);
  return {
    ...inv,
    totalCents,
    paidCents,
    balanceCents: totalCents - paidCents,
    paymentStatus: paymentStatus(inv, totalCents, paidCents),
  };
}
