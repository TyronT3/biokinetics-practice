import { useQuery } from "@tanstack/react-query";
import { useEffect, useId, useRef, useState } from "react";
import { icdProblem, searchIcd10, splitIcd, useIcd10Lookup, useTariffCodes, type TariffCode } from "@/lib/codes";
import { formatMoney } from "@/lib/money";

/**
 * ICD-10 field with search-as-you-type (by code or words in the description).
 * Several codes can be entered, separated by commas; the first is the primary diagnosis.
 * Shows each code's official description and flags codes a medical aid would reject.
 */
export function Icd10Input({
  value,
  onChange,
  name,
  id,
  placeholder = "Code or description, e.g. knee",
}: {
  value: string;
  onChange: (v: string) => void;
  name?: string;
  id?: string;
  placeholder?: string;
}) {
  const [open, setOpen] = useState(false);
  const [term, setTerm] = useState("");
  const [active, setActive] = useState(0);
  const boxRef = useRef<HTMLDivElement>(null);

  // The search term is whatever is after the last comma.
  const typed = value.split(/[,;]/).at(-1)?.trim() ?? "";
  useEffect(() => {
    const t = setTimeout(() => setTerm(typed), 200);
    return () => clearTimeout(t);
  }, [typed]);

  const results = useQuery({
    queryKey: ["icd10-search", term],
    enabled: open,
    staleTime: 5 * 60_000,
    placeholderData: (prev) => prev,
    queryFn: () => searchIcd10(term),
  });

  const codes = splitIcd(value);
  const lookup = useIcd10Lookup(codes);

  useEffect(() => {
    const close = (e: MouseEvent) => {
      if (!boxRef.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, []);

  const choose = (code: string) => {
    const parts = value.split(/[,;]/).map((p) => p.trim()).filter(Boolean);
    if (typed) parts.pop();
    if (!parts.map((p) => p.toUpperCase()).includes(code)) parts.push(code);
    onChange(parts.join(", ") + ", ");
    setActive(0);
  };

  const list = results.data ?? [];

  return (
    <div className="relative" ref={boxRef}>
      <input
        id={id}
        name={name}
        className="input"
        autoComplete="off"
        placeholder={placeholder}
        value={value}
        onFocus={() => setOpen(true)}
        onChange={(e) => {
          onChange(e.target.value);
          setOpen(true);
          setActive(0);
        }}
        onBlur={() => onChange(codes.join(", "))}
        onKeyDown={(e) => {
          if (!open || list.length === 0) return;
          if (e.key === "ArrowDown") {
            e.preventDefault();
            setActive((a) => Math.min(a + 1, list.length - 1));
          } else if (e.key === "ArrowUp") {
            e.preventDefault();
            setActive((a) => Math.max(a - 1, 0));
          } else if (e.key === "Enter" && typed) {
            e.preventDefault();
            choose(list[active].code);
          } else if (e.key === "Escape") setOpen(false);
        }}
      />
      {open && (list.length > 0 || term) && (
        <ul className="absolute z-30 mt-1 max-h-72 w-[min(36rem,90vw)] overflow-auto rounded-lg border border-slate-200 bg-white py-1 text-sm shadow-lg">
          {!term && <li className="px-3 py-1 text-xs text-slate-400">Favourites</li>}
          {list.length === 0 && term && <li className="px-3 py-2 text-slate-500">No matching codes</li>}
          {list.map((r, i) => {
            const problem = icdProblem(r.code, r, codes.length <= 1);
            return (
              <li key={r.code}>
                <button
                  type="button"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => choose(r.code)}
                  className={`flex w-full cursor-pointer gap-3 px-3 py-1.5 text-left ${i === active ? "bg-brand-50" : "hover:bg-slate-50"} ${
                    !r.active || !r.valid_clinical ? "opacity-50" : ""
                  }`}
                >
                  <span className="w-16 shrink-0 font-mono font-medium">{r.code}</span>
                  <span className="flex-1">
                    {r.favourite && <span className="text-amber-500">★ </span>}
                    {r.description}
                    {problem && <span className="block text-xs text-amber-700">{problem.replace(`${r.code} `, "")}</span>}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
      {codes.length > 0 && (
        <ul className="mt-1 space-y-0.5 text-xs">
          {codes.map((c, i) => {
            const row = lookup.data?.[c];
            const problem = lookup.data ? icdProblem(c, row, i === 0) : null;
            return (
              <li key={c} className={problem ? "text-red-700" : "text-slate-500"}>
                <span className="font-mono">{c}</span> {row ? `– ${row.description}` : ""}
                {problem && <span className="block">⚠ {problem}</span>}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

/** Tariff code field that suggests codes from the tariff list and reports the pick. */
export function TariffInput({
  value,
  onChange,
  onPick,
}: {
  value: string;
  onChange: (v: string) => void;
  onPick?: (t: TariffCode) => void;
}) {
  const tariffs = useTariffCodes();
  const listId = useId();
  return (
    <>
      <input
        className="input"
        list={listId}
        value={value}
        onChange={(e) => {
          const v = e.target.value.trim();
          onChange(e.target.value);
          const match = tariffs.data?.find((t) => t.code === v);
          if (match) onPick?.(match);
        }}
      />
      <datalist id={listId}>
        {tariffs.data?.map((t) => (
          <option key={t.code} value={t.code}>
            {t.description} · {formatMoney(t.default_price_cents)}
          </option>
        ))}
      </datalist>
    </>
  );
}
