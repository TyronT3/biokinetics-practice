import { useQuery } from "@tanstack/react-query";
import { must, supabase } from "./supabase";

export type Icd10 = {
  code: string;
  description: string;
  category: string;
  valid_clinical: boolean;
  valid_primary: boolean;
  gender: string;
  age_range: string;
  active: boolean;
  favourite: boolean;
};

export type TariffCode = {
  id: number;
  code: string;
  description: string;
  default_price_cents: number;
  notes: string;
};

export type SchemeTariff = {
  id: number;
  scheme: string;
  year: number;
  code: string;
  price_cents: number;
};

/** Common South African medical schemes, offered as suggestions so names match the rate list. */
export const COMMON_SCHEMES = [
  "Bankmed",
  "Bestmed",
  "Bonitas",
  "CompCare",
  "Discovery Health",
  "Fedhealth",
  "GEMS",
  "KeyHealth",
  "Medihelp",
  "Medshield",
  "Momentum Health",
  "Polmed",
  "Profmed",
  "Sizwe Hosmed",
];

/** "m17.1, s83.5;z50.1" -> ["M17.1", "S83.5", "Z50.1"] */
export function splitIcd(value: string): string[] {
  return value
    .split(/[\s,;]+/)
    .map((c) => c.trim().toUpperCase())
    .filter(Boolean);
}

/** Problems a medical aid would reject the claim for. `first` = it's the primary diagnosis. */
export function icdProblem(code: string, row: Icd10 | undefined, first: boolean): string | null {
  if (!row) return `${code} is not in the SA ICD-10 list`;
  if (!row.active) return `${code} has been retired`;
  if (!row.valid_clinical) return `${code} is a heading – use a more specific code`;
  if (first && !row.valid_primary) return `${code} can't be the primary diagnosis`;
  return null;
}

const clean = (term: string) => term.replace(/[^\p{L}\p{N}\s.\-]/gu, " ").trim();

export async function searchIcd10(term: string, limit = 25): Promise<Icd10[]> {
  const t = clean(term);
  let q = supabase.from("icd10_codes").select("*");
  if (!t) {
    q = q.eq("favourite", true);
  } else if (/^[A-Za-z]\d/.test(t)) {
    q = q.ilike("code", `${t.toUpperCase()}%`);
  } else {
    // Every word must appear in the description.
    for (const word of t.split(/\s+/)) q = q.ilike("description", `%${word}%`);
  }
  const rows = must(
    await q.order("favourite", { ascending: false }).order("active", { ascending: false }).order("code").limit(limit),
  ) as Icd10[];
  return rows;
}

/** Look up a set of codes; returns code -> row. */
export function useIcd10Lookup(codes: string[]) {
  const unique = [...new Set(codes)].sort();
  return useQuery({
    queryKey: ["icd10", unique],
    enabled: unique.length > 0,
    staleTime: 10 * 60_000,
    placeholderData: (prev) => prev,
    queryFn: async () => {
      const rows = must(await supabase.from("icd10_codes").select("*").in("code", unique)) as Icd10[];
      return Object.fromEntries(rows.map((r) => [r.code, r])) as Record<string, Icd10>;
    },
  });
}

export const useTariffCodes = () =>
  useQuery({
    queryKey: ["tariff_codes"],
    queryFn: async () => must(await supabase.from("tariff_codes").select("*").order("code")) as TariffCode[],
  });

export const useSchemeTariffs = () =>
  useQuery({
    queryKey: ["scheme_tariffs"],
    queryFn: async () =>
      must(
        await supabase.from("scheme_tariffs").select("*").order("scheme").order("year", { ascending: false }).order("code"),
      ) as SchemeTariff[],
  });

/** Price for a tariff code for this client's scheme: scheme rate (if switched on) or the practice rate. */
export async function priceFor(code: string, scheme: string): Promise<number | null> {
  const rate = must(await supabase.rpc("scheme_rate", { p_code: code, p_scheme: scheme })) as number | null;
  if (rate !== null) return rate;
  const t = must(await supabase.from("tariff_codes").select("default_price_cents").eq("code", code).maybeSingle()) as {
    default_price_cents: number;
  } | null;
  return t?.default_price_cents ?? null;
}

// ---------------------------------------------------------------- CSV

/** Minimal CSV parser: handles quotes, commas or semicolons, CRLF. */
export function parseCsv(text: string): string[][] {
  const firstLine = text.split(/\r?\n/, 1)[0] ?? "";
  const sep = (firstLine.match(/;/g)?.length ?? 0) > (firstLine.match(/,/g)?.length ?? 0) ? ";" : ",";
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') {
        field += '"';
        i++;
      } else if (ch === '"') quoted = false;
      else field += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === sep) {
      row.push(field);
      field = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      row.push(field);
      if (row.some((f) => f.trim())) rows.push(row.map((f) => f.trim()));
      row = [];
      field = "";
    } else field += ch;
  }
  row.push(field);
  if (row.some((f) => f.trim())) rows.push(row.map((f) => f.trim()));
  return rows;
}
