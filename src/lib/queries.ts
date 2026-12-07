import { useQuery } from "@tanstack/react-query";
import { loadSettings } from "./settings";
import { must, supabase } from "./supabase";
import type { AppointmentRow, Client, InvoiceRow, SessionType, WorkingHours } from "./types";

export const useSettings = () => useQuery({ queryKey: ["settings"], queryFn: loadSettings });

export const useSessionTypes = () =>
  useQuery({
    queryKey: ["session_types"],
    queryFn: async () =>
      must(await supabase.from("session_types").select("*").order("sort_order").order("name")) as SessionType[],
  });

export const useWorkingHours = () =>
  useQuery({
    queryKey: ["working_hours"],
    queryFn: async () =>
      (must(await supabase.from("working_hours").select("*").order("weekday").order("start_time")) as WorkingHours[]).map(
        (h) => ({ ...h, start_time: h.start_time.slice(0, 5), end_time: h.end_time.slice(0, 5) }),
      ),
  });

export const useClientList = () =>
  useQuery({
    queryKey: ["clients", "list"],
    queryFn: async () =>
      must(
        await supabase.from("clients").select("id, first_name, last_name, email, phone, medical_aid_name").order("first_name").order("last_name"),
      ) as Pick<Client, "id" | "first_name" | "last_name" | "email" | "phone" | "medical_aid_name">[],
  });

/** Appointments with client/session names and invoice link. Times normalised to "YYYY-MM-DDTHH:MM". */
export async function fetchAppointments(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  filter: (q: any) => any,
): Promise<AppointmentRow[]> {
  const rows = must(await filter(supabase.from("appointment_overview").select("*"))) as AppointmentRow[];
  return rows.map((r) => ({ ...r, start_at: r.start_at.slice(0, 16), end_at: r.end_at.slice(0, 16) }));
}

export async function fetchInvoices(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  filter: (q: any) => any = (q) => q,
): Promise<InvoiceRow[]> {
  return must(
    await filter(supabase.from("invoice_overview").select("*").order("issue_date", { ascending: false }).order("id", { ascending: false })),
  ) as InvoiceRow[];
}

/** Describe anything overlapping [start, end), or null if the time is free. */
export async function findConflicts(start: string, end: string, ignoreAppointmentId?: number): Promise<string | null> {
  const [appts, blocks] = await Promise.all([
    fetchAppointments((q) =>
      q.lt("start_at", end).gt("end_at", start).neq("status", "cancelled").neq("id", ignoreAppointmentId ?? -1),
    ),
    supabase.from("blocked_times").select("id").lt("start_at", end).gt("end_at", start).then(must),
  ]);
  const what = appts.map((a) => `${a.first_name} ${a.last_name}`);
  if ((blocks as unknown[]).length) what.push("blocked time");
  return what.length ? what.join(", ") : null;
}
