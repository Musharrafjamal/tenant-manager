export type Room = {
  id: string;
  name: string;
  kind: "room" | "shop";
  floor: number | null;
  position: number | null;
  note: string | null;
  archived: boolean;
  created_at: string;
};

export type Tenant = {
  id: string;
  name: string;
  phone: string | null;
  move_in_date: string;
  move_out_date: string | null;
  monthly_rent: number;
  advance_amount: number;
  note: string | null;
  share_token: string;
  created_at: string;
  ledger_start?: string | null;
  deleted_at?: string | null;
};

export type Tenancy = {
  id: string;
  tenant_id: string;
  room_id: string;
  start_date: string;
  end_date: string | null;
};

export type Bill = {
  id: string;
  tenant_id: string;
  room_id: string | null;
  bill_month: string;
  previous_reading: number;
  current_reading: number;
  rate_per_unit: number;
  units: number;
  amount: number;
  photo_path: string | null;
  note: string | null;
  created_at: string;
  deleted_at?: string | null;
};

export type PaymentMethod = "cash" | "upi" | "bank" | "advance" | "other";

export type Payment = {
  id: string;
  tenant_id: string;
  amount: number;
  paid_on: string;
  method: PaymentMethod;
  note: string | null;
  created_at: string;
  deleted_at?: string | null;
};

export const METHOD_LABEL: Record<PaymentMethod, string> = {
  cash: "Cash",
  upi: "UPI",
  bank: "Bank transfer",
  advance: "From advance",
  other: "Other",
};

/** What the entry forms prefill: last payment method, last meter reading and rate. */
export type EntryHints = {
  lastMethod: string | null;
  /** One meter per room the tenant holds now, with its last reading. */
  meters: { roomId: string; roomName: string; lastReading: number | undefined }[];
  lastRate: number | undefined;
  lastBillMonth: string | null;
};

export type DocumentKind = "id_proof" | "agreement" | "other";

export type TenantDocument = {
  id: string;
  tenant_id: string;
  kind: DocumentKind;
  note: string | null;
  file_path: string;
  mime_type: string | null;
  size_bytes: number | null;
  created_at: string;
  deleted_at?: string | null;
};

export const DOC_KIND_LABEL: Record<DocumentKind, string> = {
  id_proof: "ID proof",
  agreement: "Agreement",
  other: "Other",
};

export type ExtraChargeKind = "past_dues" | "damage" | "cleaning" | "other";

export type ExtraCharge = {
  id: string;
  tenant_id: string;
  kind: ExtraChargeKind;
  amount: number;
  charged_on: string;
  note: string | null;
  created_at: string;
  deleted_at?: string | null;
};

export type Settlement = {
  id: string;
  tenant_id: string;
  settled_on: string;
  dues: number;
  advance_held: number;
  advance_used: number;
  refund_amount: number;
  collect_amount: number;
  payment_id: string | null;
  refund_paid_on: string | null;
  refund_method: string | null;
  note: string | null;
  created_at: string;
  deleted_at?: string | null;
};
