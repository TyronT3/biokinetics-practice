import { useQuery } from "@tanstack/react-query";
import { Link, useNavigate, useParams } from "react-router";
import { Loading } from "@/components/AdminLayout";
import { ClientFields, formValues, PaymentBadge, StatusBadge } from "@/components/ui";
import { useRun, useTitle } from "@/lib/feedback";
import { invoiceLabel, rowStatus } from "@/lib/invoices";
import { formatMoney } from "@/lib/money";
import { fetchAppointments, fetchInvoices } from "@/lib/queries";
import { must, supabase } from "@/lib/supabase";
import { formatDate, formatTime } from "@/lib/time";
import { CLIENT_FIELDS, type Client } from "@/lib/types";

export default function ClientPage() {
  const params = useParams();
  const id = params.id ? Number(params.id) : null;
  const navigate = useNavigate();
  const { run, busy } = useRun();

  const q = useQuery({
    queryKey: ["client", id],
    enabled: id !== null,
    queryFn: async () => {
      const [client, appts, invoices] = await Promise.all([
        supabase.from("clients").select("*").eq("id", id).maybeSingle().then(must),
        fetchAppointments((q) => q.eq("client_id", id).order("start_at", { ascending: false })),
        fetchInvoices((q) => q.eq("client_id", id)),
      ]);
      return { client: client as Client | null, appts, invoices };
    },
  });
  useTitle(q.data?.client ? `${q.data.client.first_name} ${q.data.client.last_name}` : "Client");

  async function save(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const v = formValues(e.currentTarget);
    const row = Object.fromEntries(CLIENT_FIELDS.map((f) => [f, v[f] ?? ""])) as Record<string, string | null>;
    row.email = (row.email ?? "").toLowerCase();
    row.date_of_birth = row.date_of_birth || null;
    await run(async () => {
      if (id) {
        must(await supabase.from("clients").update(row).eq("id", id));
      } else {
        const created = must(await supabase.from("clients").insert(row).select("id").single()) as { id: number };
        navigate(`/admin/clients/${created.id}`, { replace: true });
      }
    }, id ? "Client saved." : "Client added.");
  }

  async function invoiceSelected(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const ids = new FormData(e.currentTarget).getAll("appointment_id").map(Number);
    await run(async () => {
      if (ids.length === 0) throw new Error("Tick at least one session.");
      const invoiceId = must(await supabase.rpc("create_draft_invoice", { p_client_id: id, p_appointment_ids: ids })) as number;
      navigate(`/admin/invoices/${invoiceId}`);
    }, "Draft invoice created.");
  }

  const remove = () =>
    confirm("Delete this client? This can't be undone.") &&
    run(async () => {
      must(await supabase.from("clients").delete().eq("id", id));
      navigate("/admin/clients", { replace: true });
    }, "Client deleted.");

  if (id === null) {
    return (
      <div className="space-y-4">
        <Link to="/admin/clients" className="text-sm">
          ← Clients
        </Link>
        <h1>New client</h1>
        <form onSubmit={save} className="card space-y-6">
          <ClientFields />
          <button className="btn btn-primary" disabled={busy}>
            Add client
          </button>
        </form>
      </div>
    );
  }

  if (q.isPending) return <Loading />;
  if (!q.data?.client) return <div className="card">Client not found.</div>;
  const { client, appts, invoices } = q.data;
  const uninvoiced = appts.filter((a) => a.status === "completed" && !a.invoice_id).reverse();
  const balance = invoices
    .filter((i) => i.status === "issued")
    .reduce((s, i) => s + i.total_cents - i.paid_cents, 0);

  return (
    <div className="space-y-6">
      <div>
        <Link to="/admin/clients" className="text-sm">
          ← Clients
        </Link>
        <div className="mt-1 flex flex-wrap items-baseline gap-4">
          <h1>
            {client.first_name} {client.last_name}
          </h1>
          {balance !== 0 && (
            <span className={`text-sm font-medium ${balance > 0 ? "text-red-700" : "text-emerald-700"}`}>
              {balance > 0 ? `Owes ${formatMoney(balance)}` : `In credit ${formatMoney(-balance)}`}
            </span>
          )}
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-5">
        <form key={client.id} onSubmit={save} className="card space-y-6 lg:col-span-3">
          <ClientFields client={client} />
          <div className="flex justify-between">
            <button className="btn btn-primary" disabled={busy}>
              Save
            </button>
            {appts.length === 0 && invoices.length === 0 && (
              <button type="button" className="btn btn-danger" disabled={busy} onClick={remove}>
                Delete client
              </button>
            )}
          </div>
        </form>

        <div className="space-y-6 lg:col-span-2">
          <section className="card">
            <h2 className="mb-3">Invoice sessions</h2>
            {uninvoiced.length === 0 ? (
              <p className="text-sm text-slate-500">No completed sessions waiting to be invoiced.</p>
            ) : (
              <form onSubmit={invoiceSelected} className="space-y-2">
                {uninvoiced.map((a) => (
                  <label key={a.id} className="flex items-center gap-2 text-sm">
                    <input type="checkbox" name="appointment_id" value={a.id} defaultChecked />
                    {formatDate(a.start_at)} · {a.session_name ?? "Session"}
                    {a.price_cents ? ` · ${formatMoney(a.price_cents)}` : ""}
                  </label>
                ))}
                <button className="btn btn-primary mt-2" disabled={busy}>
                  Create invoice
                </button>
              </form>
            )}
            <button
              className="btn btn-sm mt-3"
              disabled={busy}
              onClick={() =>
                run(async () => {
                  const invoiceId = must(await supabase.rpc("create_draft_invoice", { p_client_id: id })) as number;
                  navigate(`/admin/invoices/${invoiceId}`);
                })
              }
            >
              Blank invoice
            </button>
          </section>

          <section className="card">
            <h2 className="mb-3">Invoices</h2>
            {invoices.length === 0 ? (
              <p className="text-sm text-slate-500">None yet.</p>
            ) : (
              <table className="table">
                <tbody>
                  {invoices.map((i) => (
                    <tr key={i.id}>
                      <td>
                        <Link to={`/admin/invoices/${i.id}`}>{invoiceLabel(i)}</Link>
                      </td>
                      <td className="whitespace-nowrap">{formatDate(i.issue_date)}</td>
                      <td className="text-right">{formatMoney(i.total_cents)}</td>
                      <td>
                        <PaymentBadge status={rowStatus(i)} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </section>

          <section className="card">
            <h2 className="mb-3">Appointments</h2>
            {appts.length === 0 ? (
              <p className="text-sm text-slate-500">None yet.</p>
            ) : (
              <ul className="divide-y divide-slate-100 text-sm">
                {appts.map((a) => (
                  <li key={a.id}>
                    <Link
                      to={`/admin/appointments/${a.id}`}
                      className="flex items-center justify-between gap-2 py-1.5 text-inherit hover:no-underline"
                    >
                      <span>
                        {formatDate(a.start_at)} {formatTime(a.start_at)}
                        <span className="text-slate-500"> · {a.session_name ?? "Appointment"}</span>
                      </span>
                      <StatusBadge status={a.status} />
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
