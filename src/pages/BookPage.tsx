import { useMutation, useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { useSearchParams } from "react-router";
import { Field, formValues } from "@/components/ui";
import { useTitle } from "@/lib/feedback";
import { formatMoney } from "@/lib/money";
import { errorText, must, supabase } from "@/lib/supabase";
import { addDays, formatDateLong, formatDayMonth, formatTime, formatWeekday, startOfWeek } from "@/lib/time";

type PublicType = { id: number; name: string; description: string; duration_min: number; price_cents: number };
type PublicInfo = {
  practice: { name?: string; practitioner?: string; qualification?: string; address?: string; phone?: string; email?: string };
  booking: { intro?: string; maxDaysAhead?: number };
  today: string;
  sessionTypes: PublicType[];
};
type Slot = { start: string; end: string; available: boolean };
type Booked = { id: number; token: string; start: string; session: string };

/**
 * ?embed=1 renders just the booking steps (no header/footer, transparent background) for use
 * in an iframe on the practice website, and reports its height so the iframe can fit it.
 */
function useEmbedMode(): boolean {
  const [params] = useSearchParams();
  const embed = params.get("embed") === "1";
  useEffect(() => {
    if (!embed) return;
    document.documentElement.classList.add("embed");
    const send = () =>
      window.parent.postMessage({ type: "booking-height", height: document.documentElement.scrollHeight }, "*");
    const observer = new ResizeObserver(send);
    observer.observe(document.body);
    send();
    return () => observer.disconnect();
  }, [embed]);
  return embed;
}

export default function BookPage() {
  const embed = useEmbedMode();
  const info = useQuery({
    queryKey: ["public_info"],
    queryFn: async () => must(await supabase.rpc("get_public_info")) as PublicInfo,
  });
  useTitle(info.data?.practice.name ? `Book · ${info.data.practice.name}` : "Book a session");

  if (info.isPending) return <div className="py-16 text-center text-slate-400">Loading…</div>;
  if (info.isError) {
    return (
      <main className="mx-auto max-w-lg p-8">
        <div className="alert-error">Online booking is unavailable right now. Please try again later.</div>
      </main>
    );
  }
  const { practice, booking, today, sessionTypes } = info.data;

  const flow =
    sessionTypes.length === 0 ? (
      <div className="card">Online booking is not available at the moment. Please contact the practice.</div>
    ) : (
      <BookingFlow
        types={sessionTypes}
        intro={booking.intro ?? ""}
        firstWeek={startOfWeek(today)}
        lastWeek={startOfWeek(addDays(today, booking.maxDaysAhead ?? 60))}
      />
    );

  if (embed) return <main className="p-1">{flow}</main>;

  return (
    <main className="mx-auto max-w-5xl px-4 py-8">
      <header className="mb-6">
        <h1>{practice.name}</h1>
        <p className="text-slate-600">{[practice.practitioner, practice.qualification].filter(Boolean).join(", ")}</p>
        {practice.address && <p className="text-sm text-slate-500">{practice.address.replace(/\n/g, ", ")}</p>}
      </header>

      {flow}

      <footer className="mt-10 text-center text-xs text-slate-400">
        {[practice.phone, practice.email].filter(Boolean).join(" · ")}
        <div className="mt-2">
          <a href="#/admin" className="text-slate-400">
            Practice login
          </a>
        </div>
      </footer>
    </main>
  );
}

function BookingFlow({
  types,
  intro,
  firstWeek,
  lastWeek,
}: {
  types: PublicType[];
  intro: string;
  firstWeek: string;
  lastWeek: string;
}) {
  const [type, setType] = useState<PublicType | null>(types.length === 1 ? types[0] : null);
  const [week, setWeek] = useState(firstWeek);
  const [slot, setSlot] = useState<Slot | null>(null);

  const days = useQuery({
    queryKey: ["availability", type?.id, week],
    enabled: !!type,
    refetchInterval: 60_000,
    queryFn: async () => {
      const rows = must(
        await supabase.rpc("get_availability", { p_session_type_id: type!.id, p_from: week, p_days: 7 }),
      ) as { slot_start: string; slot_end: string; available: boolean }[];
      return Array.from({ length: 7 }, (_, i) => {
        const date = addDays(week, i);
        const slots = rows
          .filter((r) => r.slot_start.startsWith(date))
          .map((r) => ({ start: r.slot_start.slice(0, 16), end: r.slot_end.slice(0, 16), available: r.available }));
        return { date, slots };
      });
    },
  });

  const book = useMutation({
    mutationFn: async (v: Record<string, string>) => {
      const result = must(
        await supabase.rpc("book_appointment", {
          p_session_type_id: type!.id,
          p_start: slot!.start,
          p_first_name: v.first_name,
          p_last_name: v.last_name,
          p_email: v.email,
          p_phone: v.phone,
          p_medical_aid_name: v.medical_aid_name ?? "",
          p_medical_aid_number: v.medical_aid_number ?? "",
          p_notes: v.notes ?? "",
        }),
      ) as Booked;
      // Confirmation email: best effort, never blocks the booking.
      supabase.functions
        .invoke("send-email", { body: { type: "booking", appointment_id: result.id, token: result.token } })
        .catch(() => {});
      return { ...result, email: v.email };
    },
    onError: (e) => {
      if (errorText(e).includes("just taken")) {
        setSlot(null);
        days.refetch();
      }
    },
  });

  if (book.isSuccess) {
    const b = book.data;
    return (
      <div className="card text-center">
        <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-emerald-100 text-2xl text-emerald-700">
          ✓
        </div>
        <h2>You&apos;re booked!</h2>
        <p className="mt-2 text-slate-600">
          {b.session} on{" "}
          <strong>
            {formatDateLong(b.start)} at {formatTime(b.start)}
          </strong>
          .
        </p>
        <p className="mt-1 text-sm text-slate-500">We&apos;ll be in touch at {b.email} if anything changes.</p>
        <button className="btn mt-5" onClick={() => location.reload()}>
          Make another booking
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <section className="card">
        <h2 className="mb-1">1. Choose a session</h2>
        <p className="mb-4 text-sm text-slate-600">{intro}</p>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {types.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => {
                setType(t);
                setSlot(null);
              }}
              className={`cursor-pointer rounded-lg border p-4 text-left transition ${
                type?.id === t.id
                  ? "border-brand-500 bg-brand-50 ring-2 ring-brand-100"
                  : "border-slate-200 hover:border-brand-500"
              }`}
            >
              <div className="font-medium text-slate-900">{t.name}</div>
              <div className="text-sm text-slate-500">
                {t.duration_min} min{t.price_cents > 0 && ` · ${formatMoney(t.price_cents)}`}
              </div>
              {t.description && <div className="mt-1 text-sm text-slate-600">{t.description}</div>}
            </button>
          ))}
        </div>
      </section>

      {type && (
        <section className="card">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
            <h2>2. Pick a time</h2>
            <div className="flex items-center gap-2">
              <button className="btn btn-sm" disabled={week <= firstWeek} onClick={() => setWeek(addDays(week, -7))}>
                ← Previous
              </button>
              <span className="min-w-36 text-center text-sm font-medium">
                {formatDayMonth(week)} – {formatDayMonth(addDays(week, 6))}
              </span>
              <button className="btn btn-sm" disabled={week >= lastWeek} onClick={() => setWeek(addDays(week, 7))}>
                Next →
              </button>
            </div>
          </div>

          <div className="mb-3 flex gap-4 text-xs text-slate-500">
            <span className="flex items-center gap-1">
              <span className="inline-block h-3 w-3 rounded border border-brand-500 bg-white" /> Available
            </span>
            <span className="flex items-center gap-1">
              <span className="inline-block h-3 w-3 rounded bg-slate-200" /> Unavailable
            </span>
          </div>

          {days.isError && <div className="alert-error">Could not load times. Please refresh the page.</div>}
          {days.isPending && <div className="py-10 text-center text-slate-400">Loading times…</div>}
          {days.data && (
            <div className="overflow-x-auto">
              <div className="grid min-w-[700px] grid-cols-7 gap-2">
                {days.data.map((d) => (
                  <div key={d.date}>
                    <div className="mb-2 text-center">
                      <div className="text-xs text-slate-500 uppercase">{formatWeekday(d.date)}</div>
                      <div className="text-sm font-medium">{formatDayMonth(d.date)}</div>
                    </div>
                    <div className="space-y-1">
                      {d.slots.length === 0 && <div className="py-4 text-center text-xs text-slate-400">Closed</div>}
                      {d.slots.map((s) => (
                        <button
                          key={s.start}
                          type="button"
                          disabled={!s.available}
                          onClick={() => setSlot(s)}
                          className={`w-full rounded-md py-1.5 text-sm transition ${
                            !s.available
                              ? "cursor-not-allowed bg-slate-100 text-slate-400 line-through"
                              : slot?.start === s.start
                                ? "cursor-pointer bg-brand-600 font-medium text-white"
                                : "cursor-pointer border border-brand-500 bg-white text-brand-700 hover:bg-brand-50"
                          }`}
                        >
                          {formatTime(s.start)}
                        </button>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </section>
      )}

      {type && slot && (
        <section className="card">
          <h2 className="mb-1">3. Your details</h2>
          <p className="mb-4 text-sm text-slate-600">
            {type.name} on <strong>{formatDateLong(slot.start)}</strong> at <strong>{formatTime(slot.start)}</strong> (
            {type.duration_min} min)
          </p>
          <form
            className="grid gap-4 sm:grid-cols-2"
            onSubmit={(e) => {
              e.preventDefault();
              book.mutate(formValues(e.currentTarget));
            }}
          >
            <Field label="First name" name="first_name" required autoComplete="given-name" />
            <Field label="Last name" name="last_name" required autoComplete="family-name" />
            <Field label="Email" name="email" type="email" required autoComplete="email" />
            <Field label="Cell number" name="phone" type="tel" required autoComplete="tel" />
            <Field label="Medical aid (optional)" name="medical_aid_name" />
            <Field label="Medical aid number (optional)" name="medical_aid_number" />
            <div className="sm:col-span-2">
              <label className="label" htmlFor="notes">
                Reason for visit / anything we should know (optional)
              </label>
              <textarea id="notes" name="notes" rows={3} className="input" maxLength={1000} />
            </div>
            {book.isError && <div className="alert-error sm:col-span-2">{errorText(book.error)}</div>}
            <div className="sm:col-span-2">
              <button className="btn btn-primary w-full py-3 sm:w-auto" disabled={book.isPending}>
                {book.isPending ? "Booking…" : "Confirm booking"}
              </button>
            </div>
          </form>
        </section>
      )}
    </div>
  );
}
