import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router";
import { Loading } from "@/components/AdminLayout";
import { StatusBadge } from "@/components/ui";
import { useRun, useTitle } from "@/lib/feedback";
import { rowStatus } from "@/lib/invoices";
import { formatMoney } from "@/lib/money";
import { fetchAppointments, fetchInvoices } from "@/lib/queries";
import { must, supabase } from "@/lib/supabase";
import { addDays, formatDate, formatDateLong, formatTime, nowLocal, todayLocal } from "@/lib/time";
import type { AppointmentRow } from "@/lib/types";

export default function Dashboard() {
  useTitle("Dashboard");
  const { run, busy } = useRun();
  const today = todayLocal();

  const q = useQuery({
    queryKey: ["dashboard", today],
    queryFn: async () => {
      const now = nowLocal();
      const [todays, upcoming, recentOnline, needsStatus, uninvoiced, open] = await Promise.all([
        fetchAppointments((q) =>
          q.gte("start_at", `${today}T00:00`).lt("start_at", `${addDays(today, 1)}T00:00`).neq("status", "cancelled").order("start_at"),
        ),
        fetchAppointments((q) =>
          q
            .gte("start_at", `${addDays(today, 1)}T00:00`)
            .lt("start_at", `${addDays(today, 8)}T00:00`)
            .eq("status", "booked")
            .order("start_at")
            .limit(15),
        ),
        fetchAppointments((q) => q.eq("source", "online").order("created_at", { ascending: false }).limit(5)),
        fetchAppointments((q) => q.eq("status", "booked").lte("end_at", now)),
        fetchAppointments((q) => q.eq("status", "completed").is("invoice_id", null).order("start_at")),
        fetchInvoices((q) => q.eq("status", "issued")),
      ]);
      return { todays, upcoming, recentOnline, needsStatus: needsStatus.length, uninvoiced, open: open.filter((i) => i.total_cents > i.paid_cents) };
    },
  });

  if (!q.data) return <Loading />;
  const { todays, upcoming, recentOnline, needsStatus, uninvoiced, open } = q.data;
  const outstanding = open.reduce((s, i) => s + i.total_cents - i.paid_cents, 0);
  const overdue = open.filter((i) => rowStatus(i) === "overdue").length;

  const completePast = () =>
    run(async () => {
      must(await supabase.from("appointments").update({ status: "completed" }).eq("status", "booked").lte("end_at", nowLocal()));
    }, "Past appointments marked completed.");

  return (
    <div className="space-y-6">
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Stat label="Today" value={String(todays.length)} sub="appointments" to="/admin/calendar" />
        <Stat label="Next 7 days" value={String(upcoming.length)} sub="booked" to="/admin/calendar" />
        <Stat
          label="Outstanding"
          value={formatMoney(outstanding)}
          sub={`${open.length} invoice${open.length === 1 ? "" : "s"}${overdue ? `, ${overdue} overdue` : ""}`}
          to="/admin/invoices?filter=outstanding"
        />
        <Stat label="To invoice" value={String(uninvoiced.length)} sub="completed sessions" to="/admin/invoices?filter=uninvoiced" />
      </div>

      {needsStatus > 0 && (
        <div className="card flex flex-wrap items-center justify-between gap-3 border-amber-200 bg-amber-50">
          <span className="text-sm text-amber-900">
            {needsStatus} past appointment{needsStatus === 1 ? " is" : "s are"} still marked &ldquo;Booked&rdquo;. Mark
            no-shows individually first, then:
          </span>
          <button className="btn btn-sm" disabled={busy} onClick={completePast}>
            Mark all as completed
          </button>
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-2">
        <section className="card">
          <h2 className="mb-3">Today · {formatDateLong(today)}</h2>
          <ApptList rows={todays} empty="Nothing booked today." />
        </section>
        <section className="card">
          <h2 className="mb-3">Coming up</h2>
          <ApptList rows={upcoming} showDate empty="Nothing booked for the next week." />
        </section>
        <section className="card">
          <h2 className="mb-3">Completed sessions not yet invoiced</h2>
          {uninvoiced.length === 0 ? (
            <p className="text-sm text-slate-500">All caught up.</p>
          ) : (
            <table className="table">
              <tbody>
                {uninvoiced.slice(0, 15).map((a) => (
                  <tr key={a.id}>
                    <td className="whitespace-nowrap">{formatDate(a.start_at)}</td>
                    <td>
                      <Link to={`/admin/clients/${a.client_id}`}>
                        {a.first_name} {a.last_name}
                      </Link>
                    </td>
                    <td>{a.session_name}</td>
                    <td className="text-right">
                      <Link to={`/admin/clients/${a.client_id}`}>Invoice →</Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>
        <section className="card">
          <h2 className="mb-3">Latest online bookings</h2>
          <ApptList rows={recentOnline} showDate empty="No online bookings yet." />
        </section>
      </div>
    </div>
  );
}

function Stat({ label, value, sub, to }: { label: string; value: string; sub: string; to: string }) {
  return (
    <Link to={to} className="card block text-inherit hover:border-brand-500 hover:no-underline">
      <div className="text-xs font-semibold tracking-wide text-slate-500 uppercase">{label}</div>
      <div className="mt-1 text-2xl font-semibold text-slate-900">{value}</div>
      <div className="text-sm text-slate-500">{sub}</div>
    </Link>
  );
}

export function ApptList({ rows, empty, showDate }: { rows: AppointmentRow[]; empty: string; showDate?: boolean }) {
  if (rows.length === 0) return <p className="text-sm text-slate-500">{empty}</p>;
  return (
    <ul className="divide-y divide-slate-100">
      {rows.map((a) => (
        <li key={a.id}>
          <Link
            to={`/admin/appointments/${a.id}`}
            className="flex items-center gap-3 py-2 text-inherit hover:bg-slate-50 hover:no-underline"
          >
            <span className="w-32 shrink-0 text-sm text-slate-500">
              {showDate ? `${formatDate(a.start_at).replace(/ \d{4}$/, "")} ` : ""}
              {formatTime(a.start_at)}
            </span>
            <span className="flex-1">
              <span className="font-medium text-slate-900">
                {a.first_name} {a.last_name}
              </span>
              <span className="block text-xs text-slate-500">
                {a.session_name ?? "Appointment"}
                {a.source === "online" && " · booked online"}
              </span>
            </span>
            <StatusBadge status={a.status} />
          </Link>
        </li>
      ))}
    </ul>
  );
}
