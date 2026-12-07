import { useQuery } from "@tanstack/react-query";
import { Link, useSearchParams } from "react-router";
import { Loading } from "@/components/AdminLayout";
import { PaymentBadge } from "@/components/ui";
import { useTitle } from "@/lib/feedback";
import { invoiceLabel, rowStatus } from "@/lib/invoices";
import { formatMoney } from "@/lib/money";
import { fetchAppointments, fetchInvoices } from "@/lib/queries";
import { formatDate } from "@/lib/time";

const FILTERS = [
  { key: "all", label: "All" },
  { key: "outstanding", label: "Outstanding" },
  { key: "draft", label: "Drafts" },
  { key: "uninvoiced", label: "Not yet invoiced" },
];

export default function InvoicesPage() {
  useTitle("Invoices");
  const [params, setParams] = useSearchParams();
  const filter = params.get("filter") ?? "all";

  const invoices = useQuery({ queryKey: ["invoices"], queryFn: () => fetchInvoices() });
  const uninvoiced = useQuery({
    queryKey: ["uninvoiced"],
    queryFn: () => fetchAppointments((q) => q.eq("status", "completed").is("invoice_id", null).order("start_at")),
  });

  if (!invoices.data || !uninvoiced.data) return <Loading />;
  const rows = invoices.data.filter((i) =>
    filter === "outstanding"
      ? i.status === "issued" && i.total_cents > i.paid_cents
      : filter === "draft"
        ? i.status === "draft"
        : true,
  );
  const outstanding = invoices.data
    .filter((i) => i.status === "issued")
    .reduce((s, i) => s + Math.max(0, i.total_cents - i.paid_cents), 0);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-baseline justify-between gap-3">
        <h1>Invoices</h1>
        <span className="text-sm text-slate-600">
          Outstanding: <strong>{formatMoney(outstanding)}</strong>
        </span>
      </div>
      <div className="flex flex-wrap gap-1">
        {FILTERS.map((f) => (
          <button
            key={f.key}
            onClick={() => setParams(f.key === "all" ? {} : { filter: f.key })}
            className={`cursor-pointer rounded-md px-3 py-1.5 text-sm ${
              filter === f.key ? "bg-brand-600 text-white" : "bg-white text-slate-600 hover:bg-slate-100"
            }`}
          >
            {f.label}
            {f.key === "uninvoiced" && uninvoiced.data.length > 0 && ` (${uninvoiced.data.length})`}
          </button>
        ))}
      </div>

      {filter === "uninvoiced" ? (
        <div className="card overflow-x-auto p-0">
          <table className="table">
            <thead>
              <tr>
                <th>Date</th>
                <th>Client</th>
                <th>Session</th>
                <th className="text-right">Price</th>
              </tr>
            </thead>
            <tbody>
              {uninvoiced.data.map((a) => (
                <tr key={a.id}>
                  <td>{formatDate(a.start_at)}</td>
                  <td>
                    <Link to={`/admin/clients/${a.client_id}`}>
                      {a.first_name} {a.last_name}
                    </Link>
                  </td>
                  <td>{a.session_name}</td>
                  <td className="text-right">{a.price_cents ? formatMoney(a.price_cents) : ""}</td>
                </tr>
              ))}
              {uninvoiced.data.length === 0 && (
                <tr>
                  <td colSpan={4} className="py-6 text-center text-slate-500">
                    Every completed session has been invoiced.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
          <p className="px-3 py-2 text-xs text-slate-500">Open a client to invoice their sessions together.</p>
        </div>
      ) : (
        <div className="card overflow-x-auto p-0">
          <table className="table">
            <thead>
              <tr>
                <th>Invoice</th>
                <th>Client</th>
                <th>Date</th>
                <th>Due</th>
                <th className="text-right">Total</th>
                <th className="text-right">Balance</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((i) => (
                <tr key={i.id}>
                  <td>
                    <Link to={`/admin/invoices/${i.id}`}>{invoiceLabel(i)}</Link>
                  </td>
                  <td>
                    {i.first_name} {i.last_name}
                  </td>
                  <td className="whitespace-nowrap">{formatDate(i.issue_date)}</td>
                  <td className="whitespace-nowrap">{formatDate(i.due_date)}</td>
                  <td className="text-right">{formatMoney(i.total_cents)}</td>
                  <td className="text-right">{i.status === "issued" ? formatMoney(i.total_cents - i.paid_cents) : ""}</td>
                  <td>
                    <PaymentBadge status={rowStatus(i)} />
                  </td>
                </tr>
              ))}
              {rows.length === 0 && (
                <tr>
                  <td colSpan={7} className="py-6 text-center text-slate-500">
                    No invoices here.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
