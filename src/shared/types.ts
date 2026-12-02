export type UserRole = 'PATIENT' | 'DOCTOR' | 'STAFF' | 'ADMIN';

export type AppointmentStatus = 'Scheduled' | 'Completed' | 'Cancelled';

export interface UserAccount {
  id: string;
  username: string;
  email: string;
  role: UserRole;
  name: string;
  docCode?: string | null;
  pid?: string | null;
  spec?: string | null;
  exp?: string | null;
  fee?: number;
  active: boolean;
}

export interface PatientRecord {
  pid: string;
  userId?: string | null;
  name: string;
  dob: string;
  age: number;
  gender: string;
  bloodGroup: string;
  phone: string;
  email: string;
  emergencyContact: string;
  address: string;
  medicalHistory: string;
  registeredOn: string;
}

export interface AppointmentRecord {
  id: string;
  pid: string;
  patientName: string;
  docCode: string;
  doctorName: string;
  spec: string;
  date: string;
  slot: string;
  visitType: string;
  reason: string;
  notes: string;
  status: AppointmentStatus;
}

export interface MedicineItem {
  name: string;
  dose: string;
  frequency: string;
  duration: string;
}

export interface PrescriptionRecord {
  id: string;
  appointmentId: string;
  pid: string;
  patientName: string;
  docCode: string;
  doctorName: string;
  diagnosis: string;
  meds: MedicineItem[];
  note: string;
  date: string;
}

export interface InvoiceLineItem {
  description: string;
  category: string;
  amount: number;
}

export interface InvoiceRecord {
  id: string;
  appointmentId: string | null;
  pid: string;
  patientName: string;
  items: InvoiceLineItem[];
  total: number;
  paid: boolean;
  paymentMethod: string | null;
  receiptNo: string | null;
  date: string;
  paidAt: string | null;
}

export interface AuditLogEntry {
  id: string;
  ts: string;
  role: string;
  who: string;
  action: string;
  details: string;
}

export interface PublicSummary {
  doctors: UserAccount[];
  departments: { name: string; desc: string }[];
  slots: string[];
  stats: {
    registeredPatients: number;
    specialistsCount: number;
    dailySlotsCount: number;
  };
  adminClaimed: boolean;
  supabaseSchemaMissing?: boolean;
  supabaseErrorHint?: string;
}

export interface PortalBootstrapData {
  user: UserAccount;
  patient: PatientRecord | null;
  doctors: UserAccount[];
  patients: PatientRecord[];
  appointments: AppointmentRecord[];
  prescriptions: PrescriptionRecord[];
  invoices: InvoiceRecord[];
  users: UserAccount[];
  auditLogs: AuditLogEntry[];
}

export interface RegistrationPayload {
  name: string;
  dob: string;
  gender: string;
  bloodGroup: string;
  phone: string;
  email: string;
  emergencyContact?: string;
  address?: string;
  medicalHistory?: string;
  password?: string;
  consent: boolean;
}

export const CLINIC_SLOTS: string[] = [
  '09:00 AM',
  '09:30 AM',
  '10:00 AM',
  '10:30 AM',
  '11:00 AM',
  '11:30 AM',
  '02:00 PM',
  '02:30 PM',
  '03:00 PM',
  '03:30 PM',
  '04:00 PM',
  '04:30 PM',
];

export const DEPARTMENTS: { name: string; desc: string }[] = [
  {
    name: 'Cardiology',
    desc: 'Non-invasive cardiac imaging, interventional procedures, and preventive heart clinics.',
  },
  {
    name: 'Neurology',
    desc: 'Migraine care, neuro-electrophysiology, and stroke rehabilitation.',
  },
  {
    name: 'Orthopedics',
    desc: 'Arthroscopy, sports injury recovery, and spine rehabilitation.',
  },
];

export const BLOOD_GROUPS = ['O+', 'O-', 'A+', 'A-', 'B+', 'B-', 'AB+', 'AB-'];
export const GENDERS = ['Female', 'Male', 'Non-binary', 'Prefer not to say'];
export const VISIT_TYPES = [
  'In-person consultation',
  'Follow-up review',
  'Video telehealth',
];

export function formatCurrency(amount: number): string {
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 0,
  }).format(amount);
}

export function isoDateOffset(daysOffset = 0): string {
  const d = new Date();
  d.setDate(d.getDate() + daysOffset);
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function computeAgeFromDob(dob: string, refDate = new Date()): number | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dob)) return null;
  const parsed = new Date(`${dob}T00:00:00`);
  if (Number.isNaN(parsed.getTime()) || parsed > refDate) return null;
  let age = refDate.getFullYear() - parsed.getFullYear();
  const monthDiff = refDate.getMonth() - parsed.getMonth();
  if (monthDiff < 0 || (monthDiff === 0 && refDate.getDate() < parsed.getDate())) {
    age--;
  }
  if (age < 0 || age > 130) return null;
  return age;
}

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

export function normalizePhone(phone: string): string {
  return phone.replace(/\D/g, '').slice(-10);
}

export function validateRegistrationInput(
  input: RegistrationPayload,
  requirePassword: boolean,
): { valid: boolean; errors: Record<string, string>; resolvedAge: number | null } {
  const errors: Record<string, string> = {};
  const name = (input.name || '').trim();
  if (name.length < 2 || name.length > 100) {
    errors.name = 'Enter your full legal name (2-100 characters).';
  }

  const age = computeAgeFromDob(input.dob || '');
  if (age === null) {
    errors.dob = 'Enter a valid date of birth.';
  }

  if (!GENDERS.includes(input.gender)) {
    errors.gender = 'Select a gender option.';
  }

  if (!BLOOD_GROUPS.includes(input.bloodGroup)) {
    errors.bloodGroup = 'Select a valid blood group.';
  }

  const digits = normalizePhone(input.phone || '');
  if (digits.length < 10) {
    errors.phone = 'Enter a valid 10-digit mobile number.';
  }

  const email = normalizeEmail(input.email || '');
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    errors.email = 'Enter a valid email address.';
  }

  if (requirePassword) {
    const pw = input.password || '';
    if (pw.length < 8) {
      errors.password = 'Password must be at least 8 characters.';
    }
  }

  if (!input.consent) {
    errors.consent = 'Please accept the electronic health record consent.';
  }

  return {
    valid: Object.keys(errors).length === 0,
    errors,
    resolvedAge: age,
  };
}
