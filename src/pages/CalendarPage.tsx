import { useQuery } from "@tanstack/react-query";
import { useRef, useState } from "react";
import { Link, useSearchParams } from "react-router";
import { Loading } from "@/components/AdminLayout";
import { formValues } from "@/components/ui";
import { useRun, useTitle } from "@/lib/feedback";
import { fetchAppointments, findConflicts, useClientList, useSessionTypes, useSettings, useWorkingHours } from "@/lib/queries";
import { must, supabase } from "@/lib/supabase";
import {
  addDays,
  addMinutes,
  formatDate,
  formatDayMonth,
  formatTime,
  formatWeekday,
  isDate,
  isTime,
  minutesBetween,
  minutesToTime,
  startOfWeek,
  timeToMinutes,
  todayLocal,
  weekday,
} from "@/lib/time";
import type { BlockedTime } from "@/lib/types";

const PX_PER_MIN = 1.1;

const COLORS = {
  booked: "border-sky-400 bg-sky-50 text-sky-900",
  completed: "border-emerald-400 bg-emerald-50 text-emerald-900",
  no_show: "border-amber-400 bg-amber-50 text-amber-900",
  cancelled: "border-slate-300 bg-slate-50 text-slate-500",
};

export default function CalendarPage() {
  useTitle("Calendar");
  const [params, setParams] = useSearchParams();
  const today = todayLocal();
  const weekParam = params.get("week") ?? "";
  const week = startOfWeek(isDate(weekParam) ? weekParam : today);
  const weekEnd = addDays(week, 7);
  const days = Array.from({ length: 7 }, (_, i) => addDays(week, i));

  const settings = useSettings();
  const hours = useWorkingHours();
  const data = useQuery({
    queryKey: ["calendar", week],
    queryFn: async () => {
      const [appts, blocks] = await Promise.all([
        fetchAppointments((q) =>
          q.lt("start_at", `${weekEnd}T00:00`).gt("end_at", `${week}T00:00`).neq("status", "cancelled").order("start_at"),
        ),
        supabase
          .from("blocked_times")
          .select("*")
          .lt("start_at", `${weekEnd}T00:00`)
          .gt("end_at", `${week}T00:00`)
          .order("start_at")
          .then(must),
      ]);
      return {
        appts,
        blocks: (blocks as BlockedTime[]).map((b) => ({ ...b, start_at: b.start_at.slice(0, 16), end_at: b.end_at.slice(0, 16) })),
      };
    },
  });

  const [prefill, setPrefill] = useState<{ date: string; time: string }>({ date: today, time: "" });
  const formRef = useRef<HTMLElement>(null);
  const pick = (date: string, time: string) => {
    setPrefill({ date, time });
    formRef.current?.scrollIntoView({ behavior: "smooth" });
  };

  if (!data.data || !hours.data || !settings.data) return <Loading />;
  const { appts, blocks } = data.data;
  const step = settings.data.booking.slotIntervalMin;

  // Visible time range: working hours, stretched to fit anything booked outside them.
  let dayStart = Math.min(...hours.data.map((h) => timeToMinutes(h.start_time)), 8 * 60);
  let dayEnd = Math.max(...hours.data.map((h) => timeToMinutes(h.end_time)), 17 * 60);
  for (const a of appts) {
    const m = timeToMinutes(formatTime(a.start_at));
    dayStart = Math.min(dayStart, m);
    dayEnd = Math.max(dayEnd, m + minutesBetween(a.start_at, a.end_at));
  }
  dayStart = Math.floor(dayStart / 60) * 60;
  dayEnd = Math.min(24 * 60, Math.ceil(dayEnd / 60) * 60);
  const height = (dayEnd - dayStart) * PX_PER_MIN;

  /** Clip [start, end) to one day's visible window. */
  const place = (date: string, start: string, end: string) => {
    const next = `${addDays(date, 1)}T00:00`;
    if (start >= next || end <= `${date}T00:00`) return null;
    const from = start < `${date}T00:00` ? dayStart : Math.max(dayStart, timeToMinutes(formatTime(start)));
    const to = end >= next ? dayEnd : Math.min(dayEnd, timeToMinutes(formatTime(end)));
    if (to <= from) return null;
    return { top: (from - dayStart) * PX_PER_MIN, height: (to - from) * PX_PER_MIN };
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1>
          {formatDayMonth(week)} – {formatDate(addDays(week, 6))}
        </h1>
        <div className="flex gap-2">
          <button className="btn" onClick={() => setParams({ week: addDays(week, -7) })}>
            ← Prev
          </button>
          <button className="btn" onClick={() => setParams({})}>
            This week
          </button>
          <button className="btn" onClick={() => setParams({ week: addDays(week, 7) })}>
            Next →
          </button>
        </div>
      </div>

      <div className="card overflow-x-auto p-0">
        <div className="grid min-w-[900px]" style={{ gridTemplateColumns: "56px repeat(7, 1fr)" }}>
          <div className="border-b border-slate-200" />
          {days.map((d) => (
            <div key={d} className={`border-b border-l border-slate-200 py-2 text-center ${d === today ? "bg-brand-50" : ""}`}>
              <div className="text-xs text-slate-500 uppercase">{formatWeekday(d)}</div>
              <div className={`text-sm font-semibold ${d === today ? "text-brand-700" : ""}`}>{formatDayMonth(d)}</div>
            </div>
          ))}

          <div className="relative" style={{ height }}>
            {Array.from({ length: (dayEnd - dayStart) / 60 }, (_, i) =>
              i === 0 ? null : (
                <div
                  key={i}
                  className="absolute right-2 -translate-y-1/2 text-xs text-slate-400"
                  style={{ top: i * 60 * PX_PER_MIN }}
                >
                  {minutesToTime(dayStart + i * 60)}
                </div>
              ),
            )}
          </div>

          {days.map((d) => {
            const work = hours.data.filter((h) => h.weekday === weekday(d));
            const cells = [];
            for (let m = dayStart; m < dayEnd; m += step) {
              const t = minutesToTime(m);
              const inHours = work.some((h) => t >= h.start_time && t < h.end_time);
              cells.push(
                <button
                  key={t}
                  type="button"
                  onClick={() => pick(d, t)}
                  title={`Book ${formatWeekday(d)} ${t}`}
                  className={`absolute inset-x-0 block cursor-pointer border-t ${
                    m % 60 === 0 ? "border-slate-200" : "border-slate-100"
                  } ${inHours ? "bg-white hover:bg-brand-50" : "bg-slate-100/70 hover:bg-slate-200/70"}`}
                  style={{ top: (m - dayStart) * PX_PER_MIN, height: step * PX_PER_MIN }}
                />,
              );
            }
            const lanes: string[] = [];
            return (
              <div key={d} className="relative border-l border-slate-200" style={{ height }}>
                {cells}
                {blocks.map((b) => {
                  const pos = place(d, b.start_at, b.end_at);
                  return (
                    pos && (
                      <div
                        key={`b${b.id}`}
                        className="absolute inset-x-1 overflow-hidden rounded border border-slate-300 bg-[repeating-linear-gradient(45deg,#f1f5f9,#f1f5f9_6px,#e2e8f0_6px,#e2e8f0_12px)] px-1.5 py-0.5 text-xs text-slate-600"
                        style={pos}
                        title={b.reason || "Blocked"}
                      >
                        {b.reason || "Blocked"}
                      </div>
                    )
                  );
                })}
                {appts.map((a) => {
                  const pos = place(d, a.start_at, a.end_at);
                  if (!pos) return null;
                  // Offset overlapping bookings so both stay visible.
                  let lane = lanes.findIndex((end) => end <= a.start_at);
                  if (lane === -1) lane = lanes.length;
                  lanes[lane] = a.end_at;
                  return (
                    <Link
                      key={a.id}
                      to={`/admin/appointments/${a.id}`}
                      className={`absolute right-1 overflow-hidden rounded border-l-4 px-1.5 py-0.5 text-xs shadow-sm hover:z-10 hover:no-underline hover:shadow ${COLORS[a.status]}`}
                      style={{ ...pos, left: 4 + lane * 14 }}
                    >
                      <div className="font-semibold">
                        {formatTime(a.start_at)} {a.first_name} {a.last_name}
                      </div>
                      <div className="truncate opacity-80">
                        {a.session_name ?? ""}
                        {a.source === "online" ? " · online" : ""}
                        {a.invoice_id ? " · invoiced" : ""}
                      </div>
                    </Link>
                  );
                })}
              </div>
            );
          })}
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <section className="card scroll-mt-4" ref={formRef}>
          <h2 className="mb-4">New appointment</h2>
          <NewAppointmentForm key={`${prefill.date}${prefill.time}`} date={prefill.date} time={prefill.time} />
        </section>
        <BlockTimeCard today={today} blocks={blocks} />
      </div>
    </div>
  );
}

