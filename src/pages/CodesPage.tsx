import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { useSearchParams } from "react-router";
import { Loading } from "@/components/AdminLayout";
import { formValues } from "@/components/ui";
import {
  COMMON_SCHEMES,
  icdProblem,
  parseCsv,
  searchIcd10,
  useSchemeTariffs,
  useTariffCodes,
  type Icd10,
  type SchemeTariff,
  type TariffCode,
} from "@/lib/codes";
import { useRun, useTitle } from "@/lib/feedback";
import { centsToInput, formatMoney, parseMoney } from "@/lib/money";
import { useSettings } from "@/lib/queries";
import { saveSettings } from "@/lib/settings";
import { must, supabase } from "@/lib/supabase";
import { todayLocal } from "@/lib/time";

const TABS = [
  { key: "tariffs", label: "Tariff codes" },
  { key: "schemes", label: "Medical aid rates" },
  { key: "icd10", label: "ICD-10" },
];

export default function CodesPage() {
  useTitle("Codes & tariffs");
  const [params, setParams] = useSearchParams();
  const tab = params.get("tab") ?? "tariffs";
  return (
    <div className="space-y-4">
      <h1>Codes &amp; tariffs</h1>
      <div className="flex flex-wrap gap-1">
        {TABS.map((t) => (
          <button
            key={t.key}
            onClick={() => setParams({ tab: t.key })}
            className={`cursor-pointer rounded-md px-3 py-1.5 text-sm ${
              tab === t.key ? "bg-brand-600 text-white" : "bg-white text-slate-600 hover:bg-slate-100"
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>
      {tab === "tariffs" && <TariffsTab />}
      {tab === "schemes" && <SchemesTab />}
      {tab === "icd10" && <Icd10Tab />}
    </div>
  );
}

// ================================================================ CSV import (shared)

type Parsed = { code: string; description: string; price: number | null }[];

/** Reads code / description / price columns, by header name if there is a header row, else by position. */
function readTariffCsv(text: string): { rows: Parsed; skipped: number } {
  const data = parseCsv(text);
  if (data.length === 0) return { rows: [], skipped: 0 };
  const head = data[0].map((h) => h.toLowerCase());
  const hasHeader = head.some((h) => /code|desc|price|amount|rate|tariff/.test(h));
  const find = (re: RegExp, fallback: number) => {
    const i = head.findIndex((h) => re.test(h));
    return hasHeader && i >= 0 ? i : fallback;
  };
  const ci = find(/code|tariff|item/, 0);
  const di = find(/desc|name/, 1);
  const pi = find(/price|amount|rate|fee|r\b|zar/, 2);
  let skipped = 0;
  const rows: Parsed = [];
  for (const r of hasHeader ? data.slice(1) : data) {
    const code = (r[ci] ?? "").trim();
    if (!code) {
      skipped++;
      continue;
    }
    rows.push({ code, description: (r[di] ?? "").trim(), price: parseMoney(r[pi] ?? "") });
  }
  return { rows, skipped };
}

function CsvImport({
  hint,
  onImport,
}: {
  hint: React.ReactNode;
  onImport: (rows: Parsed) => Promise<void>;
}) {
  const [parsed, setParsed] = useState<{ rows: Parsed; skipped: number; name: string } | null>(null);
  const { run, busy } = useRun();
  return (
    <div className="space-y-3 rounded-lg border border-dashed border-slate-300 p-4">
      <div className="text-sm text-slate-600">{hint}</div>
      <input
        type="file"
        accept=".csv,text/csv"
        className="text-sm"
        onChange={async (e) => {
          const file = e.target.files?.[0];
          if (!file) return;
          setParsed({ ...readTariffCsv(await file.text()), name: file.name });
          e.target.value = "";
        }}
      />
      {parsed && (
        <div className="space-y-2">
          <p className="text-sm">
            <strong>{parsed.name}</strong>: {parsed.rows.length} rows
            {parsed.skipped > 0 && `, ${parsed.skipped} skipped (no code)`}
            {parsed.rows.some((r) => r.price === null) &&
              `, ${parsed.rows.filter((r) => r.price === null).length} without a readable price`}
          </p>
          <table className="table max-w-xl">
            <tbody>
              {parsed.rows.slice(0, 5).map((r, i) => (
                <tr key={i}>
                  <td className="font-mono">{r.code}</td>
                  <td>{r.description}</td>
                  <td className="text-right">{r.price === null ? "?" : formatMoney(r.price)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {parsed.rows.length > 5 && <p className="text-xs text-slate-500">…and {parsed.rows.length - 5} more</p>}
          <div className="flex gap-2">
            <button
              className="btn btn-primary"
              disabled={busy || parsed.rows.length === 0}
              onClick={async () => {
                if (await run(() => onImport(parsed.rows), `Imported ${parsed.rows.length} rows.`)) setParsed(null);
              }}
            >
              Import {parsed.rows.length} rows
            </button>
            <button className="btn" onClick={() => setParsed(null)}>
              Cancel
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

// ================================================================ Tariff codes

function TariffsTab() {
  const tariffs = useTariffCodes();
  const [filter, setFilter] = useState("");
  if (!tariffs.data) return <Loading />;
  const f = filter.trim().toLowerCase();
  const rows = f
    ? tariffs.data.filter((t) => t.code.toLowerCase().includes(f) || t.description.toLowerCase().includes(f))
    : tariffs.data;

  return (
    <div className="space-y-4">
      <section className="card space-y-4">
        <div>
          <h2>Tariff codes</h2>
          <p className="text-sm text-slate-500">
            The procedure codes she bills, with her own (private) rate. Typing a code on an invoice line fills in the
            description and price. Link a code to a session type under Settings so sessions are invoiced with it.
          </p>
        </div>
        <input className="input max-w-xs" placeholder="Filter…" value={filter} onChange={(e) => setFilter(e.target.value)} />
        <div className="hidden grid-cols-12 gap-2 px-1 text-xs font-semibold text-slate-500 uppercase md:grid">
          <div className="col-span-2">Code</div>
          <div className="col-span-5">Description</div>
          <div className="col-span-2">Practice rate (R)</div>
          <div className="col-span-3" />
        </div>
        {rows.map((t) => (
          <TariffRow key={`${t.id}-${t.description}-${t.default_price_cents}`} tariff={t} />
        ))}
        {rows.length === 0 && <p className="text-sm text-slate-500">No tariff codes yet.</p>}
        <div className="border-t border-slate-200 pt-4">
          <h3 className="mb-2 text-sm font-semibold">Add a code</h3>
          <TariffRow />
        </div>
      </section>

      <section className="card space-y-3">
        <h2>Upload tariff codes</h2>
        <CsvImport
          hint={
            <>
              A CSV file with columns <strong>code, description, price</strong> (a header row is optional). Existing
              codes are updated. In Excel use File → Save As → CSV.
            </>
          }
          onImport={async (rows) => {
            const clean = rows.map((r) => ({
              code: r.code,
              description: r.description,
              default_price_cents: r.price ?? 0,
            }));
            must(await supabase.from("tariff_codes").upsert(clean, { onConflict: "code" }));
          }}
        />
      </section>
    </div>
  );
}

function TariffRow({ tariff: t }: { tariff?: TariffCode }) {
  const { run, busy } = useRun();
  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const v = formValues(form);
    const price = parseMoney(v.price || "0");
    const ok = await run(async () => {
      if (!v.code) throw new Error("Enter a code.");
      if (price === null) throw new Error("Enter a valid price.");
      const row = { code: v.code, description: v.description, default_price_cents: price };
      if (t) must(await supabase.from("tariff_codes").update(row).eq("id", t.id));
      else must(await supabase.from("tariff_codes").insert(row));
    }, `Saved ${v.code}.`);
    if (ok && !t) form.reset();
  }
  const remove = () =>
    confirm(`Delete ${t!.code} and its medical aid rates?`) &&
    run(async () => {
      must(await supabase.from("tariff_codes").delete().eq("id", t!.id));
    }, `Deleted ${t!.code}.`);

  return (
    <form onSubmit={onSubmit} className="grid grid-cols-2 gap-2 md:grid-cols-12">
      <input name="code" className="input font-mono md:col-span-2" placeholder="Code" defaultValue={t?.code} required />
      <input name="description" className="input md:col-span-5" placeholder="Description" defaultValue={t?.description} />
      <input
        name="price"
        className="input md:col-span-2"
        inputMode="decimal"
        placeholder="0.00"
        defaultValue={t ? centsToInput(t.default_price_cents) : ""}
      />
      <div className="flex gap-2 md:col-span-3">
        <button className="btn btn-sm btn-primary" disabled={busy}>
          {t ? "Save" : "Add"}
        </button>
        {t && (
          <button type="button" className="btn btn-sm btn-danger" disabled={busy} onClick={remove}>
            Delete
          </button>
        )}
      </div>
    </form>
  );
}

// ================================================================ Scheme rates

function SchemesTab() {
  const settings = useSettings();
  const rates = useSchemeTariffs();
  const tariffs = useTariffCodes();
  const { run, busy } = useRun();
  const thisYear = Number(todayLocal().slice(0, 4));
  const [scheme, setScheme] = useState("");
  const [year, setYear] = useState(thisYear);

  if (!rates.data || !tariffs.data || !settings.data) return <Loading />;
  const invoiceSettings = settings.data.invoice;
  const describe = Object.fromEntries(tariffs.data.map((t) => [t.code, t]));

  // Group: scheme -> year -> rows
  const groups = new Map<string, SchemeTariff[]>();
  for (const r of rates.data) {
    const k = `${r.scheme}|${r.year}`;
    groups.set(k, [...(groups.get(k) ?? []), r]);
  }
  const schemeNames = [...new Set([...rates.data.map((r) => r.scheme), ...COMMON_SCHEMES])].sort();

  const toggle = () =>
    run(
      () => saveSettings("invoice", { ...invoiceSettings, useSchemeRates: !invoiceSettings.useSchemeRates }),
      invoiceSettings.useSchemeRates ? "Invoices will use practice rates." : "Invoices will use medical aid rates where known.",
    );

  async function importRows(rows: Parsed) {
    const name = scheme.trim();
    if (!name) throw new Error("Choose the medical aid first.");
    if (!(year > 2000)) throw new Error("Enter the year these rates apply to.");
    const priced = rows.filter((r) => r.price !== null);
    if (priced.length === 0) throw new Error("No rows with a readable price.");
    // Make sure every code exists in the tariff list (without changing existing ones).
    must(
      await supabase
        .from("tariff_codes")
        .upsert(
          priced.map((r) => ({ code: r.code, description: r.description })),
          { onConflict: "code", ignoreDuplicates: true },
        ),
    );
    must(
      await supabase.from("scheme_tariffs").upsert(
        priced.map((r) => ({ scheme: name, year, code: r.code, price_cents: r.price! })),
        { onConflict: "scheme,year,code" },
      ),
    );
  }

  async function addOne(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const v = formValues(form);
    const price = parseMoney(v.price);
    const ok = await run(async () => {
      if (!describe[v.code]) throw new Error(`Add ${v.code || "the code"} under Tariff codes first.`);
      if (price === null) throw new Error("Enter a valid price.");
      await importRows([{ code: v.code, description: "", price }]);
    }, "Rate saved.");
    if (ok) form.reset();
  }

  return (
    <div className="space-y-4">
      <section className="card flex flex-wrap items-center justify-between gap-4">
        <div className="max-w-2xl">
          <h2>Price invoices at medical aid rates</h2>
          <p className="text-sm text-slate-500">
            When on, a session for a client whose scheme has a rate on file is invoiced at that rate (the latest year up to
            now). Otherwise the practice rate is used.
          </p>
        </div>
        <button className={`btn ${invoiceSettings.useSchemeRates ? "btn-primary" : ""}`} disabled={busy} onClick={toggle}>
          {invoiceSettings.useSchemeRates ? "On" : "Off"} · switch {invoiceSettings.useSchemeRates ? "off" : "on"}
        </button>
      </section>

      <section className="card space-y-4">
        <h2>Add or upload rates</h2>
        <div className="grid max-w-xl gap-3 sm:grid-cols-2">
          <div>
            <label className="label">Medical aid</label>
            <input className="input" list="scheme-options" value={scheme} onChange={(e) => setScheme(e.target.value)} />
            <datalist id="scheme-options">
              {schemeNames.map((n) => (
                <option key={n} value={n} />
              ))}
            </datalist>
          </div>
          <div>
            <label className="label">Year</label>
            <input type="number" className="input" value={year} onChange={(e) => setYear(Number(e.target.value))} />
          </div>
        </div>
        <p className="text-xs text-slate-500">
          Use the same scheme name as on client records (pick from the list) so rates match.
        </p>
        <form onSubmit={addOne} className="flex flex-wrap items-end gap-2">
          <div>
            <label className="label">Code</label>
            <input name="code" className="input w-32 font-mono" list="tariff-options" required />
            <datalist id="tariff-options">
              {tariffs.data.map((t) => (
                <option key={t.code} value={t.code}>
                  {t.description}
                </option>
              ))}
            </datalist>
          </div>
          <div>
            <label className="label">Rate (R)</label>
            <input name="price" className="input w-32" inputMode="decimal" required />
          </div>
          <button className="btn btn-primary" disabled={busy || !scheme.trim()}>
            Add rate
          </button>
        </form>
        <CsvImport
          hint={
            <>
              Or upload the scheme&apos;s rate list as CSV with columns <strong>code, description, price</strong>. Rates are
              saved for <strong>{scheme || "the medical aid above"}</strong>, <strong>{year}</strong>. New codes are added to
              the tariff list.
            </>
          }
          onImport={importRows}
        />
      </section>

      {[...groups.entries()].map(([key, rows]) => {
        const [name, yr] = key.split("|");
        return (
          <section key={key} className="card space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2>
                {name} · {yr}
              </h2>
              <button
                className="btn btn-sm btn-danger"
                disabled={busy}
                onClick={() =>
                  confirm(`Delete all ${rows.length} ${name} ${yr} rates?`) &&
                  run(async () => {
                    must(await supabase.from("scheme_tariffs").delete().eq("scheme", name).eq("year", Number(yr)));
                  }, "Rates deleted.")
                }
              >
                Delete these rates
              </button>
            </div>
            <table className="table">
              <thead>
                <tr>
                  <th>Code</th>
                  <th>Description</th>
                  <th className="text-right">Scheme rate</th>
                  <th className="text-right">Practice rate</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.id}>
                    <td className="font-mono">{r.code}</td>
                    <td>{describe[r.code]?.description}</td>
                    <td className="text-right">{formatMoney(r.price_cents)}</td>
                    <td className="text-right text-slate-500">
                      {describe[r.code] ? formatMoney(describe[r.code].default_price_cents) : ""}
                    </td>
                    <td className="text-right">
                      <button
                        className="btn btn-sm btn-danger"
                        disabled={busy}
                        onClick={() =>
                          run(async () => {
                            must(await supabase.from("scheme_tariffs").delete().eq("id", r.id));
                          })
                        }
                      >
                        ✕
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        );
      })}
    </div>
  );
}

// ================================================================ ICD-10

function Icd10Tab() {
  const [term, setTerm] = useState("");
  const [submitted, setSubmitted] = useState("");
  const { run } = useRun();
  const results = useQuery({
    queryKey: ["icd10-browse", submitted],
    queryFn: () => searchIcd10(submitted, 100),
  });
  const counts = useQuery({
    queryKey: ["icd10-count"],
    staleTime: Infinity,
    queryFn: async () => {
      const { count } = await supabase.from("icd10_codes").select("*", { count: "exact", head: true });
      return count ?? 0;
    },
  });

  const star = (r: Icd10) =>
    run(async () => {
      must(await supabase.from("icd10_codes").update({ favourite: !r.favourite }).eq("code", r.code));
    }, r.favourite ? `${r.code} removed from favourites.` : `${r.code} added to favourites.`);

  return (
    <section className="card space-y-4">
      <div>
        <h2>ICD-10 codes</h2>
        <p className="text-sm text-slate-500">
          {counts.data ? `${counts.data.toLocaleString("en-ZA")} codes` : "Codes"} from the South African ICD-10 Master
          Industry Table (National Department of Health, 2021). Star the codes she uses most: they appear first, and
          straight away when an ICD-10 field is empty.
        </p>
      </div>
      <form
        className="flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          setSubmitted(term);
        }}
      >
        <input
          className="input max-w-md"
          placeholder="Search by code (M17) or words (knee sprain)…"
          value={term}
          onChange={(e) => setTerm(e.target.value)}
        />
        <button className="btn">Search</button>
      </form>
      {!submitted && <p className="text-sm font-medium">Favourites</p>}
      {results.isPending ? (
        <Loading />
      ) : (
        <table className="table">
          <tbody>
            {results.data?.map((r) => {
              const problem = icdProblem(r.code, r, true);
              return (
                <tr key={r.code} className={!r.active || !r.valid_clinical ? "opacity-50" : ""}>
                  <td className="w-10">
                    <button
                      title={r.favourite ? "Remove from favourites" : "Add to favourites"}
                      className={`cursor-pointer text-lg ${r.favourite ? "text-amber-500" : "text-slate-300 hover:text-amber-400"}`}
                      onClick={() => star(r)}
                    >
                      ★
                    </button>
                  </td>
                  <td className="w-20 font-mono">{r.code}</td>
                  <td>
                    {r.description}
                    {r.category && r.category !== r.description && (
                      <span className="block text-xs text-slate-400">{r.category}</span>
                    )}
                  </td>
                  <td className="text-xs text-amber-700">{problem?.replace(`${r.code} `, "")}</td>
                </tr>
              );
            })}
            {results.data?.length === 0 && (
              <tr>
                <td className="py-6 text-center text-slate-500">
                  {submitted ? "No matching codes." : "No favourites yet. Search for a code and click its star."}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      )}
    </section>
  );
}
