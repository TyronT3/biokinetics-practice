import { supabase, must } from "./supabase";

export type PracticeSettings = {
  name: string;
  practitioner: string;
  qualification: string;
  practiceNumber: string;
  hpcsaNumber: string;
  vatNumber: string;
  address: string;
  phone: string;
  email: string;
  bankName: string;
  bankAccountName: string;
  bankAccountNumber: string;
  bankBranchCode: string;
  invoiceFooter: string;
};

export type BookingSettings = {
  /** Minutes between possible start times. */
  slotIntervalMin: number;
  /** Gap kept free before and after each appointment. */
  bufferMin: number;
  /** Clients cannot book closer to now than this. */
  minNoticeHours: number;
  /** Clients cannot book further ahead than this. */
  maxDaysAhead: number;
  /** Shown on the public booking page. */
  intro: string;
};

export type InvoiceSettings = {
  prefix: string;
  nextNumber: number;
  paymentTermsDays: number;
  /** Price lines at the client's medical scheme rate when one is on file. */
  useSchemeRates: boolean;
};

export type Settings = {
  practice: PracticeSettings;
  booking: BookingSettings;
  invoice: InvoiceSettings;
};

export const DEFAULT_SETTINGS: Settings = {
  practice: {
    name: "My Biokinetics Practice",
    practitioner: "",
    qualification: "Biokineticist",
    practiceNumber: "",
    hpcsaNumber: "",
    vatNumber: "",
    address: "",
    phone: "",
    email: "",
    bankName: "",
    bankAccountName: "",
    bankAccountNumber: "",
    bankBranchCode: "",
    invoiceFooter: "Please use the invoice number as your payment reference.",
  },
  booking: {
    slotIntervalMin: 30,
    bufferMin: 0,
    minNoticeHours: 12,
    maxDaysAhead: 60,
    intro: "Choose a session type, then pick an open time that suits you.",
  },
  invoice: {
    prefix: "INV-",
    nextNumber: 1,
    paymentTermsDays: 30,
    useSchemeRates: false,
  },
};

export async function loadSettings(): Promise<Settings> {
  const rows = must(await supabase.from("settings").select("key, value")) as { key: string; value: object }[];
  const stored = Object.fromEntries(rows.map((r) => [r.key, r.value])) as Partial<Settings>;
  return {
    practice: { ...DEFAULT_SETTINGS.practice, ...stored.practice },
    booking: { ...DEFAULT_SETTINGS.booking, ...stored.booking },
    invoice: { ...DEFAULT_SETTINGS.invoice, ...stored.invoice },
  };
}

export async function saveSettings<K extends keyof Settings>(key: K, value: Settings[K]) {
  must(await supabase.from("settings").upsert({ key, value }));
}
