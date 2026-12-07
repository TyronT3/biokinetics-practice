import { useState } from "react";
import { Loading } from "@/components/AdminLayout";
import { Field, formValues } from "@/components/ui";
import { useTariffCodes } from "@/lib/codes";
import { useRun, useTitle } from "@/lib/feedback";
import { centsToInput, formatMoney, parseMoney } from "@/lib/money";
import { useSessionTypes, useSettings, useWorkingHours } from "@/lib/queries";
import { saveSettings, type Settings } from "@/lib/settings";
import { must, supabase } from "@/lib/supabase";
import { isTime, WEEKDAYS } from "@/lib/time";
import type { SessionType, WorkingHours } from "@/lib/types";

export default function SettingsPage() {
  useTitle("Settings");
  const settings = useSettings();
  const hours = useWorkingHours();
  const types = useSessionTypes();
  if (!settings.data || !hours.data || !types.data) return <Loading />;

  return (
    <div className="space-y-6">
      <h1>Settings</h1>
      <div className="grid gap-6 lg:grid-cols-2">
        <PracticeCard practice={settings.data.practice} />
        <div className="space-y-6">
          <HoursCard key={JSON.stringify(hours.data)} hours={hours.data} />
          <BookingCard booking={settings.data.booking} />
          <InvoiceCard invoice={settings.data.invoice} />
        </div>
      </div>
      <SessionTypesCard types={types.data} />
    </div>
  );
}

function PracticeCard({ practice: p }: { practice: Settings["practice"] }) {
  const { run, busy } = useRun();
  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const v = formValues(e.currentTarget);
    await run(async () => {
      if (!v.name) throw new Error("Practice name is required.");
      const next = Object.fromEntries(Object.keys(p).map((k) => [k, v[k] ?? ""])) as Settings["practice"];
      await saveSettings("practice", next);
    }, "Practice details saved.");
  }
  return (
    <form onSubmit={onSubmit} className="card space-y-6">
      <h2>Practice details</h2>
      <p className="-mt-4 text-sm text-slate-500">Shown on the booking page and on invoices.</p>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field span label="Practice name" name="name" defaultValue={p.name} required />
        <Field label="Practitioner name" name="practitioner" defaultValue={p.practitioner} />
        <Field label="Qualification" name="qualification" defaultValue={p.qualification} />
        <Field label="Practice number (BHF)" name="practiceNumber" defaultValue={p.practiceNumber} />
        <Field label="HPCSA registration no." name="hpcsaNumber" defaultValue={p.hpcsaNumber} />
        <Field label="VAT number (if registered)" name="vatNumber" defaultValue={p.vatNumber} />
        <Field label="Phone" name="phone" defaultValue={p.phone} />
        <Field span label="Email (booking notifications go here)" name="email" type="email" defaultValue={p.email} />
        <div className="sm:col-span-2">
          <label className="label" htmlFor="address">
            Address
          </label>
          <textarea id="address" name="address" rows={3} className="input" defaultValue={p.address} />
        </div>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <h3 className="font-semibold sm:col-span-2">Banking details (on invoices)</h3>
        <Field label="Bank" name="bankName" defaultValue={p.bankName} />
        <Field label="Account name" name="bankAccountName" defaultValue={p.bankAccountName} />
        <Field label="Account number" name="bankAccountNumber" defaultValue={p.bankAccountNumber} />
        <Field label="Branch code" name="bankBranchCode" defaultValue={p.bankBranchCode} />
        <div className="sm:col-span-2">
          <label className="label" htmlFor="invoiceFooter">
            Invoice footer
          </label>
          <textarea id="invoiceFooter" name="invoiceFooter" rows={2} className="input" defaultValue={p.invoiceFooter} />
        </div>
      </div>
      <button className="btn btn-primary" disabled={busy}>
        Save practice details
      </button>
    </form>
  );
}

type HourRow = { key: number; weekday: number; start_time: string; end_time: string };

