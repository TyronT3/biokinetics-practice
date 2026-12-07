import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Link, useNavigate, useParams } from "react-router";
import { Loading } from "@/components/AdminLayout";
import { Icd10Input, TariffInput } from "@/components/CodeInputs";
import { icdProblem, priceFor, splitIcd, type Icd10, type TariffCode } from "@/lib/codes";
import { formValues, PaymentBadge } from "@/components/ui";
import { useRun, useTitle } from "@/lib/feedback";
import { invoiceLabel, lineTotal, loadInvoice, type FullInvoice } from "@/lib/invoices";
import { centsToInput, formatMoney, parseMoney } from "@/lib/money";
import { loadSettings } from "@/lib/settings";
import { useSettings } from "@/lib/queries";
import { must, supabase } from "@/lib/supabase";
import { formatDate, isDate, todayLocal } from "@/lib/time";
import { PAYMENT_METHODS } from "@/lib/types";

export default function InvoicePage() {
  const id = Number(useParams().id);
  const q = useQuery({ queryKey: ["invoice", id], queryFn: () => loadInvoice(id) });
  useTitle(q.data ? `Invoice ${invoiceLabel(q.data)}` : "Invoice");

  if (q.isPending) return <Loading />;
  if (q.isError) return <div className="alert-error">Invoice not found.</div>;
  const inv = q.data;

  return (
    <div className="space-y-6">
      <div>
        <Link to="/admin/invoices" className="text-sm">
          ← Invoices
        </Link>
        <div className="mt-1 flex flex-wrap items-center gap-3">
          <h1>Invoice {invoiceLabel(inv)}</h1>
          <PaymentBadge status={inv.paymentStatus} />
          {inv.sent_at && <span className="text-xs text-slate-500">Emailed {formatDate(inv.sent_at.slice(0, 10))}</span>}
        </div>
        <p className="text-slate-600">
          <Link to={`/admin/clients/${inv.client_id}`}>
            {inv.client.first_name} {inv.client.last_name}
          </Link>
          {inv.client.medical_aid_name && ` · ${inv.client.medical_aid_name} ${inv.client.medical_aid_number}`}
        </p>
      </div>

      {inv.status === "draft" ? <DraftEditor key={inv.id + inv.created_at} inv={inv} /> : <IssuedView inv={inv} />}
    </div>
  );
}

// ---------------------------------------------------------------- draft editing

type EditLine = {
  key: number;
  appointment_id: number | null;
  service_date: string;
  tariff_code: string;
  icd10: string;
  description: string;
  quantity: string;
  unit_price: string;
};

let nextKey = 1;

