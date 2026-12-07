import { useState } from "react";
import { Icd10Input } from "@/components/CodeInputs";
import { COMMON_SCHEMES, useSchemeTariffs } from "@/lib/codes";
import type { PaymentStatus } from "@/lib/invoices";
import { STATUS_LABELS, type AppointmentStatus, type Client } from "@/lib/types";

const STATUS_STYLES: Record<AppointmentStatus, string> = {
  booked: "bg-sky-100 text-sky-800",
  completed: "bg-emerald-100 text-emerald-800",
  cancelled: "bg-slate-200 text-slate-600",
  no_show: "bg-amber-100 text-amber-800",
};

export function StatusBadge({ status }: { status: AppointmentStatus }) {
  return <span className={`badge ${STATUS_STYLES[status]}`}>{STATUS_LABELS[status]}</span>;
}

const PAY_STYLES: Record<PaymentStatus, [string, string]> = {
  draft: ["Draft", "bg-slate-200 text-slate-700"],
  void: ["Void", "bg-slate-200 text-slate-500 line-through"],
  paid: ["Paid", "bg-emerald-100 text-emerald-800"],
  partial: ["Part paid", "bg-sky-100 text-sky-800"],
  unpaid: ["Unpaid", "bg-amber-100 text-amber-800"],
  overdue: ["Overdue", "bg-red-100 text-red-800"],
};

export function PaymentBadge({ status }: { status: PaymentStatus }) {
  const [label, cls] = PAY_STYLES[status];
  return <span className={`badge ${cls}`}>{label}</span>;
}

export function Field({
  label,
  name,
  span,
  ...rest
}: { label: string; name: string; span?: boolean } & React.InputHTMLAttributes<HTMLInputElement>) {
  return (
    <div className={span ? "sm:col-span-2" : ""}>
      <label className="label" htmlFor={name}>
        {label}
      </label>
      <input id={name} name={name} className="input" {...rest} />
    </div>
  );
}

/** Read a form into a plain object of trimmed strings. */
export function formValues(form: HTMLFormElement): Record<string, string> {
  const out: Record<string, string> = {};
  new FormData(form).forEach((v, k) => {
    out[k] = String(v).trim();
  });
  return out;
}

export function ClientFields({ client }: { client?: Client }) {
  const v = (k: keyof Client) => (client ? String(client[k] ?? "") : "");
  return (
    <div className="space-y-6">
      <fieldset className="grid gap-4 sm:grid-cols-2">
        <legend className="mb-2 font-semibold text-slate-900">Personal details</legend>
        <Field label="First name" name="first_name" defaultValue={v("first_name")} required />
        <Field label="Last name" name="last_name" defaultValue={v("last_name")} required />
        <Field label="Email" name="email" type="email" defaultValue={v("email")} />
        <Field label="Cell number" name="phone" type="tel" defaultValue={v("phone")} />
        <Field label="ID / passport number" name="id_number" defaultValue={v("id_number")} />
        <Field label="Date of birth" name="date_of_birth" type="date" defaultValue={v("date_of_birth")} />
        <div className="sm:col-span-2">
          <label className="label" htmlFor="address">
            Address
          </label>
          <textarea id="address" name="address" rows={2} className="input" defaultValue={v("address")} />
        </div>
      </fieldset>

      <fieldset className="grid gap-4 sm:grid-cols-2">
        <legend className="mb-2 font-semibold text-slate-900">Medical aid</legend>
        <SchemeField defaultValue={v("medical_aid_name")} />
        <Field label="Plan / option" name="medical_aid_plan" defaultValue={v("medical_aid_plan")} />
        <Field label="Membership number" name="medical_aid_number" defaultValue={v("medical_aid_number")} />
        <Field label="Dependant code" name="dependant_code" defaultValue={v("dependant_code")} />
        <Field label="Main member name (if not the patient)" name="main_member_name" defaultValue={v("main_member_name")} />
        <Field label="Main member ID number" name="main_member_id_number" defaultValue={v("main_member_id_number")} />
      </fieldset>

      <fieldset className="grid gap-4 sm:grid-cols-2">
        <legend className="mb-2 font-semibold text-slate-900">Clinical</legend>
        <DefaultIcdField defaultValue={v("default_icd10")} />
        <Field label="Referring doctor" name="referring_doctor" defaultValue={v("referring_doctor")} />
        <div className="sm:col-span-2">
          <label className="label" htmlFor="notes">
            Notes (private)
          </label>
          <textarea id="notes" name="notes" rows={3} className="input" defaultValue={v("notes")} />
        </div>
      </fieldset>
    </div>
  );
}

function DefaultIcdField({ defaultValue }: { defaultValue: string }) {
  const [value, setValue] = useState(defaultValue);
  return (
    <div>
      <label className="label" htmlFor="default_icd10">
        Default ICD-10 code(s)
      </label>
      <Icd10Input id="default_icd10" name="default_icd10" value={value} onChange={setValue} />
    </div>
  );
}

/** Scheme name with suggestions, so it matches the names used in the scheme rate list. */
function SchemeField({ defaultValue }: { defaultValue: string }) {
  const rates = useSchemeTariffs();
  const names = [...new Set([...(rates.data ?? []).map((r) => r.scheme), ...COMMON_SCHEMES])].sort();
  return (
    <div>
      <label className="label" htmlFor="medical_aid_name">
        Scheme
      </label>
      <input id="medical_aid_name" name="medical_aid_name" className="input" list="scheme-names" defaultValue={defaultValue} />
      <datalist id="scheme-names">
        {names.map((n) => (
          <option key={n} value={n} />
        ))}
      </datalist>
    </div>
  );
}
