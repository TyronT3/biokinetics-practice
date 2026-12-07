export type SessionType = {
  id: number;
  name: string;
  description: string;
  duration_min: number;
  price_cents: number;
  tariff_code: string;
  bookable_online: boolean;
  active: boolean;
  sort_order: number;
};

export type WorkingHours = {
  id: number;
  weekday: number;
  start_time: string;
  end_time: string;
};

export type Client = {
  id: number;
  first_name: string;
  last_name: string;
  email: string;
  phone: string;
  id_number: string;
  date_of_birth: string | null;
  address: string;
  medical_aid_name: string;
  medical_aid_plan: string;
  medical_aid_number: string;
  dependant_code: string;
  main_member_name: string;
  main_member_id_number: string;
  default_icd10: string;
  referring_doctor: string;
  notes: string;
  created_at: string;
};

export const CLIENT_FIELDS = [
  "first_name",
  "last_name",
  "email",
  "phone",
  "id_number",
  "date_of_birth",
  "address",
  "medical_aid_name",
  "medical_aid_plan",
  "medical_aid_number",
  "dependant_code",
  "main_member_name",
  "main_member_id_number",
  "default_icd10",
  "referring_doctor",
  "notes",
] as const satisfies readonly (keyof Client)[];

export type AppointmentStatus = "booked" | "completed" | "cancelled" | "no_show";

export type Appointment = {
  id: number;
  client_id: number;
  session_type_id: number | null;
  start_at: string;
  end_at: string;
  status: AppointmentStatus;
  source: "admin" | "online";
  notes: string;
  client_notes: string;
  created_at: string;
};

/** Row of the appointment_overview view. */
export type AppointmentRow = Appointment & {
  first_name: string;
  last_name: string;
  client_email: string;
  session_name: string | null;
  price_cents: number | null;
  invoice_id: number | null;
};

export type BlockedTime = {
  id: number;
  start_at: string;
  end_at: string;
  reason: string;
};

export type InvoiceStatus = "draft" | "issued" | "void";

export type Invoice = {
  id: number;
  number: string | null;
  client_id: number;
  status: InvoiceStatus;
  issue_date: string;
  due_date: string;
  notes: string;
  sent_at: string | null;
  created_at: string;
};

/** Row of the invoice_overview view. */
export type InvoiceRow = Invoice & {
  first_name: string;
  last_name: string;
  total_cents: number;
  paid_cents: number;
};

export type InvoiceLine = {
  id: number;
  invoice_id: number;
  appointment_id: number | null;
  service_date: string;
  tariff_code: string;
  icd10: string;
  description: string;
  quantity: number;
  unit_price_cents: number;
  sort_order: number;
};

export type Payment = {
  id: number;
  invoice_id: number;
  paid_on: string;
  amount_cents: number;
  method: string;
  reference: string;
  created_at: string;
};

export const PAYMENT_METHODS = ["EFT", "Card", "Cash", "Medical aid", "Other"];

export const STATUS_LABELS: Record<AppointmentStatus, string> = {
  booked: "Booked",
  completed: "Completed",
  cancelled: "Cancelled",
  no_show: "No-show",
};