function DraftEditor({ inv }: { inv: FullInvoice }) {
  const navigate = useNavigate();
  const { run, busy } = useRun();
  const [lines, setLines] = useState<EditLine[]>(() =>
    inv.lines.map((l) => ({
      key: nextKey++,
      appointment_id: l.appointment_id,
      service_date: l.service_date,
      tariff_code: l.tariff_code,
      icd10: l.icd10,
      description: l.description,
      quantity: String(l.quantity),
      unit_price: centsToInput(l.unit_price_cents),
    })),
  );

  const update = (key: number, patch: Partial<EditLine>) =>
    setLines((ls) => ls.map((l) => (l.key === key ? { ...l, ...patch } : l)));

  // Picking a known tariff code fills in its description and the right price for this client's scheme.
  const pickTariff = async (key: number, t: TariffCode) => {
    if (t.description) update(key, { description: t.description });
    try {
      const price = await priceFor(t.code, inv.client.medical_aid_name);
      if (price !== null) update(key, { unit_price: centsToInput(price) });
    } catch {
      update(key, { unit_price: centsToInput(t.default_price_cents) });
    }
  };
  const addLine = () =>
    setLines((ls) => [
      ...ls,
      {
        key: nextKey++,
        appointment_id: null,
        service_date: ls.at(-1)?.service_date ?? todayLocal(),
        tariff_code: "",
        icd10: ls.at(-1)?.icd10 ?? inv.client.default_icd10,
        description: "",
        quantity: "1",
        unit_price: "0.00",
      },
    ]);

  const total = lines.reduce((s, l) => s + (parseMoney(l.unit_price) ?? 0) * (Number(l.quantity) || 0), 0);

  /** ICD-10 problems a medical aid would reject the claim for. */
  async function codeWarnings(): Promise<string[]> {
    const all = lines.flatMap((l) => splitIcd(l.icd10));
    const rows = all.length
      ? (must(await supabase.from("icd10_codes").select("*").in("code", [...new Set(all)])) as Icd10[])
      : [];
    const byCode = Object.fromEntries(rows.map((r) => [r.code, r]));
    return lines.flatMap((l, i) => {
      const codes = splitIcd(l.icd10);
      if (codes.length === 0) return [`Line ${i + 1}: no ICD-10 code`];
      return codes
        .map((c, j) => icdProblem(c, byCode[c], j === 0))
        .filter((p): p is string => !!p)
        .map((p) => `Line ${i + 1}: ${p}`);
    });
  }

  async function submit(form: HTMLFormElement, issue: boolean) {
    const v = formValues(form);
    if (issue) {
      const warnings = await codeWarnings().catch(() => []);
      const message = ["Medical aids may reject this invoice:", "", ...warnings, "", "Issue it anyway?"].join("\n");
      if (warnings.length && !confirm(message)) {
        return;
      }
    }
    await run(
      async () => {
        if (!isDate(v.issue_date) || !isDate(v.due_date)) throw new Error("Enter valid invoice and due dates.");
        const payload = lines.map((l, i) => {
          const price = parseMoney(l.unit_price);
          const qty = Math.round(Number(l.quantity));
          if (!l.description.trim()) throw new Error(`Line ${i + 1}: description is required.`);
          if (!isDate(l.service_date)) throw new Error(`Line ${i + 1}: enter a valid date.`);
          if (price === null) throw new Error(`Line ${i + 1}: enter a valid amount.`);
          if (!(qty > 0)) throw new Error(`Line ${i + 1}: quantity must be at least 1.`);
          return {
            appointment_id: l.appointment_id,
            service_date: l.service_date,
            tariff_code: l.tariff_code.trim(),
            icd10: l.icd10.trim(),
            description: l.description.trim(),
            quantity: qty,
            unit_price_cents: price,
          };
        });
        must(
          await supabase.rpc("save_invoice", {
            p_invoice_id: inv.id,
            p_issue_date: v.issue_date,
            p_due_date: v.due_date,
            p_notes: v.notes,
            p_lines: payload,
          }),
        );
        if (issue) must(await supabase.rpc("issue_invoice", { p_invoice_id: inv.id }));
      },
      issue ? "Invoice issued." : "Draft saved.",
    );
  }

  const deleteDraft = () =>
    confirm("Delete this draft?") &&
    run(async () => {
      must(await supabase.from("invoices").delete().eq("id", inv.id).eq("status", "draft"));
      navigate(`/admin/clients/${inv.client_id}`, { replace: true });
    }, "Draft deleted.");

  return (
    <form
      className="space-y-6"
      onSubmit={(e) => {
        e.preventDefault();
        const submitter = (e.nativeEvent as SubmitEvent).submitter as HTMLButtonElement | null;
        submit(e.currentTarget, submitter?.value === "issue");
      }}
    >
      <section className="card grid gap-4 sm:grid-cols-3">
        <div>
          <label className="label">Invoice date</label>
          <input type="date" name="issue_date" className="input" defaultValue={inv.issue_date} required />
        </div>
        <div>
          <label className="label">Due date</label>
          <input type="date" name="due_date" className="input" defaultValue={inv.due_date} required />
        </div>
        <div className="sm:col-span-3">
          <label className="label">Notes on invoice</label>
          <textarea name="notes" rows={2} className="input" defaultValue={inv.notes} />
        </div>
      </section>

      <section className="card overflow-x-auto p-0">
        <table className="table min-w-[1100px]">
          <thead>
            <tr>
              <th className="w-36">Date</th>
              <th className="w-28">Tariff code</th>
              <th className="w-64">ICD-10</th>
              <th>Description</th>
              <th className="w-20">Qty</th>
              <th className="w-32">Unit price (R)</th>
              <th className="w-28 text-right">Amount</th>
              <th className="w-10" />
            </tr>
          </thead>
          <tbody>
            {lines.map((l) => (
              <tr key={l.key}>
                <td>
                  <input type="date" className="input" value={l.service_date} onChange={(e) => update(l.key, { service_date: e.target.value })} />
                </td>
                <td>
                  <TariffInput
                    value={l.tariff_code}
                    onChange={(v) => update(l.key, { tariff_code: v })}
                    onPick={(t) => pickTariff(l.key, t)}
                  />
                </td>
                <td>
                  <Icd10Input value={l.icd10} onChange={(v) => update(l.key, { icd10: v })} placeholder="Code or words" />
                </td>
                <td>
                  <input className="input" value={l.description} onChange={(e) => update(l.key, { description: e.target.value })} />
                </td>
                <td>
                  <input
                    type="number"
                    min={1}
                    className="input"
                    value={l.quantity}
                    onChange={(e) => update(l.key, { quantity: e.target.value })}
                  />
                </td>
                <td>
                  <input
                    className="input"
                    inputMode="decimal"
                    value={l.unit_price}
                    onChange={(e) => update(l.key, { unit_price: e.target.value })}
                  />
                </td>
                <td className="pt-4 text-right">
                  {formatMoney((parseMoney(l.unit_price) ?? 0) * (Number(l.quantity) || 0))}
                </td>
                <td>
                  <button
                    type="button"
                    title="Remove line"
                    className="btn btn-sm btn-danger mt-1"
                    onClick={() => setLines((ls) => ls.filter((x) => x.key !== l.key))}
                  >
                    ✕
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr>
              <td colSpan={6}>
                <button type="button" className="btn btn-sm" onClick={addLine}>
                  + Add line
                </button>
              </td>
              <td className="text-right font-semibold">{formatMoney(total)}</td>
              <td />
            </tr>
          </tfoot>
        </table>
      </section>

      <div className="flex flex-wrap items-center gap-2">
        <button className="btn" name="intent" value="save" disabled={busy}>
          Save draft
        </button>
        <button className="btn btn-primary" name="intent" value="issue" disabled={busy || lines.length === 0}>
          Save &amp; issue
        </button>
        <PdfButton inv={inv} label="Preview PDF" />
        <button type="button" className="btn btn-danger ml-auto" disabled={busy} onClick={deleteDraft}>
          Delete draft
        </button>
      </div>
      <p className="text-xs text-slate-500">
        Issuing gives the invoice its permanent number and locks it. To fix an issued invoice, void it and create a new
        one.
      </p>
    </form>
  );
}

// ---------------------------------------------------------------- issued / void

function IssuedView({ inv }: { inv: FullInvoice }) {
  const { run, busy } = useRun();
  const settings = useSettings();

  const voidIt = () =>
    confirm("Void this invoice? Its sessions can then be invoiced again.") &&
    run(async () => {
      must(await supabase.from("invoices").update({ status: "void" }).eq("id", inv.id).eq("status", "issued"));
    }, "Invoice voided.");

  async function addPayment(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const v = formValues(form);
    const ok = await run(async () => {
      const amount = parseMoney(v.amount);
      if (!amount || amount <= 0) throw new Error("Enter a payment amount.");
      if (!isDate(v.paid_on)) throw new Error("Enter the payment date.");
      must(
        await supabase
          .from("payments")
          .insert({ invoice_id: inv.id, paid_on: v.paid_on, amount_cents: amount, method: v.method, reference: v.reference }),
      );
    }, "Payment recorded.");
    if (ok) form.reset();
  }

  const deletePayment = (pid: number) =>
    confirm("Remove this payment?") &&
    run(async () => {
      must(await supabase.from("payments").delete().eq("id", pid));
    }, "Payment removed.");

  async function email(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const to = formValues(e.currentTarget).to;
    await run(async () => {
      const pdf = await makePdf(inv);
      const { data, error } = await supabase.functions.invoke("send-email", {
        body: { type: "invoice", invoice_id: inv.id, to, pdf_base64: toBase64(pdf) },
      });
      if (error) throw new Error(await functionError(error));
      if (!data?.sent) throw new Error(data?.error ?? "Email was not sent.");
    }, `Invoice emailed to ${to}.`);
  }

  return (
    <div className="grid gap-6 lg:grid-cols-3">
      <div className="space-y-6 lg:col-span-2">
        <section className="card overflow-x-auto p-0">
          <table className="table">
            <thead>
              <tr>
                <th>Date</th>
                <th>Tariff</th>
                <th>ICD-10</th>
                <th>Description</th>
                <th className="text-right">Qty</th>
                <th className="text-right">Unit</th>
                <th className="text-right">Amount</th>
              </tr>
            </thead>
            <tbody>
              {inv.lines.map((l) => (
                <tr key={l.id}>
                  <td className="whitespace-nowrap">{formatDate(l.service_date)}</td>
                  <td>{l.tariff_code}</td>
                  <td>{l.icd10}</td>
                  <td>{l.description}</td>
                  <td className="text-right">{l.quantity}</td>
                  <td className="text-right">{formatMoney(l.unit_price_cents)}</td>
                  <td className="text-right">{formatMoney(lineTotal(l))}</td>
                </tr>
              ))}
            </tbody>
            <tfoot className="font-medium">
              <tr>
                <td colSpan={6} className="text-right">
                  Total
                </td>
                <td className="text-right">{formatMoney(inv.totalCents)}</td>
              </tr>
              <tr>
                <td colSpan={6} className="text-right">
                  Paid
                </td>
                <td className="text-right">{formatMoney(inv.paidCents)}</td>
              </tr>
              <tr>
                <td colSpan={6} className="text-right">
                  Balance due
                </td>
                <td className="text-right text-base">{formatMoney(inv.balanceCents)}</td>
              </tr>
            </tfoot>
          </table>
        </section>
        <p className="text-sm text-slate-500">
          Issued {formatDate(inv.issue_date)} · due {formatDate(inv.due_date)}
          {inv.notes && ` · ${inv.notes}`}
        </p>

        {inv.status === "issued" && (
          <section className="card">
            <h2 className="mb-3">Payments</h2>
            {inv.payments.length > 0 && (
              <table className="table mb-4">
                <tbody>
                  {inv.payments.map((p) => (
                    <tr key={p.id}>
                      <td>{formatDate(p.paid_on)}</td>
                      <td>{p.method}</td>
                      <td>{p.reference}</td>
                      <td className="text-right">{formatMoney(p.amount_cents)}</td>
                      <td className="text-right">
                        <button className="btn btn-sm btn-danger" disabled={busy} onClick={() => deletePayment(p.id)}>
                          Remove
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
            <form onSubmit={addPayment} className="grid gap-3 sm:grid-cols-5">
              <input type="date" name="paid_on" className="input" defaultValue={todayLocal()} required />
              <input
                name="amount"
                className="input"
                inputMode="decimal"
                placeholder="Amount"
                defaultValue={inv.balanceCents > 0 ? centsToInput(inv.balanceCents) : ""}
                required
              />
              <select name="method" className="input">
                {PAYMENT_METHODS.map((m) => (
                  <option key={m}>{m}</option>
                ))}
              </select>
              <input name="reference" className="input" placeholder="Reference" />
              <button className="btn btn-primary" disabled={busy}>
                Record payment
              </button>
            </form>
          </section>
        )}
      </div>

      <div className="space-y-6">
        <section className="card space-y-3">
          <h2>Send</h2>
          <PdfButton inv={inv} label="Download PDF" />
          {inv.status === "issued" && (
            <form onSubmit={email} className="space-y-2">
              <label className="label">Email to</label>
              <input name="to" type="email" className="input" defaultValue={inv.client.email} required />
              <button className="btn w-full" disabled={busy || !settings.data}>
                Email invoice
              </button>
            </form>
          )}
        </section>
        {inv.status === "issued" && (
          <section className="card">
            <button className="btn btn-danger" disabled={busy} onClick={voidIt}>
              Void invoice
            </button>
          </section>
        )}
      </div>
    </div>
  );
}

function PdfButton({ inv, label }: { inv: FullInvoice; label: string }) {
  const { run, busy } = useRun();
  return (
    <button
      type="button"
      className="btn"
      disabled={busy}
      onClick={() =>
        run(async () => {
          const pdf = await makePdf(inv);
          const url = URL.createObjectURL(new Blob([pdf as BlobPart], { type: "application/pdf" }));
          const a = document.createElement("a");
          a.href = url;
          a.download = `${invoiceLabel(inv)}.pdf`;
          a.click();
          setTimeout(() => URL.revokeObjectURL(url), 10_000);
        })
      }
    >
      {label}
    </button>
  );
}

function toBase64(bytes: Uint8Array): string {
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

async function functionError(error: unknown): Promise<string> {
  // supabase-js wraps non-2xx responses; the body has our message.
  const ctx = (error as { context?: Response }).context;
  if (ctx && typeof ctx.json === "function") {
    try {
      const body = await ctx.json();
      if (body?.error) return body.error;
    } catch {
      /* fall through */
    }
  }
  if (error instanceof Error && error.message.includes("Failed to send a request")) {
    return "The email function isn't deployed yet.";
  }
  return error instanceof Error ? error.message : "Email failed.";
}

/** pdf-lib is large, so only load it when a PDF is needed. */
async function makePdf(inv: FullInvoice): Promise<Uint8Array> {
  const [{ renderInvoicePdf }, settings] = await Promise.all([import("@/lib/invoice-pdf"), loadSettings()]);
  return renderInvoicePdf(inv, settings);
}
