-- Vitalis Health: Supabase PostgreSQL Schema & Row-Level Security
-- Run this script in your Supabase SQL Editor when connecting your Supabase project.

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- 1. User Profiles & Role Directory (linked to Supabase Auth users.id or custom UUID)
CREATE TABLE IF NOT EXISTS public.vitalis_users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  auth_uid UUID UNIQUE REFERENCES auth.users(id) ON DELETE CASCADE,
  username TEXT NOT NULL UNIQUE,
  email TEXT NOT NULL UNIQUE,
  role TEXT NOT NULL CHECK (role IN ('PATIENT', 'DOCTOR', 'STAFF', 'ADMIN')),
  name TEXT NOT NULL,
  doc_code TEXT UNIQUE,
  pid TEXT UNIQUE,
  spec TEXT,
  exp TEXT,
  fee INTEGER DEFAULT 0,
  active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 2. Patient Medical Records & Contact Details
CREATE TABLE IF NOT EXISTS public.vitalis_patients (
  pid TEXT PRIMARY KEY,
  user_id UUID REFERENCES public.vitalis_users(id) ON DELETE SET NULL,
  name TEXT NOT NULL,
  dob TEXT NOT NULL,
  age INTEGER NOT NULL CHECK (age >= 0 AND age <= 130),
  gender TEXT NOT NULL,
  blood_group TEXT NOT NULL,
  phone TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  emergency_contact TEXT DEFAULT '',
  address TEXT DEFAULT '',
  medical_history TEXT NOT NULL DEFAULT 'None reported.',
  registered_on TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 3. Conflict-Free Appointments
CREATE TABLE IF NOT EXISTS public.vitalis_appointments (
  id TEXT PRIMARY KEY,
  pid TEXT NOT NULL REFERENCES public.vitalis_patients(pid) ON DELETE CASCADE,
  patient_name TEXT NOT NULL,
  doc_code TEXT NOT NULL,
  doctor_name TEXT NOT NULL,
  spec TEXT NOT NULL,
  appointment_date TEXT NOT NULL,
  slot TEXT NOT NULL,
  visit_type TEXT NOT NULL DEFAULT 'In-person consultation',
  reason TEXT NOT NULL,
  notes TEXT DEFAULT '',
  status TEXT NOT NULL CHECK (status IN ('Scheduled', 'Completed', 'Cancelled')) DEFAULT 'Scheduled',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Prevent double-booking a doctor at the same date and slot while Scheduled
CREATE UNIQUE INDEX IF NOT EXISTS idx_unique_scheduled_slot
  ON public.vitalis_appointments (doc_code, appointment_date, slot)
  WHERE status = 'Scheduled';

-- 4. Digital Prescriptions
CREATE TABLE IF NOT EXISTS public.vitalis_prescriptions (
  id TEXT PRIMARY KEY,
  appointment_id TEXT NOT NULL REFERENCES public.vitalis_appointments(id) ON DELETE CASCADE,
  pid TEXT NOT NULL REFERENCES public.vitalis_patients(pid) ON DELETE CASCADE,
  patient_name TEXT NOT NULL,
  doc_code TEXT NOT NULL,
  doctor_name TEXT NOT NULL,
  diagnosis TEXT NOT NULL,
  meds JSONB NOT NULL DEFAULT '[]'::jsonb,
  note TEXT NOT NULL DEFAULT '',
  rx_date TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 5. Itemised Clinical Invoices & Receipts
CREATE TABLE IF NOT EXISTS public.vitalis_invoices (
  id TEXT PRIMARY KEY,
  appointment_id TEXT REFERENCES public.vitalis_appointments(id) ON DELETE SET NULL,
  pid TEXT NOT NULL REFERENCES public.vitalis_patients(pid) ON DELETE CASCADE,
  patient_name TEXT NOT NULL,
  items JSONB NOT NULL DEFAULT '[]'::jsonb,
  total INTEGER NOT NULL CHECK (total >= 0),
  paid BOOLEAN NOT NULL DEFAULT FALSE,
  payment_method TEXT,
  receipt_no TEXT,
  invoice_date TEXT NOT NULL,
  paid_at TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 6. Audit Trail
CREATE TABLE IF NOT EXISTS public.vitalis_audit_logs (
  id TEXT PRIMARY KEY,
  ts TEXT NOT NULL,
  actor_role TEXT NOT NULL,
  actor_name TEXT NOT NULL,
  action TEXT NOT NULL,
  details TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Seed Specialists (safe idempotent insert)
INSERT INTO public.vitalis_users (id, username, email, role, name, doc_code, spec, exp, fee, active)
VALUES
  ('00000000-0000-0000-0000-000000000101', 'dr.sharma@vitalis.org', 'dr.sharma@vitalis.org', 'DOCTOR', 'Dr. Ananya Sharma, MD', 'DOC-101', 'Cardiology', '14 years', 800, TRUE),
  ('00000000-0000-0000-0000-000000000102', 'dr.menon@vitalis.org', 'dr.menon@vitalis.org', 'DOCTOR', 'Dr. Rohan Menon, MS', 'DOC-102', 'Neurology', '11 years', 950, TRUE),
  ('00000000-0000-0000-0000-000000000103', 'dr.kapoor@vitalis.org', 'dr.kapoor@vitalis.org', 'DOCTOR', 'Dr. Meera Kapoor, DNB', 'DOC-103', 'Orthopedics', '9 years', 700, TRUE)
ON CONFLICT (username) DO NOTHING;

-- Enable Row-Level Security (RLS)
ALTER TABLE public.vitalis_users ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.vitalis_patients ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.vitalis_appointments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.vitalis_prescriptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.vitalis_invoices ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.vitalis_audit_logs ENABLE ROW LEVEL SECURITY;

-- Policies for authenticated users via Supabase Auth
CREATE POLICY "Public read active doctors directory"
  ON public.vitalis_users FOR SELECT
  USING (role = 'DOCTOR' AND active = TRUE);

CREATE POLICY "Users read own profile"
  ON public.vitalis_users FOR SELECT
  USING (auth.uid() = auth_uid);

CREATE POLICY "Patients read own record"
  ON public.vitalis_patients FOR SELECT
  USING (
    EXISTS (
      SELECT 1 FROM public.vitalis_users u
      WHERE u.auth_uid = auth.uid() AND (u.pid = vitalis_patients.pid OR u.role IN ('DOCTOR', 'STAFF', 'ADMIN'))
    )
  );

CREATE POLICY "Patients update own record"
  ON public.vitalis_patients FOR UPDATE
  USING (
    EXISTS (
      SELECT 1 FROM public.vitalis_users u
      WHERE u.auth_uid = auth.uid() AND u.pid = vitalis_patients.pid
    )
  );

CREATE POLICY "Authenticated read own or clinical appointments"
  ON public.vitalis_appointments FOR SELECT
  USING (
    EXISTS (
      SELECT 1 FROM public.vitalis_users u
      WHERE u.auth_uid = auth.uid() AND (
        u.pid = vitalis_appointments.pid
        OR u.doc_code = vitalis_appointments.doc_code
        OR u.role IN ('STAFF', 'ADMIN')
      )
    )
  );