function NewAppointmentForm({ date, time }: { date: string; time: string }) {
  const clients = useClientList();
  const types = useSessionTypes();
  const { run, busy } = useRun();
  const [newClient, setNewClient] = useState(false);
  const activeTypes = (types.data ?? []).filter((t) => t.active);
  const [chosenType, setTypeId] = useState<string | null>(null); // null = default to the first type
  const typeId = chosenType ?? String(activeTypes[0]?.id ?? "");
  const selectedType = activeTypes.find((t) => String(t.id) === typeId);

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const v = formValues(form);
    const duration = Number(v.duration_min) || selectedType?.duration_min || 0;
    if (!isDate(v.date) || !isTime(v.time)) return run(async () => Promise.reject(new Error("Choose a valid date and time.")));
    const start = `${v.date}T${v.time}`;
    const end = addMinutes(start, duration);

    const ok = await run(async () => {
      if (duration <= 0) throw new Error("Choose a session type or enter a duration.");
      if (newClient && (!v.new_first_name || !v.new_last_name)) throw new Error("Enter the new client's first and last name.");
      if (!newClient && !v.client_id) throw new Error("Choose a client.");
      if (v.allow_overlap !== "on") {
        const clash = await findConflicts(start, end);
        if (clash) throw new Error(`That time overlaps with ${clash}. Tick "Allow overlap" to book anyway.`);
      }
      let clientId = Number(v.client_id);
      if (newClient) {
        const c = must(
          await supabase
            .from("clients")
            .insert({ first_name: v.new_first_name, last_name: v.new_last_name, phone: v.new_phone, email: v.new_email.toLowerCase() })
            .select("id")
            .single(),
        ) as { id: number };
        clientId = c.id;
      }
      must(
        await supabase.from("appointments").insert({
          client_id: clientId,
          session_type_id: selectedType?.id ?? null,
          start_at: start,
          end_at: end,
          notes: v.notes,
        }),
      );
    }, "Appointment booked.");
    if (ok) form.reset();
  }

  return (
    <form onSubmit={onSubmit} className="grid gap-3 sm:grid-cols-2">
      <div className="sm:col-span-2">
        <div className="mb-1 flex items-center justify-between">
          <label className="label mb-0">Client</label>
          <button type="button" className="cursor-pointer text-sm text-brand-600 hover:underline" onClick={() => setNewClient(!newClient)}>
            {newClient ? "Choose existing client" : "+ New client"}
          </button>
        </div>
        {newClient ? (
          <div className="grid gap-3 sm:grid-cols-2">
            <input name="new_first_name" className="input" placeholder="First name" required />
            <input name="new_last_name" className="input" placeholder="Last name" required />
            <input name="new_phone" className="input" placeholder="Cell number" />
            <input name="new_email" type="email" className="input" placeholder="Email" />
          </div>
        ) : (
          <select name="client_id" className="input" required defaultValue="">
            <option value="" disabled>
              Select a client…
            </option>
            {clients.data?.map((c) => (
              <option key={c.id} value={c.id}>
                {c.first_name} {c.last_name}
              </option>
            ))}
          </select>
        )}
      </div>
      <div>
        <label className="label">Session type</label>
        <select className="input" value={typeId} onChange={(e) => setTypeId(e.target.value)}>
          {activeTypes.map((t) => (
            <option key={t.id} value={t.id}>
              {t.name} ({t.duration_min} min)
            </option>
          ))}
          <option value="">Other</option>
        </select>
      </div>
      <div>
        <label className="label">Duration (min)</label>
        <input
          key={typeId}
          name="duration_min"
          type="number"
          min={5}
          step={5}
          className="input"
          defaultValue={selectedType?.duration_min ?? 60}
        />
      </div>
      <div>
        <label className="label">Date</label>
        <input name="date" type="date" className="input" defaultValue={date} required />
      </div>
      <div>
        <label className="label">Time</label>
        <input name="time" type="time" step={300} className="input" defaultValue={time} required />
      </div>
      <div className="sm:col-span-2">
        <label className="label">Notes (private)</label>
        <input name="notes" className="input" />
      </div>
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" name="allow_overlap" /> Allow overlap
      </label>
      <div className="text-right">
        <button className="btn btn-primary" disabled={busy}>
          Book appointment
        </button>
      </div>
    </form>
  );
}

