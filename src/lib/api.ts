import type {
  AppointmentRecord,
  InvoiceLineItem,
  InvoiceRecord,
  MedicineItem,
  PatientRecord,
  PortalBootstrapData,
  PrescriptionRecord,
  PublicSummary,
  RegistrationPayload,
  UserAccount,
  UserRole,
} from '../shared/types.ts';

const API_BASE = (import.meta.env.VITE_API_BASE_URL || '').replace(/\/+$/, '');

async function requestJson<T>(
  url: string,
  options: RequestInit = {},
  token?: string | null,
): Promise<T> {
  const headers = new Headers(options.headers);
  if (options.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }

  const targetUrl = url.startsWith('/api') && API_BASE ? `${API_BASE}${url}` : url;

  const res = await fetch(targetUrl, {
    ...options,
    headers,
  });

  const contentType = res.headers.get('content-type') || '';
  const data = contentType.includes('application/json')
    ? await res.json().catch(() => ({}))
    : {};

  if (!res.ok) {
    let errMsg =
      (data as { error?: string; errorMessage?: string }).error ||
      (data as { errorMessage?: string }).errorMessage ||
      `Request failed (${res.status})`;

    if (res.status === 404 && !contentType.includes('application/json')) {
      errMsg =
        'Backend API (/api) was not found on this static deployment (404). Deploy the full repository to Netlify (with netlify.toml & Netlify Functions) and add your SUPABASE_* environment variables in Netlify, or use the live app URL.';
    }

    const err = new Error(errMsg) as Error & {
      status?: number;
      errors?: Record<string, string>;
    };
    err.status = res.status;
    err.errors = (data as { errors?: Record<string, string> }).errors;
    throw err;
  }
  return data as T;
}

export const api = {
  getPublicSummary: () => requestJson<PublicSummary>('/api/public/summary'),

  getSchemaSql: () => requestJson<{ sql: string }>('/api/supabase/schema-sql'),

  getAuthStatus: () => requestJson<{ adminClaimed: boolean }>('/api/auth/status'),

  registerPatient: (payload: RegistrationPayload) =>
    requestJson<{
      ok: boolean;
      token: string;
      user: UserAccount;
      patient: PatientRecord;
    }>('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  login: (identifier: string, password: string, role: UserRole) =>
    requestJson<{
      token: string;
      user: UserAccount;
      patient: PatientRecord | null;
    }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ identifier, password, role }),
    }),

  claimAdmin: (payload: { name: string; email: string; password: string }) =>
    requestJson<{ token: string; user: UserAccount }>('/api/auth/claim-admin', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  logout: (token: string) =>
    requestJson<{ ok: boolean }>('/api/auth/logout', { method: 'POST' }, token),

  getPortalBootstrap: (token: string) =>
    requestJson<PortalBootstrapData>('/api/portal/bootstrap', {}, token),

  updateProfile: (
    token: string,
    payload: {
      name?: string;
      phone?: string;
      bloodGroup?: string;
      emergencyContact?: string;
      address?: string;
      medicalHistory?: string;
    },
  ) =>
    requestJson<{ ok: boolean; patient: PatientRecord; user: UserAccount }>(
      '/api/profile',
      {
        method: 'PATCH',
        body: JSON.stringify(payload),
      },
      token,
    ),

  getAvailability: (token: string, docCode: string, date: string) =>
    requestJson<{ bookedSlots: string[] }>(
      `/api/appointments/availability?docCode=${encodeURIComponent(docCode)}&date=${encodeURIComponent(date)}`,
      {},
      token,
    ),

  bookAppointment: (
    token: string,
    payload: {
      pid?: string;
      docCode: string;
      date: string;
      slot: string;
      visitType: string;
      reason: string;
      notes?: string;
    },
  ) =>
    requestJson<{
      ok: boolean;
      appointment: AppointmentRecord;
      invoice: InvoiceRecord;
    }>(
      '/api/appointments',
      {
        method: 'POST',
        body: JSON.stringify(payload),
      },
      token,
    ),

  updateAppointmentStatus: (
    token: string,
    id: string,
    status: 'Cancelled' | 'Completed',
  ) =>
    requestJson<{ ok: boolean }>(
      `/api/appointments/${encodeURIComponent(id)}/status`,
      {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      },
      token,
    ),

  issuePrescription: (
    token: string,
    payload: {
      appointmentId: string;
      diagnosis: string;
      meds: MedicineItem[];
      note: string;
    },
  ) =>
    requestJson<{ ok: boolean; rx: PrescriptionRecord }>(
      '/api/prescriptions',
      {
        method: 'POST',
        body: JSON.stringify(payload),
      },
      token,
    ),

  registerPatientStaff: (token: string, payload: RegistrationPayload) =>
    requestJson<{ ok: boolean; patient: PatientRecord }>(
      '/api/patients',
      {
        method: 'POST',
        body: JSON.stringify(payload),
      },
      token,
    ),

  createInvoice: (
    token: string,
    payload: { pid: string; items: InvoiceLineItem[] },
  ) =>
    requestJson<{ ok: boolean; invoice: InvoiceRecord }>(
      '/api/invoices',
      {
        method: 'POST',
        body: JSON.stringify(payload),
      },
      token,
    ),

  payInvoice: (token: string, invoiceId: string, method: string) =>
    requestJson<{ ok: boolean; receiptNo: string }>(
      `/api/invoices/${encodeURIComponent(invoiceId)}/pay`,
      {
        method: 'POST',
        body: JSON.stringify({ method }),
      },
      token,
    ),

  createStaffOrDoctor: (
    token: string,
    payload: {
      role: 'DOCTOR' | 'STAFF' | 'ADMIN';
      name: string;
      email: string;
      password: string;
      spec?: string;
      exp?: string;
      fee?: number;
    },
  ) =>
    requestJson<{ ok: boolean; user: UserAccount }>(
      '/api/admin/users',
      {
        method: 'POST',
        body: JSON.stringify(payload),
      },
      token,
    ),

  toggleUserActive: (token: string, userId: string) =>
    requestJson<{ ok: boolean }>(
      `/api/admin/users/${encodeURIComponent(userId)}/toggle`,
      {
        method: 'PATCH',
      },
      token,
    ),
};
