import { useQuery } from "@tanstack/react-query";
import { Link, useNavigate, useParams } from "react-router";
import { Loading } from "@/components/AdminLayout";
import { formValues, StatusBadge } from "@/components/ui";
import { useRun, useTitle } from "@/lib/feedback";
import { fetchAppointments, findConflicts, useSessionTypes } from "@/lib/queries";
import { must, supabase } from "@/lib/supabase";
import { addMinutes, formatDateLong, formatTime, isDate, isTime, minutesBetween, startOfWeek } from "@/lib/time";
import { STATUS_LABELS, type AppointmentStatus } from "@/lib/types";

export default function AppointmentPage() {
  const id = Number(useParams().id);
  const navigate = useNavigate();
  const types = useSessionTypes();
  const { run, busy } = useRun();
  const q = useQuery({
    queryKey: ["appointment", id],
    queryFn: async () => (await fetchAppointments((q) => q.eq("id", id)))[0] ?? null,
  });
  useTitle("Appointment");

  if (q.isPending || !types.data) return <Loading />;
  const a = q.data;
  if (!a) return <div className="card">Appointment not found.</div>;

  const setStatus = (status: AppointmentStatus) =>
    run(async () => {
      must(await supabase.from("appointments").update({ status }).eq("id", id));
    }, `Marked ${STATUS_LABELS[status].toLowerCase()}.`);

  async function save(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const v = formValues(e.currentTarget);
    const duration = Number(v.duration_min);
    await run(async () => {
      if (!isDate(v.date) || !isTime(v.time) || !(duration > 0)) throw new Error("Enter a valid date, time and duration.");
      const start = `${v.date}T${v.time}`;
      const end = addMinutes(start, duration);
      if (v.allow_overlap !== "on") {
        const clash = await findConflicts(start, end, id);
        if (clash) throw new Error(`The new time overlaps with ${clash}. Tick "Allow overlap" to save anyway.`);
      }
      must(
        await supabase
          .from("appointments")
          .update({ start_at: start, end_at: end, session_type_id: Number(v.session_type_id) || null, notes: v.notes })
          .eq("id", id),
      );
    }, "Appointment updated.");
  }

  const invoice = () =>
    run(async () => {
      const invoiceId = must(
        await supabase.rpc("create_draft_invoice", { p_client_id: a.client_id, p_appointment_ids: [a.id] }),
      ) as number;
      navigate(`/admin/invoices/${invoiceId}`);
    }, "Draft invoice created.");

  return (
    <div className="space-y-6">
      <div>
        <Link to={`/admin/calendar?week=${startOfWeek(a.start_at)}`} className="text-sm">
          ← Calendar
        </Link>
        <div className="mt-1 flex flex-wrap items-center gap-3">
          <h1>
            {a.first_name} {a.last_name}
          </h1>
          <StatusBadge status={a.status} />
          {a.source === "online" && <span className="badge bg-violet-100 text-violet-800">Booked online</span>}
        </div>
        <p className="text-slate-600">
          {a.session_name ?? "Appointment"} · {formatDateLong(a.start_at)}, {formatTime(a.start_at)}–{formatTime(a.end_at)}
        </p>
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          <section className="card">
            <h2 className="mb-3">Status</h2>
            <div className="flex flex-wrap gap-2">
              {a.status !== "completed" && (
                <button className="btn btn-primary" disabled={busy} onClick={() => setStatus("completed")}>
                  Mark completed
                </button>
              )}
              {a.status !== "no_show" && (
                <button className="btn" disabled={busy} onClick={() => setStatus("no_show")}>
                  No-show
                </button>
              )}
              {a.status !== "cancelled" && (
                <button className="btn btn-danger" disabled={busy} onClick={() => setStatus("cancelled")}>
                  Cancel appointment
                </button>
              )}
              {a.status !== "booked" && (
                <button className="btn" disabled={busy} onClick={() => setStatus("booked")}>
                  Back to booked
                </button>
              )}
            </div>
            {a.status === "cancelled" && (
              <p className="mt-2 text-sm text-slate-500">Cancelled appointments free the slot for online booking again.</p>
            )}
          </section>

          <section className="card">
            <h2 className="mb-3">Edit / reschedule</h2>
            <form key={`${a.start_at}${a.end_at}`} onSubmit={save} className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className="label">Date</label>
                <input name="date" type="date" className="input" defaultValue={a.start_at.slice(0, 10)} required />
              </div>
              <div>
                <label className="label">Time</label>
                <input name="time" type="time" step={300} className="input" defaultValue={formatTime(a.start_at)} required />
              </div>
              <div>
                <label className="label">Session type</label>
                <select name="session_type_id" className="input" defaultValue={a.session_type_id ?? ""}>
                  {types.data.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name}
                    </option>
                  ))}
                  <option value="">Other</option>
                </select>
              </div>
              <div>
                <label className="label">Duration (min)</label>
                <input
                  name="duration_min"
                  type="number"
                  min={5}
                  step={5}
                  className="input"
                  defaultValue={minutesBetween(a.start_at, a.end_at)}
                />
              </div>
              <div className="sm:col-span-2">
                <label className="label">Notes (private)</label>
                <textarea name="notes" rows={3} className="input" defaultValue={a.notes} />
              </div>
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" name="allow_overlap" /> Allow overlap
              </label>
              <div className="text-right">
                <button className="btn btn-primary" disabled={busy}>
                  Save changes
                </button>
              </div>
            </form>
          </section>
        </div>

        <div className="space-y-6">
          <section className="card space-y-2 text-sm">
            <h2 className="mb-1">Client</h2>
            <p>
              <Link to={`/admin/clients/${a.client_id}`}>
                {a.first_name} {a.last_name} →
              </Link>
            </p>
            {a.client_email && <p className="text-slate-600">{a.client_email}</p>}
            {a.client_notes && (
              <div>
                <div className="font-medium">Client&apos;s note when booking</div>
                <p className="whitespace-pre-wrap text-slate-600">{a.client_notes}</p>
              </div>
            )}
          </section>
          <section className="card">
            <h2 className="mb-3">Invoice</h2>
            {a.invoice_id ? (
              <Link className="btn" to={`/admin/invoices/${a.invoice_id}`}>
                View invoice
              </Link>
            ) : (
              <button className="btn btn-primary" disabled={busy} onClick={invoice}>
                Create invoice
              </button>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