function HoursCard({ hours }: { hours: WorkingHours[] }) {
  const { run, busy } = useRun();
  const [rows, setRows] = useState<HourRow[]>(() => hours.map((h, i) => ({ key: i, ...h })));
  const [nextKey, setNextKey] = useState(hours.length);

  const set = (key: number, patch: Partial<HourRow>) => setRows((rs) => rs.map((r) => (r.key === key ? { ...r, ...patch } : r)));
  const add = (weekday: number) => {
    setRows((rs) => [...rs, { key: nextKey, weekday, start_time: "08:00", end_time: "17:00" }]);
    setNextKey((k) => k + 1);
  };

  const save = () =>
    run(async () => {
      for (const r of rows) {
        if (!isTime(r.start_time) || !isTime(r.end_time) || r.end_time <= r.start_time) {
          throw new Error(`${WEEKDAYS[r.weekday]}: each period needs a start time before its end time.`);
        }
      }
      // Replace all rows. Small table, single user, so delete-then-insert is fine.
      must(await supabase.from("working_hours").delete().gte("id", 0));
      if (rows.length) {
        must(
          await supabase
            .from("working_hours")
            .insert(rows.map(({ weekday, start_time, end_time }) => ({ weekday, start_time, end_time }))),
        );
      }
    }, "Working hours saved.");

  const order = [1, 2, 3, 4, 5, 6, 0];
  return (
    <section className="card space-y-4">
      <h2>Working hours</h2>
      <p className="-mt-3 text-sm text-slate-500">
        Clients can only book inside these hours. Add a second period on a day for a lunch break.
      </p>
      <div className="space-y-2">
        {order.map((d) => {
          const dayRows = rows.filter((r) => r.weekday === d).sort((a, b) => a.start_time.localeCompare(b.start_time));
          return (
            <div key={d} className="flex flex-wrap items-start gap-3 border-b border-slate-100 pb-2">
              <div className="w-24 pt-2 text-sm font-medium">{WEEKDAYS[d]}</div>
              <div className="flex-1 space-y-2">
                {dayRows.length === 0 && <div className="pt-2 text-sm text-slate-400">Closed</div>}
                {dayRows.map((r) => (
                  <div key={r.key} className="flex items-center gap-2">
                    <input type="time" className="input w-32" value={r.start_time} onChange={(e) => set(r.key, { start_time: e.target.value })} />
                    <span className="text-slate-400">to</span>
                    <input type="time" className="input w-32" value={r.end_time} onChange={(e) => set(r.key, { end_time: e.target.value })} />
                    <button
                      type="button"
                      className="btn btn-sm btn-danger"
                      onClick={() => setRows((rs) => rs.filter((x) => x.key !== r.key))}
                    >
                      ✕
                    </button>
                  </div>
                ))}
              </div>
              <button type="button" className="btn btn-sm mt-1" onClick={() => add(d)}>
                + Add
              </button>
            </div>
          );
        })}
      </div>
      <button className="btn btn-primary" disabled={busy} onClick={save}>
        Save working hours
      </button>
    </section>
  );
}

function BookingCard({ booking: b }: { booking: Settings["booking"] }) {
  const { run, busy } = useRun();
  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const v = formValues(e.currentTarget);
    const num = (k: string, min: number, max: number) => Math.min(max, Math.max(min, Math.round(Number(v[k]) || 0)));
    await run(
      () =>
        saveSettings("booking", {
          slotIntervalMin: num("slotIntervalMin", 5, 240),
          bufferMin: num("bufferMin", 0, 120),
          minNoticeHours: num("minNoticeHours", 0, 24 * 14),
          maxDaysAhead: num("maxDaysAhead", 1, 365),
          intro: v.intro,
        }),
      "Booking rules saved.",
    );
  }
  return (
    <form onSubmit={onSubmit} className="card grid gap-4 sm:grid-cols-2">
      <h2 className="sm:col-span-2">Online booking rules</h2>
      <Field label="Start times every (minutes)" name="slotIntervalMin" type="number" min={5} defaultValue={b.slotIntervalMin} />
      <Field label="Gap between sessions (minutes)" name="bufferMin" type="number" min={0} defaultValue={b.bufferMin} />
      <Field label="Minimum notice (hours)" name="minNoticeHours" type="number" min={0} defaultValue={b.minNoticeHours} />
      <Field label="Book up to (days ahead)" name="maxDaysAhead" type="number" min={1} defaultValue={b.maxDaysAhead} />
      <div className="sm:col-span-2">
        <label className="label" htmlFor="intro">
          Message on booking page
        </label>
        <textarea id="intro" name="intro" rows={2} className="input" defaultValue={b.intro} />
      </div>
      <div>
        <button className="btn btn-primary" disabled={busy}>
          Save booking rules
        </button>
      </div>
    </form>
  );
}