function BlockTimeCard({ today, blocks }: { today: string; blocks: BlockedTime[] }) {
  const { run, busy } = useRun();

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const v = formValues(form);
    const to = v.date_to || v.date;
    const allDay = v.all_day === "on";
    const ok = await run(async () => {
      if (!isDate(v.date) || !isDate(to) || to < v.date) throw new Error("Enter a valid date range.");
      if (!allDay && (!isTime(v.start_time) || !isTime(v.end_time) || v.end_time <= v.start_time)) {
        throw new Error("Enter a start and end time, or tick All day.");
      }
      must(
        await supabase.from("blocked_times").insert({
          start_at: `${v.date}T${allDay ? "00:00" : v.start_time}`,
          end_at: allDay ? `${addDays(to, 1)}T00:00` : `${to}T${v.end_time}`,
          reason: v.reason,
        }),
      );
    }, "Time blocked off.");
    if (ok) form.reset();
  }

  const remove = (id: number) =>
    run(async () => {
      must(await supabase.from("blocked_times").delete().eq("id", id));
    }, "Blocked time removed.");

  return (
    <section className="card space-y-4">
      <h2>Block off time</h2>
      <p className="text-sm text-slate-500">Leave, lunch, admin time: clients can&apos;t book over it.</p>
      <form onSubmit={onSubmit} className="grid gap-3 sm:grid-cols-2">
        <div>
          <label className="label">From date</label>
          <input type="date" name="date" className="input" defaultValue={today} required />
        </div>
        <div>
          <label className="label">To date (optional)</label>
          <input type="date" name="date_to" className="input" />
        </div>
        <div>
          <label className="label">Start time</label>
          <input type="time" name="start_time" className="input" />
        </div>
        <div>
          <label className="label">End time</label>
          <input type="time" name="end_time" className="input" />
        </div>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" name="all_day" /> All day
        </label>
        <div className="sm:col-span-2">
          <label className="label">Reason (private)</label>
          <input name="reason" className="input" placeholder="e.g. Leave" />
        </div>
        <div>
          <button className="btn" disabled={busy}>
            Block time
          </button>
        </div>
      </form>

      {blocks.length > 0 && (
        <div>
          <h3 className="mb-2 text-sm font-semibold">Blocked this week</h3>
          <ul className="divide-y divide-slate-100 text-sm">
            {blocks.map((b) => (
              <li key={b.id} className="flex items-center justify-between gap-2 py-1.5">
                <span>
                  {formatDate(b.start_at)} {formatTime(b.start_at)} → {formatDate(b.end_at)} {formatTime(b.end_at)}
                  {b.reason && <span className="text-slate-500"> · {b.reason}</span>}
                </span>
                <button className="btn btn-sm btn-danger" disabled={busy} onClick={() => remove(b.id)}>
                  Remove
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
