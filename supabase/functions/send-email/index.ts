// Sends booking confirmations and invoice emails through Resend (https://resend.com).
//
// Secrets (supabase secrets set ...):
//   RESEND_API_KEY  re_...
//   EMAIL_FROM      e.g. "Jane Smith Biokinetics <bookings@yourdomain.co.za>"
//
// Requests:
//   { type: "booking", appointment_id, token }         anyone (token proves they just booked)
//   { type: "invoice", invoice_id, to, pdf_base64 }    signed-in practice admin only

import { createClient } from "npm:@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });

const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
  auth: { persistSession: false },
});

type Practice = { name?: string; practitioner?: string; address?: string; phone?: string; email?: string };

async function practice(): Promise<Practice> {
  const { data } = await db.from("settings").select("value").eq("key", "practice").maybeSingle();
  return (data?.value ?? {}) as Practice;
}

const asDate = (s: string) => new Date(`${s.slice(0, 10)}T00:00:00Z`);
const longDate = (s: string) =>
  new Intl.DateTimeFormat("en-ZA", { timeZone: "UTC", weekday: "long", day: "numeric", month: "long" }).format(asDate(s));
const shortDate = (s: string) =>
  new Intl.DateTimeFormat("en-ZA", { timeZone: "UTC", day: "numeric", month: "short", year: "numeric" }).format(asDate(s));
const money = (c: number) => `R ${(c / 100).toFixed(2).replace(/\B(?=(\d{3})+(?!\d))/g, " ")}`;

async function send(mail: {
  to: string;
  subject: string;
  text: string;
  reply_to?: string;
  attachments?: { filename: string; content: string }[];
}) {
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${Deno.env.get("RESEND_API_KEY")}`, "Content-Type": "application/json" },
    body: JSON.stringify({ from: Deno.env.get("EMAIL_FROM"), ...mail, to: [mail.to] }),
  });
  if (!res.ok) throw new Error(`Email provider error: ${await res.text()}`);
}

async function isAdmin(req: Request): Promise<boolean> {
  const token = req.headers.get("Authorization")?.replace(/^Bearer /, "");
  if (!token) return false;
  const { data } = await db.auth.getUser(token);
  if (!data.user) return false;
  const { data: row } = await db.from("admins").select("user_id").eq("user_id", data.user.id).maybeSingle();
  return !!row;
}

async function bookingConfirmation(body: { appointment_id?: number; token?: string }) {
  const { data: a } = await db
    .from("appointments")
    .select("id, start_at, end_at, confirmation_sent_at, client_notes, client:clients(first_name, last_name, email, phone), type:session_types(name)")
    .eq("id", body.appointment_id ?? 0)
    .eq("confirmation_token", body.token ?? "00000000-0000-0000-0000-000000000000")
    .maybeSingle();
  if (!a) return json({ sent: false, error: "Not found" }, 404);
  if (a.confirmation_sent_at) return json({ sent: true });

  // deno-lint-ignore no-explicit-any
  const client = a.client as any;
  // deno-lint-ignore no-explicit-any
  const session = ((a.type as any)?.name as string) ?? "session";
  const p = await practice();
  const when = `${longDate(a.start_at)} at ${a.start_at.slice(11, 16)}`;
  const contact = [p.phone && `on ${p.phone}`, p.email && `at ${p.email}`].filter(Boolean).join(" or ");

  await send({
    to: client.email,
    reply_to: p.email || undefined,
    subject: `Booking confirmed: ${session}, ${when}`,
    text: [
      `Hi ${client.first_name},`,
      "",
      `Your ${session.toLowerCase()} with ${p.practitioner || p.name} is booked for ${when}.`,
      ...(p.address ? ["", `Where: ${p.address.replace(/\n/g, ", ")}`] : []),
      "",
      `If you need to change or cancel, please contact us${contact ? ` ${contact}` : ""}.`,
      "",
      p.name ?? "",
    ].join("\n"),
  });
  if (p.email) {
    await send({
      to: p.email,
      subject: `New online booking: ${client.first_name} ${client.last_name}, ${when}`,
      text: `${client.first_name} ${client.last_name} booked a ${session} for ${when}.\nEmail: ${client.email}\nPhone: ${client.phone}${
        a.client_notes ? `\n\nNotes: ${a.client_notes}` : ""
      }`,
    }).catch(() => {});
  }
  await db.from("appointments").update({ confirmation_sent_at: new Date().toISOString() }).eq("id", a.id);
  return json({ sent: true });
}

async function invoiceEmail(req: Request, body: { invoice_id?: number; to?: string; pdf_base64?: string }) {
  if (!(await isAdmin(req))) return json({ sent: false, error: "Not allowed" }, 403);
  const { data: inv } = await db
    .from("invoice_overview")
    .select("*")
    .eq("id", body.invoice_id ?? 0)
    .maybeSingle();
  if (!inv || inv.status !== "issued") return json({ sent: false, error: "Only issued invoices can be emailed." }, 400);
  if (!body.to || !body.pdf_base64) return json({ sent: false, error: "Missing recipient or PDF." }, 400);

  const p = await practice();
  const balance = inv.total_cents - inv.paid_cents;
  await send({
    to: body.to,
    reply_to: p.email || undefined,
    subject: `Invoice ${inv.number} from ${p.name}`,
    text: [
      `Dear ${inv.first_name},`,
      "",
      `Please find attached invoice ${inv.number} for ${money(inv.total_cents)}.`,
      balance > 0
        ? `The balance of ${money(balance)} is due by ${shortDate(inv.due_date)}.`
        : "This invoice has been paid in full. Thank you.",
      "",
      "You can submit this invoice to your medical aid to claim back where your plan allows.",
      "",
      "Kind regards,",
      p.practitioner || p.name || "",
    ].join("\n"),
    attachments: [{ filename: `${inv.number}.pdf`, content: body.pdf_base64 }],
  });
  await db.from("invoices").update({ sent_at: new Date().toISOString() }).eq("id", inv.id);
  return json({ sent: true });
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "POST only" }, 405);
  try {
    const body = await req.json();
    if (!Deno.env.get("RESEND_API_KEY") || !Deno.env.get("EMAIL_FROM")) {
      return json({ sent: false, error: "Email is not set up yet (RESEND_API_KEY / EMAIL_FROM secrets)." });
    }
    if (body.type === "booking") return await bookingConfirmation(body);
    if (body.type === "invoice") return await invoiceEmail(req, body);
    return json({ error: "Unknown type" }, 400);
  } catch (e) {
    console.error(e);
    return json({ sent: false, error: e instanceof Error ? e.message : "Email failed" }, 500);
  }
});