function InvoiceCard({ invoice: i }: { invoice: Settings["invoice"] }) {
  const { run, busy } = useRun();
  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const v = formValues(e.currentTarget);
    await run(
      () =>
        saveSettings("invoice", {
          prefix: v.prefix,
          nextNumber: Math.max(1, Math.round(Number(v.nextNumber) || 1)),
          paymentTermsDays: Math.max(0, Math.round(Number(v.paymentTermsDays) || 0)),
          useSchemeRates: i.useSchemeRates,
        }),
      "Invoice settings saved.",
    );
  }
  return (
    <form onSubmit={onSubmit} className="card grid gap-4 sm:grid-cols-3">
      <h2 className="sm:col-span-3">Invoices</h2>
      <Field label="Number prefix" name="prefix" defaultValue={i.prefix} />
      <Field label="Next number" name="nextNumber" type="number" min={1} defaultValue={i.nextNumber} />
      <Field label="Payment terms (days)" name="paymentTermsDays" type="number" min={0} defaultValue={i.paymentTermsDays} />
      <div>
        <button className="btn btn-primary" disabled={busy}>
          Save invoice settings
        </button>
      </div>
    </form>
  );
}

function SessionTypesCard({ types }: { types: SessionType[] }) {
  const tariffs = useTariffCodes();
  return (
    <section className="card space-y-4">
      <h2>Session types &amp; prices</h2>
      <p className="-mt-3 text-sm text-slate-500">
        Tariff code and price are copied onto invoices (manage codes and medical aid rates under Codes &amp; tariffs). Untick &ldquo;Online&rdquo; to hide a type from the booking page.
      </p>
      <div className="hidden grid-cols-12 gap-2 px-1 text-xs font-semibold text-slate-500 uppercase lg:grid">
        <div className="col-span-3">Name</div>
        <div className="col-span-3">Description</div>
        <div>Minutes</div>
        <div>Price (R)</div>
        <div>Tariff</div>
        <div>Order</div>
        <div className="col-span-2">Options</div>
      </div>
      {types.map((t) => (
        <SessionTypeRow key={`${t.id}-${t.name}-${t.price_cents}-${t.active}`} type={t} />
      ))}
      <datalist id="session-tariff-codes">
        {tariffs.data?.map((c) => (
          <option key={c.code} value={c.code}>
            {c.description}
          </option>
        ))}
      </datalist>
      <div className="border-t border-slate-200 pt-4">
        <h3 className="mb-2 text-sm font-semibold">Add a session type</h3>
        <SessionTypeRow />
      </div>
    </section>
  );
}

function SessionTypeRow({ type: t }: { type?: SessionType }) {
  const { run, busy } = useRun();
  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const v = formValues(form);
    const duration = Math.round(Number(v.duration_min));
    const price = parseMoney(v.price || "0");
    const ok = await run(async () => {
      if (!v.name || !(duration > 0) || price === null) {
        throw new Error("Session types need a name, a duration in minutes and a valid price.");
      }
      const row = {
        name: v.name,
        description: v.description,
        duration_min: duration,
        price_cents: price,
        tariff_code: v.tariff_code,
        sort_order: Math.round(Number(v.sort_order) || 0),
        bookable_online: v.bookable_online === "on",
        active: t ? v.active === "on" : true,
      };
      if (t) must(await supabase.from("session_types").update(row).eq("id", t.id));
      else must(await supabase.from("session_types").insert(row));
    }, `Saved "${v.name}" (${price !== null ? formatMoney(price) : ""}).`);
    if (ok && !t) form.reset();
  }
  return (
    <form onSubmit={onSubmit} className={`grid grid-cols-2 gap-2 lg:grid-cols-12 ${t && !t.active ? "opacity-60" : ""}`}>
      <input name="name" className="input col-span-2 lg:col-span-3" placeholder="Name" defaultValue={t?.name} required />
      <input name="description" className="input col-span-2 lg:col-span-3" placeholder="Description" defaultValue={t?.description} />
      <input name="duration_min" type="number" min={5} className="input" placeholder="Min" defaultValue={t?.duration_min ?? 60} />
      <input name="price" className="input" inputMode="decimal" placeholder="0.00" defaultValue={t ? centsToInput(t.price_cents) : ""} />
      <input name="tariff_code" className="input" placeholder="Code" list="session-tariff-codes" defaultValue={t?.tariff_code} />
      <input name="sort_order" type="number" className="input" defaultValue={t?.sort_order ?? 0} />
      <div className="col-span-2 flex flex-wrap items-center gap-3 text-sm">
        <label className="flex items-center gap-1">
          <input type="checkbox" name="bookable_online" defaultChecked={t ? t.bookable_online : true} /> Online
        </label>
        {t && (
          <label className="flex items-center gap-1">
            <input type="checkbox" name="active" defaultChecked={t.active} /> Active
          </label>
        )}
        <button className="btn btn-sm btn-primary" disabled={busy}>
          {t ? "Save" : "Add"}
        </button>
      </div>
    </form>
  );
}
