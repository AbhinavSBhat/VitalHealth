import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import {
  CLINIC_SLOTS,
  DEPARTMENTS,
  computeAgeFromDob,
  isoDateOffset,
  normalizeEmail,
  normalizePhone,
  type AppointmentRecord,
  type AuditLogEntry,
  type InvoiceLineItem,
  type InvoiceRecord,
  type MedicineItem,
  type PatientRecord,
  type PortalBootstrapData,
  type PrescriptionRecord,
  type PublicSummary,
  type RegistrationPayload,
  type UserAccount,
  type UserRole,
} from '../shared/types.ts';
import { hashPassword, signSessionToken, verifyPassword, verifySessionToken } from './security.ts';

interface DbUserRow {
  id: string;
  auth_uid?: string | null;
  username: string;
  email: string;
  password_hash: string | null;
  role: UserRole;
  name: string;
  doc_code: string | null;
  pid: string | null;
  spec: string | null;
  exp: string | null;
  fee: number;
  active: number | boolean;
}

const supabaseUrl =
  process.env.SUPABASE_URL?.trim() ||
  process.env.VITE_SUPABASE_URL?.trim() ||
  process.env.NEXT_PUBLIC_SUPABASE_URL?.trim() ||
  '';
const supabaseServiceKey =
  process.env.SUPABASE_SERVICE_ROLE_KEY?.trim() ||
  process.env.SUPABASE_KEY?.trim() ||
  '';
const supabaseAnonKey =
  process.env.SUPABASE_ANON_KEY?.trim() ||
  process.env.VITE_SUPABASE_ANON_KEY?.trim() ||
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim() ||
  '';

export const isSupabaseConfigured = Boolean(supabaseUrl && (supabaseServiceKey || supabaseAnonKey));

let supabaseAdmin: SupabaseClient | null = null;

function getSupabaseAdmin(): SupabaseClient {
  if (!supabaseAdmin) {
    supabaseAdmin = createClient(supabaseUrl, supabaseServiceKey || supabaseAnonKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });
  }
  return supabaseAdmin;
}

function createSupabaseAuthClient(): SupabaseClient {
  return createClient(supabaseUrl, supabaseAnonKey || supabaseServiceKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
}

function isMissingTableError(err: { code?: string; message?: string } | null | undefined): boolean {
  if (!err) return false;
  const code = err.code || '';
  const msg = (err.message || '').toLowerCase();
  return (
    code === '42P01' ||
    code === 'PGRST205' ||
    msg.includes('could not find the table') ||
    msg.includes('does not exist')
  );
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

let sqliteDb: DatabaseSync | null = null;

async function getSqlite(): Promise<DatabaseSync> {
  if (sqliteDb) return sqliteDb;
  const { DatabaseSync: SqliteDb } = await import('node:sqlite');
  let dataDir = path.resolve(process.cwd(), 'data');
  try {
    if (!fs.existsSync(dataDir)) {
      fs.mkdirSync(dataDir, { recursive: true });
    }
  } catch {
    dataDir = path.join(os.tmpdir(), 'vitalis-data');
    if (!fs.existsSync(dataDir)) {
      fs.mkdirSync(dataDir, { recursive: true });
    }
  }
  const dbPath = path.join(dataDir, 'vitalis.db');
  const db = new SqliteDb(dbPath);
  db.exec('PRAGMA journal_mode = WAL;');
  db.exec('PRAGMA foreign_keys = ON;');

  db.exec(`
    CREATE TABLE IF NOT EXISTS vitalis_users (
      id TEXT PRIMARY KEY,
      username TEXT NOT NULL UNIQUE,
      email TEXT NOT NULL UNIQUE,
      password_hash TEXT,
      role TEXT NOT NULL CHECK (role IN ('PATIENT', 'DOCTOR', 'STAFF', 'ADMIN')),
      name TEXT NOT NULL,
      doc_code TEXT UNIQUE,
      pid TEXT UNIQUE,
      spec TEXT,
      exp TEXT,
      fee INTEGER NOT NULL DEFAULT 0,
      active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS vitalis_patients (
      pid TEXT PRIMARY KEY,
      user_id TEXT REFERENCES vitalis_users(id) ON DELETE SET NULL,
      name TEXT NOT NULL,
      dob TEXT NOT NULL,
      age INTEGER NOT NULL,
      gender TEXT NOT NULL,
      blood_group TEXT NOT NULL,
      phone TEXT NOT NULL,
      email TEXT NOT NULL UNIQUE,
      emergency_contact TEXT NOT NULL DEFAULT '',
      address TEXT NOT NULL DEFAULT '',
      medical_history TEXT NOT NULL DEFAULT 'None reported.',
      registered_on TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS vitalis_appointments (
      id TEXT PRIMARY KEY,
      pid TEXT NOT NULL REFERENCES vitalis_patients(pid) ON DELETE CASCADE,
      patient_name TEXT NOT NULL,
      doc_code TEXT NOT NULL,
      doctor_name TEXT NOT NULL,
      spec TEXT NOT NULL,
      appointment_date TEXT NOT NULL,
      slot TEXT NOT NULL,
      visit_type TEXT NOT NULL DEFAULT 'In-person consultation',
      reason TEXT NOT NULL,
      notes TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL CHECK (status IN ('Scheduled', 'Completed', 'Cancelled')) DEFAULT 'Scheduled',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE UNIQUE INDEX IF NOT EXISTS idx_unique_scheduled_slot
      ON vitalis_appointments (doc_code, appointment_date, slot)
      WHERE status = 'Scheduled';

    CREATE TABLE IF NOT EXISTS vitalis_prescriptions (
      id TEXT PRIMARY KEY,
      appointment_id TEXT NOT NULL REFERENCES vitalis_appointments(id) ON DELETE CASCADE,
      pid TEXT NOT NULL REFERENCES vitalis_patients(pid) ON DELETE CASCADE,
      patient_name TEXT NOT NULL,
      doc_code TEXT NOT NULL,
      doctor_name TEXT NOT NULL,
      diagnosis TEXT NOT NULL,
      meds_json TEXT NOT NULL,
      note TEXT NOT NULL DEFAULT '',
      rx_date TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS vitalis_invoices (
      id TEXT PRIMARY KEY,
      appointment_id TEXT REFERENCES vitalis_appointments(id) ON DELETE SET NULL,
      pid TEXT NOT NULL REFERENCES vitalis_patients(pid) ON DELETE CASCADE,
      patient_name TEXT NOT NULL,
      items_json TEXT NOT NULL,
      total INTEGER NOT NULL,
      paid INTEGER NOT NULL DEFAULT 0,
      payment_method TEXT,
      receipt_no TEXT,
      invoice_date TEXT NOT NULL,
      paid_at TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS vitalis_audit_logs (
      id TEXT PRIMARY KEY,
      ts TEXT NOT NULL,
      actor_role TEXT NOT NULL,
      actor_name TEXT NOT NULL,
      action TEXT NOT NULL,
      details TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);

  seedSqliteIfEmpty(db);
  sqliteDb = db;
  return db;
}

function seedSqliteIfEmpty(db: DatabaseSync): void {
  const row = db.prepare('SELECT COUNT(*) as cnt FROM vitalis_users WHERE role = ?').get('DOCTOR') as { cnt: number };
  if (row && row.cnt > 0) return;

  const insertUser = db.prepare(`
    INSERT OR IGNORE INTO vitalis_users (id, username, email, password_hash, role, name, doc_code, pid, spec, exp, fee, active)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  insertUser.run('U-D1', 'dr.sharma@vitalis.org', 'dr.sharma@vitalis.org', null, 'DOCTOR', 'Dr. Ananya Sharma, MD', 'DOC-101', null, 'Cardiology', '14 years', 800, 1);
  insertUser.run('U-D2', 'dr.menon@vitalis.org', 'dr.menon@vitalis.org', null, 'DOCTOR', 'Dr. Rohan Menon, MS', 'DOC-102', null, 'Neurology', '11 years', 950, 1);
  insertUser.run('U-D3', 'dr.kapoor@vitalis.org', 'dr.kapoor@vitalis.org', null, 'DOCTOR', 'Dr. Meera Kapoor, DNB', 'DOC-103', null, 'Orthopedics', '9 years', 700, 1);
  insertUser.run('U-S1', 'reception@vitalis.org', 'reception@vitalis.org', null, 'STAFF', 'Priya Nair', null, null, null, null, 0, 1);

  const insertPatient = db.prepare(`
    INSERT OR IGNORE INTO vitalis_patients (pid, user_id, name, dob, age, gender, blood_group, phone, email, emergency_contact, address, medical_history, registered_on)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  insertPatient.run(
    'PAT-2026-001',
    null,
    'Arjun Verma',
    '1988-04-12',
    38,
    'Male',
    'O+',
    '+91 98450 11223',
    'arjun.verma@gmail.com',
    'Kavita Verma (+91 98450 99881)',
    '12th Main, HAL 2nd Stage, Bengaluru',
    'Mild hypertension, lifestyle managed. No known drug allergies.',
    isoDateOffset(-12),
  );
  insertPatient.run(
    'PAT-2026-002',
    null,
    'Sneha Kulkarni',
    '1997-08-21',
    29,
    'Female',
    'A+',
    '+91 98450 44556',
    'sneha.kulkarni@gmail.com',
    'Ramesh Kulkarni (+91 98450 44500)',
    'Indiranagar 100ft Road, Bengaluru',
    'Seasonal allergic rhinitis. Penicillin sensitivity.',
    isoDateOffset(-5),
  );

  db.prepare(`
    INSERT OR IGNORE INTO vitalis_appointments (id, pid, patient_name, doc_code, doctor_name, spec, appointment_date, slot, visit_type, reason, notes, status)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    'APT-8801',
    'PAT-2026-001',
    'Arjun Verma',
    'DOC-101',
    'Dr. Ananya Sharma, MD',
    'Cardiology',
    isoDateOffset(0),
    '10:00 AM',
    'In-person consultation',
    'Routine cardiac evaluation and ECG review',
    'Morning fasting blood pressure check requested.',
    'Scheduled',
  );

  db.prepare(`
    INSERT OR IGNORE INTO vitalis_appointments (id, pid, patient_name, doc_code, doctor_name, spec, appointment_date, slot, visit_type, reason, notes, status)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    'APT-8802',
    'PAT-2026-002',
    'Sneha Kulkarni',
    'DOC-102',
    'Dr. Rohan Menon, MS',
    'Neurology',
    isoDateOffset(0),
    '11:00 AM',
    'In-person consultation',
    'Recurring migraine, visual aura assessment',
    '',
    'Completed',
  );

  db.prepare(`
    INSERT OR IGNORE INTO vitalis_prescriptions (id, appointment_id, pid, patient_name, doc_code, doctor_name, diagnosis, meds_json, note, rx_date)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    'RX-5001',
    'APT-8802',
    'PAT-2026-002',
    'Sneha Kulkarni',
    'DOC-102',
    'Dr. Rohan Menon, MS',
    'Episodic migraine',
    JSON.stringify([
      { name: 'Sumatriptan 50mg', dose: '1 tablet', frequency: 'At onset, as needed', duration: '10 days' },
      { name: 'Naproxen 250mg', dose: '1 tablet', frequency: 'Twice daily after meals', duration: '5 days' },
    ]),
    'Stay hydrated, limit screen glare, follow up in 2 weeks.',
    isoDateOffset(0),
  );

  db.prepare(`
    INSERT OR IGNORE INTO vitalis_invoices (id, appointment_id, pid, patient_name, items_json, total, paid, payment_method, receipt_no, invoice_date, paid_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    'INV-9001',
    'APT-8802',
    'PAT-2026-002',
    'Sneha Kulkarni',
    JSON.stringify([
      { description: 'Neurology consultation', category: 'Consultation', amount: 950 },
      { description: 'Pharmacy: Sumatriptan and Naproxen', category: 'Medicine', amount: 420 },
      { description: 'Digital neuro-screening panel', category: 'Lab', amount: 650 },
    ]),
    2020,
    0,
    null,
    null,
    isoDateOffset(0),
    null,
  );

  db.prepare(`
    INSERT OR IGNORE INTO vitalis_audit_logs (id, ts, actor_role, actor_name, action, details)
    VALUES (?, ?, ?, ?, ?, ?)
  `).run(
    'LOG-1',
    new Date().toLocaleString(),
    'SYSTEM',
    'Vitalis core',
    'SYSTEM_INITIALIZED',
    'Role isolation, patient registration, and conflict-free scheduling initialized.',
  );
}

function mapUserRow(row: DbUserRow): UserAccount {
  return {
    id: row.id,
    username: row.username,
    email: row.email,
    role: row.role,
    name: row.name,
    docCode: row.doc_code,
    pid: row.pid,
    spec: row.spec,
    exp: row.exp,
    fee: Number(row.fee || 0),
    active: Boolean(row.active),
  };
}

function makeShortId(prefix: string): string {
  const num = crypto.randomInt(1000, 9999);
  const rand = crypto.randomBytes(2).toString('hex').toUpperCase();
  return `${prefix}-${num}${rand}`;
}

export async function addAuditLog(role: string, who: string, action: string, details: string): Promise<void> {
  const entry = {
    id: `LOG-${Date.now()}-${crypto.randomInt(100, 999)}`,
    ts: new Date().toLocaleString(),
    actor_role: role,
    actor_name: who,
    action,
    details,
  };

  if (isSupabaseConfigured) {
    const sb = getSupabaseAdmin();
    await sb.from('vitalis_audit_logs').insert(entry);
    return;
  }

  const db = await getSqlite();
  db.prepare(`
    INSERT INTO vitalis_audit_logs (id, ts, actor_role, actor_name, action, details)
    VALUES (?, ?, ?, ?, ?, ?)
  `).run(entry.id, entry.ts, entry.actor_role, entry.actor_name, entry.action, entry.details);
}

export async function isAdminClaimed(): Promise<boolean> {
  if (process.env.ADMIN_BOOTSTRAP_PASSCODE?.trim()) {
    return true;
  }
  if (isSupabaseConfigured) {
    const sb = getSupabaseAdmin();
    const { data } = await sb
      .from('vitalis_users')
      .select('id')
      .eq('role', 'ADMIN')
      .limit(1);
    return Boolean(data && data.length > 0);
  }
  const db = await getSqlite();
  const row = db.prepare('SELECT id FROM vitalis_users WHERE role = ? LIMIT 1').get('ADMIN') as { id: string } | undefined;
  return Boolean(row);
}

async function seedSupabaseIfEmpty(sb: SupabaseClient): Promise<string | null> {
  const { error: userErr } = await sb.from('vitalis_users').upsert(
    [
      {
        id: '00000000-0000-0000-0000-000000000101',
        username: 'dr.sharma@vitalis.org',
        email: 'dr.sharma@vitalis.org',
        role: 'DOCTOR',
        name: 'Dr. Ananya Sharma, MD',
        doc_code: 'DOC-101',
        spec: 'Cardiology',
        exp: '14 years',
        fee: 800,
        active: true,
      },
      {
        id: '00000000-0000-0000-0000-000000000102',
        username: 'dr.menon@vitalis.org',
        email: 'dr.menon@vitalis.org',
        role: 'DOCTOR',
        name: 'Dr. Rohan Menon, MS',
        doc_code: 'DOC-102',
        spec: 'Neurology',
        exp: '11 years',
        fee: 950,
        active: true,
      },
      {
        id: '00000000-0000-0000-0000-000000000103',
        username: 'dr.kapoor@vitalis.org',
        email: 'dr.kapoor@vitalis.org',
        role: 'DOCTOR',
        name: 'Dr. Meera Kapoor, DNB',
        doc_code: 'DOC-103',
        spec: 'Orthopedics',
        exp: '9 years',
        fee: 700,
        active: true,
      },
    ],
    { onConflict: 'username', ignoreDuplicates: true },
  );
  if (userErr) {
    console.error('Supabase seed vitalis_users error:', userErr.code, userErr.message);
    return userErr.message;
  }

  const { error: patErr } = await sb.from('vitalis_patients').upsert(
    [
      {
        pid: 'PAT-2026-001',
        name: 'Arjun Verma',
        dob: '1988-04-12',
        age: 38,
        gender: 'Male',
        blood_group: 'O+',
        phone: '+91 98450 11223',
        email: 'arjun.verma@gmail.com',
        emergency_contact: 'Kavita Verma (+91 98450 99881)',
        address: '12th Main, HAL 2nd Stage, Bengaluru',
        medical_history: 'Mild hypertension, lifestyle managed. No known drug allergies.',
        registered_on: isoDateOffset(-12),
      },
      {
        pid: 'PAT-2026-002',
        name: 'Sneha Kulkarni',
        dob: '1997-08-21',
        age: 29,
        gender: 'Female',
        blood_group: 'A+',
        phone: '+91 98450 44556',
        email: 'sneha.kulkarni@gmail.com',
        emergency_contact: 'Ramesh Kulkarni (+91 98450 44500)',
        address: 'Indiranagar 100ft Road, Bengaluru',
        medical_history: 'Seasonal allergic rhinitis. Penicillin sensitivity.',
        registered_on: isoDateOffset(-5),
      },
    ],
    { onConflict: 'pid', ignoreDuplicates: true },
  );
  if (patErr) {
    console.error('Supabase seed vitalis_patients error:', patErr.code, patErr.message);
  }
  return null;
}

export async function getPublicSummary(): Promise<PublicSummary> {
  const adminClaimed = await isAdminClaimed();

  if (isSupabaseConfigured) {
    const sb = getSupabaseAdmin();
    let { data: docs, error: docsErr } = await sb
      .from('vitalis_users')
      .select('id, username, email, role, name, doc_code, pid, spec, exp, fee, active')
      .eq('role', 'DOCTOR')
      .eq('active', true);

    if (docsErr) {
      console.error('Supabase vitalis_users query error:', docsErr.code, docsErr.message);
    }

    if (isMissingTableError(docsErr)) {
      return {
        doctors: [],
        departments: DEPARTMENTS,
        slots: CLINIC_SLOTS,
        stats: {
          registeredPatients: 0,
          specialistsCount: 0,
          dailySlotsCount: CLINIC_SLOTS.length,
        },
        adminClaimed,
        supabaseSchemaMissing: true,
      };
    }

    if (docsErr) {
      return {
        doctors: [],
        departments: DEPARTMENTS,
        slots: CLINIC_SLOTS,
        stats: {
          registeredPatients: 0,
          specialistsCount: 0,
          dailySlotsCount: CLINIC_SLOTS.length,
        },
        adminClaimed,
        supabaseSchemaMissing: false,
        supabaseErrorHint: docsErr.message || 'Unable to query Supabase database.',
      };
    }

    if (!docs || docs.length === 0) {
      const seedErr = await seedSupabaseIfEmpty(sb);
      if (seedErr) {
        const isRls = seedErr.toLowerCase().includes('row-level security');
        const hint = isRls
          ? !supabaseServiceKey
            ? 'SUPABASE_SERVICE_ROLE_KEY is not set in Secrets. Add your Supabase service_role secret key from Project Settings → API.'
            : 'The key in SUPABASE_SERVICE_ROLE_KEY is restricted by Row-Level Security (it looks like an anon/publishable key). Replace it in Secrets with your Supabase service_role (secret) key from Project Settings → API.'
          : seedErr;
        return {
          doctors: [],
          departments: DEPARTMENTS,
          slots: CLINIC_SLOTS,
          stats: {
            registeredPatients: 0,
            specialistsCount: 0,
            dailySlotsCount: CLINIC_SLOTS.length,
          },
          adminClaimed,
          supabaseSchemaMissing: false,
          supabaseErrorHint: hint,
        };
      }
      const retry = await sb
        .from('vitalis_users')
        .select('id, username, email, role, name, doc_code, pid, spec, exp, fee, active')
        .eq('role', 'DOCTOR')
        .eq('active', true);
      docs = retry.data;
    }

    const { count: patientCount } = await sb
      .from('vitalis_patients')
      .select('pid', { count: 'exact', head: true });

    const doctors = (docs || []).map((d) => mapUserRow(d as DbUserRow));
    return {
      doctors,
      departments: DEPARTMENTS,
      slots: CLINIC_SLOTS,
      stats: {
        registeredPatients: patientCount ?? 0,
        specialistsCount: doctors.length,
        dailySlotsCount: CLINIC_SLOTS.length,
      },
      adminClaimed,
      supabaseSchemaMissing: false,
    };
  }

  const db = await getSqlite();
  const docs = db
    .prepare('SELECT id, username, email, role, name, doc_code, pid, spec, exp, fee, active FROM vitalis_users WHERE role = ? AND active = 1')
    .all('DOCTOR') as unknown as DbUserRow[];
  const cntRow = db.prepare('SELECT COUNT(*) as cnt FROM vitalis_patients').get() as { cnt: number };

  const doctors = docs.map(mapUserRow);
  return {
    doctors,
    departments: DEPARTMENTS,
    slots: CLINIC_SLOTS,
    stats: {
      registeredPatients: cntRow?.cnt ?? 0,
      specialistsCount: doctors.length,
      dailySlotsCount: CLINIC_SLOTS.length,
    },
    adminClaimed,
  };
}

export async function findUserById(userId: string): Promise<UserAccount | null> {
  if (userId === 'U-ENV-ADMIN') {
    return {
      id: 'U-ENV-ADMIN',
      username: 'admin',
      email: 'admin@vitalis.org',
      role: 'ADMIN',
      name: 'System Administrator',
      active: true,
    };
  }

  if (isSupabaseConfigured) {
    if (!UUID_RE.test(userId)) return null;
    const sb = getSupabaseAdmin();
    const { data: byId } = await sb
      .from('vitalis_users')
      .select('id, auth_uid, username, email, role, name, doc_code, pid, spec, exp, fee, active')
      .eq('id', userId)
      .maybeSingle();
    if (byId) return mapUserRow(byId as DbUserRow);
    const { data: byAuth } = await sb
      .from('vitalis_users')
      .select('id, auth_uid, username, email, role, name, doc_code, pid, spec, exp, fee, active')
      .eq('auth_uid', userId)
      .maybeSingle();
    return byAuth ? mapUserRow(byAuth as DbUserRow) : null;
  }
  const db = await getSqlite();
  const row = db
    .prepare('SELECT id, username, email, role, name, doc_code, pid, spec, exp, fee, active FROM vitalis_users WHERE id = ?')
    .get(userId) as unknown as DbUserRow | undefined;
  return row ? mapUserRow(row) : null;
}

export async function verifyBearerToken(token: string): Promise<UserAccount | null> {
  if (!token) return null;

  if (isSupabaseConfigured) {
    const sbAuth = createSupabaseAuthClient();
    const { data, error } = await sbAuth.auth.getUser(token);
    if (!error && data.user) {
      const sb = getSupabaseAdmin();
      const { data: userRow } = await sb
        .from('vitalis_users')
        .select('id, auth_uid, username, email, role, name, doc_code, pid, spec, exp, fee, active')
        .eq('auth_uid', data.user.id)
        .maybeSingle();
      if (userRow && userRow.active) {
        return mapUserRow(userRow as DbUserRow);
      }
    }
  }

  const payload = verifySessionToken(token);
  if (!payload) return null;
  const user = await findUserById(payload.userId);
  if (!user || !user.active) return null;
  return user;
}

export async function getPatientByPid(pid: string): Promise<PatientRecord | null> {
  if (isSupabaseConfigured) {
    const sb = getSupabaseAdmin();
    const { data } = await sb.from('vitalis_patients').select('*').eq('pid', pid).maybeSingle();
    if (!data) return null;
    return {
      pid: data.pid,
      userId: data.user_id,
      name: data.name,
      dob: data.dob,
      age: data.age,
      gender: data.gender,
      bloodGroup: data.blood_group,
      phone: data.phone,
      email: data.email,
      emergencyContact: data.emergency_contact || '',
      address: data.address || '',
      medicalHistory: data.medical_history || 'None reported.',
      registeredOn: data.registered_on,
    };
  }
  const db = await getSqlite();
  const row = db.prepare('SELECT * FROM vitalis_patients WHERE pid = ?').get(pid) as Record<string, unknown> | undefined;
  if (!row) return null;
  return {
    pid: String(row.pid),
    userId: row.user_id ? String(row.user_id) : null,
    name: String(row.name),
    dob: String(row.dob),
    age: Number(row.age),
    gender: String(row.gender),
    bloodGroup: String(row.blood_group),
    phone: String(row.phone),
    email: String(row.email),
    emergencyContact: String(row.emergency_contact || ''),
    address: String(row.address || ''),
    medicalHistory: String(row.medical_history || 'None reported.'),
    registeredOn: String(row.registered_on),
  };
}

async function generateNextPid(): Promise<string> {
  if (isSupabaseConfigured) {
    const sb = getSupabaseAdmin();
    const { data } = await sb.from('vitalis_patients').select('pid');
    let maxNum = 0;
    for (const row of data || []) {
      const m = /-(\d+)$/.exec(String(row.pid));
      if (m) maxNum = Math.max(maxNum, Number(m[1]));
    }
    return `PAT-2026-${String(maxNum + 1).padStart(3, '0')}`;
  }
  const db = await getSqlite();
  const rows = db.prepare('SELECT pid FROM vitalis_patients').all() as { pid: string }[];
  let maxNum = 0;
  for (const row of rows) {
    const m = /-(\d+)$/.exec(row.pid);
    if (m) maxNum = Math.max(maxNum, Number(m[1]));
  }
  return `PAT-2026-${String(maxNum + 1).padStart(3, '0')}`;
}

export async function registerPatientSelf(
  input: RegistrationPayload,
): Promise<{
  ok: boolean;
  errors?: Record<string, string>;
  errorMessage?: string;
  token?: string;
  user?: UserAccount;
  patient?: PatientRecord;
}> {
  const email = normalizeEmail(input.email || '');
  const phoneNorm = normalizePhone(input.phone || '');
  const age = computeAgeFromDob(input.dob || '') ?? 0;
  const pid = await generateNextPid();
  const registeredOn = isoDateOffset(0);
  const name = input.name.trim();
  const medicalHistory = (input.medicalHistory || '').trim() || 'None reported.';
  const emergencyContact = (input.emergencyContact || '').trim();
  const address = (input.address || '').trim();

  if (isSupabaseConfigured) {
    const sb = getSupabaseAdmin();
    const { data: existingPatient, error: patCheckErr } = await sb
      .from('vitalis_patients')
      .select('pid, email, phone')
      .eq('email', email)
      .maybeSingle();

    if (isMissingTableError(patCheckErr)) {
      return {
        ok: false,
        errorMessage: 'Supabase tables are not initialized yet. Run supabase/schema.sql in your Supabase SQL Editor first.',
      };
    }

    if (existingPatient) {
      return {
        ok: false,
        errors: { email: `An account with this email is already registered (${existingPatient.pid}).` },
        errorMessage: `Email already registered (${existingPatient.pid}).`,
      };
    }

    const { data: allPatients } = await sb.from('vitalis_patients').select('pid, phone');
    const phoneMatch = (allPatients || []).find((p) => normalizePhone(String(p.phone)) === phoneNorm);
    if (phoneMatch) {
      return {
        ok: false,
        errors: { phone: `This mobile number is already registered (${phoneMatch.pid}).` },
        errorMessage: `Mobile number already registered (${phoneMatch.pid}).`,
      };
    }

    const { data: existingUser } = await sb
      .from('vitalis_users')
      .select('id')
      .eq('email', email)
      .maybeSingle();
    if (existingUser) {
      return {
        ok: false,
        errors: { email: 'This email is already associated with an existing portal account.' },
        errorMessage: 'This email is already associated with an existing portal account.',
      };
    }

    const { data: authData, error: authErr } = await sb.auth.admin.createUser({
      email,
      password: input.password || '',
      email_confirm: true,
      user_metadata: { name, role: 'PATIENT', pid },
    });

    if (authErr || !authData.user) {
      return {
        ok: false,
        errorMessage: authErr?.message || 'Unable to create Supabase user account.',
      };
    }

    const userId = crypto.randomUUID();
    const { error: userInsertErr } = await sb.from('vitalis_users').insert({
      id: userId,
      auth_uid: authData.user.id,
      username: email,
      email,
      role: 'PATIENT',
      name,
      pid,
      active: true,
    });

    if (userInsertErr) {
      await sb.auth.admin.deleteUser(authData.user.id).catch(() => {});
      return { ok: false, errorMessage: userInsertErr.message };
    }

    const { error: patInsertErr } = await sb.from('vitalis_patients').insert({
      pid,
      user_id: userId,
      name,
      dob: input.dob,
      age,
      gender: input.gender,
      blood_group: input.bloodGroup,
      phone: input.phone.trim(),
      email,
      emergency_contact: emergencyContact,
      address,
      medical_history: medicalHistory,
      registered_on: registeredOn,
    });

    if (patInsertErr) {
      await sb.from('vitalis_users').delete().eq('id', userId);
      await sb.auth.admin.deleteUser(authData.user.id).catch(() => {});
      return { ok: false, errorMessage: patInsertErr.message };
    }

    let token = signSessionToken({ userId, role: 'PATIENT', email });
    if (input.password) {
      const sbAuth = createSupabaseAuthClient();
      const { data: signInData } = await sbAuth.auth.signInWithPassword({
        email,
        password: input.password,
      });
      if (signInData.session?.access_token) {
        token = signInData.session.access_token;
      }
    }

    await addAuditLog('PATIENT', name, 'PATIENT_SELF_REGISTERED', `Registered ${pid} via portal.`);

    const user: UserAccount = {
      id: userId,
      username: email,
      email,
      role: 'PATIENT',
      name,
      pid,
      active: true,
    };
    const patient: PatientRecord = {
      pid,
      userId,
      name,
      dob: input.dob,
      age,
      gender: input.gender,
      bloodGroup: input.bloodGroup,
      phone: input.phone.trim(),
      email,
      emergencyContact,
      address,
      medicalHistory,
      registeredOn,
    };
    return { ok: true, token, user, patient };
  }

  // Local SQLite mode
  const db = await getSqlite();
  const existingEmail = db.prepare('SELECT pid, name FROM vitalis_patients WHERE lower(email) = ?').get(email) as
    | { pid: string; name: string }
    | undefined;
  if (existingEmail) {
    return {
      ok: false,
      errors: { email: `An account with this email is already registered (${existingEmail.pid}).` },
      errorMessage: `Email already registered as ${existingEmail.pid} (${existingEmail.name}).`,
    };
  }

  const allPatients = db.prepare('SELECT pid, phone FROM vitalis_patients').all() as { pid: string; phone: string }[];
  const phoneDup = allPatients.find((p) => normalizePhone(p.phone) === phoneNorm);
  if (phoneDup) {
    return {
      ok: false,
      errors: { phone: `This mobile number is already registered (${phoneDup.pid}).` },
      errorMessage: `Mobile number already registered as ${phoneDup.pid}.`,
    };
  }

  const existingUser = db.prepare('SELECT id FROM vitalis_users WHERE lower(email) = ? OR lower(username) = ?').get(email, email);
  if (existingUser) {
    return {
      ok: false,
      errors: { email: 'This email is already associated with an existing Vitalis account.' },
      errorMessage: 'This email is already associated with an existing Vitalis account.',
    };
  }

  const userId = `U-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;
  const pwHash = hashPassword(input.password || '');

  db.prepare(`
    INSERT INTO vitalis_users (id, username, email, password_hash, role, name, pid, active)
    VALUES (?, ?, ?, ?, 'PATIENT', ?, ?, 1)
  `).run(userId, email, email, pwHash, name, pid);

  db.prepare(`
    INSERT INTO vitalis_patients (pid, user_id, name, dob, age, gender, blood_group, phone, email, emergency_contact, address, medical_history, registered_on)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    pid,
    userId,
    name,
    input.dob,
    age,
    input.gender,
    input.bloodGroup,
    input.phone.trim(),
    email,
    emergencyContact,
    address,
    medicalHistory,
    registeredOn,
  );

  await addAuditLog('PATIENT', name, 'PATIENT_SELF_REGISTERED', `Registered ${pid} with encrypted credentials.`);

  const user: UserAccount = {
    id: userId,
    username: email,
    email,
    role: 'PATIENT',
    name,
    pid,
    active: true,
  };
  const patient: PatientRecord = {
    pid,
    userId,
    name,
    dob: input.dob,
    age,
    gender: input.gender,
    bloodGroup: input.bloodGroup,
    phone: input.phone.trim(),
    email,
    emergencyContact,
    address,
    medicalHistory,
    registeredOn,
  };
  const token = signSessionToken({ userId, role: 'PATIENT', email });
  return { ok: true, token, user, patient };
}

export async function registerPatientByStaff(
  actor: UserAccount,
  input: RegistrationPayload,
): Promise<{
  ok: boolean;
  status: number;
  errors?: Record<string, string>;
  errorMessage?: string;
  patient?: PatientRecord;
}> {
  if (actor.role !== 'STAFF' && actor.role !== 'ADMIN') {
    return { ok: false, status: 403, errorMessage: 'Only front desk staff or administrators can register walk-in patients.' };
  }
  const res = await registerPatientSelf(input);
  if (!res.ok) {
    return { ok: false, status: 400, errors: res.errors, errorMessage: res.errorMessage };
  }
  await addAuditLog(actor.role, actor.name, 'STAFF_REGISTERED_PATIENT', `Registered ${res.patient?.pid} (${res.patient?.name}).`);
  return { ok: true, status: 201, patient: res.patient };
}

export async function claimInitialAdmin(input: {
  name: string;
  email: string;
  password: string;
}): Promise<{ ok: boolean; error?: string; token?: string; user?: UserAccount }> {
  const alreadyClaimed = await isAdminClaimed();
  if (alreadyClaimed) {
    return { ok: false, error: 'Administrator account has already been configured.' };
  }

  const email = normalizeEmail(input.email);
  const name = input.name.trim();
  if (name.length < 2 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || input.password.length < 8) {
    return { ok: false, error: 'Provide a valid name, email, and password (minimum 8 characters).' };
  }

  if (isSupabaseConfigured) {
    const sb = getSupabaseAdmin();
    const { data: authData, error: authErr } = await sb.auth.admin.createUser({
      email,
      password: input.password,
      email_confirm: true,
      user_metadata: { name, role: 'ADMIN' },
    });
    if (authErr || !authData.user) {
      return { ok: false, error: authErr?.message || 'Could not create admin user.' };
    }
    const userId = crypto.randomUUID();
    const { error: insErr } = await sb.from('vitalis_users').insert({
      id: userId,
      auth_uid: authData.user.id,
      username: email,
      email,
      role: 'ADMIN',
      name,
      active: true,
    });
    if (insErr) return { ok: false, error: insErr.message };

    let token = signSessionToken({ userId, role: 'ADMIN', email });
    const sbAuth = createSupabaseAuthClient();
    const { data: signInData } = await sbAuth.auth.signInWithPassword({ email, password: input.password });
    if (signInData.session?.access_token) token = signInData.session.access_token;
    await addAuditLog('ADMIN', name, 'ADMIN_CLAIMED', 'Initial administrator account claimed.');
    return {
      ok: true,
      token,
      user: { id: userId, username: email, email, role: 'ADMIN', name, active: true },
    };
  }

  const db = await getSqlite();
  const dup = db.prepare('SELECT id FROM vitalis_users WHERE lower(email) = ? OR lower(username) = ?').get(email, email);
  if (dup) {
    return { ok: false, error: 'That email is already registered.' };
  }
  const userId = `U-ADM-${crypto.randomUUID().slice(0, 6).toUpperCase()}`;
  const pwHash = hashPassword(input.password);
  db.prepare(`
    INSERT INTO vitalis_users (id, username, email, password_hash, role, name, active)
    VALUES (?, ?, ?, ?, 'ADMIN', ?, 1)
  `).run(userId, email, email, pwHash, name);

  await addAuditLog('ADMIN', name, 'ADMIN_CLAIMED', 'Initial administrator account claimed.');
  const token = signSessionToken({ userId, role: 'ADMIN', email });
  return {
    ok: true,
    token,
    user: { id: userId, username: email, email, role: 'ADMIN', name, active: true },
  };
}

export async function loginWithPassword(
  identifier: string,
  password: string,
  requestedRole: UserRole,
): Promise<{
  ok: boolean;
  status: number;
  error?: string;
  token?: string;
  user?: UserAccount;
  patient?: PatientRecord | null;
}> {
  const cleanId = identifier.trim().toLowerCase();

  // Check optional environment-configured admin bootstrap passcode
  const envAdminPass = process.env.ADMIN_BOOTSTRAP_PASSCODE?.trim();
  if (requestedRole === 'ADMIN' && envAdminPass && cleanId === 'admin' && password === envAdminPass) {
    const adminUser: UserAccount = {
      id: 'U-ENV-ADMIN',
      username: 'admin',
      email: 'admin@vitalis.org',
      role: 'ADMIN',
      name: 'System Administrator',
      active: true,
    };
    const token = signSessionToken({ userId: adminUser.id, role: 'ADMIN', email: adminUser.email });
    await addAuditLog('ADMIN', adminUser.name, 'LOGIN_SUCCESS', 'Signed in via configured admin passcode.');
    return { ok: true, status: 200, token, user: adminUser, patient: null };
  }

  if (isSupabaseConfigured) {
    const sb = getSupabaseAdmin();
    let { data: userRow, error: findErr } = await sb
      .from('vitalis_users')
      .select('id, auth_uid, username, email, role, name, doc_code, pid, spec, exp, fee, active')
      .ilike('email', cleanId)
      .limit(1)
      .maybeSingle();

    if (isMissingTableError(findErr)) {
      return {
        ok: false,
        status: 503,
        error: 'Supabase tables are not initialized yet. Run supabase/schema.sql in your Supabase SQL Editor first.',
      };
    }

    if (!userRow) {
      const byUsername = await sb
        .from('vitalis_users')
        .select('id, auth_uid, username, email, role, name, doc_code, pid, spec, exp, fee, active')
        .ilike('username', cleanId)
        .limit(1)
        .maybeSingle();
      userRow = byUsername.data;
    }

    if (!userRow) {
      await addAuditLog('ANON', cleanId.slice(0, 40) || 'Unknown', 'LOGIN_FAILED', `Unknown account: ${cleanId.slice(0, 40)}`);
      return { ok: false, status: 401, error: 'No account matches that email or portal ID.' };
    }
    if (!userRow.active) {
      await addAuditLog(userRow.role, userRow.name, 'LOGIN_BLOCKED', 'Suspended account attempted sign-in.');
      return { ok: false, status: 403, error: 'This account is suspended. Contact the administrator.' };
    }
    if (userRow.role !== requestedRole) {
      await addAuditLog(userRow.role, userRow.name, 'RBAC_BLOCKED', `${userRow.role} tried the ${requestedRole} portal.`);
      return { ok: false, status: 403, error: `These credentials belong to the ${userRow.role} portal, not ${requestedRole}.` };
    }

    const sbAuth = createSupabaseAuthClient();
    const { data: signInData, error: signInErr } = await sbAuth.auth.signInWithPassword({
      email: userRow.email,
      password,
    });

    if (signInErr || !signInData.session) {
      await addAuditLog(userRow.role, userRow.name, 'LOGIN_FAILED', 'Incorrect password.');
      return { ok: false, status: 401, error: 'Incorrect password.' };
    }

    const user = mapUserRow(userRow as DbUserRow);
    const patient = user.pid ? await getPatientByPid(user.pid) : null;
    await addAuditLog(user.role, user.name, 'LOGIN_SUCCESS', 'Signed in via Supabase Auth.');
    return {
      ok: true,
      status: 200,
      token: signInData.session.access_token,
      user,
      patient,
    };
  }

  // Local SQLite mode
  const db = await getSqlite();
  const row = db
    .prepare('SELECT * FROM vitalis_users WHERE lower(username) = ? OR lower(email) = ? LIMIT 1')
    .get(cleanId, cleanId) as unknown as DbUserRow | undefined;

  if (!row) {
    await addAuditLog('ANON', cleanId.slice(0, 40) || 'Unknown', 'LOGIN_FAILED', `Unknown account: ${cleanId.slice(0, 40)}`);
    return { ok: false, status: 401, error: 'No account matches that email or portal ID.' };
  }

  if (!row.active) {
    await addAuditLog(row.role, row.name, 'LOGIN_BLOCKED', 'Suspended account attempted sign-in.');
    return { ok: false, status: 403, error: 'This account is suspended. Contact the administrator.' };
  }

  if (!row.password_hash || !verifyPassword(password, row.password_hash)) {
    await addAuditLog(row.role, row.name, 'LOGIN_FAILED', 'Incorrect password.');
    return {
      ok: false,
      status: 401,
      error: row.password_hash
        ? 'Incorrect password.'
        : 'This directory account does not have a portal password yet. Ask an administrator to set credentials.',
    };
  }

  if (row.role !== requestedRole) {
    await addAuditLog(row.role, row.name, 'RBAC_BLOCKED', `${row.role} tried the ${requestedRole} portal.`);
    return { ok: false, status: 403, error: `These credentials belong to the ${row.role} portal, not ${requestedRole}.` };
  }

  const user = mapUserRow(row);
  const patient = user.pid ? await getPatientByPid(user.pid) : null;
  const token = signSessionToken({ userId: user.id, role: user.role, email: user.email });
  await addAuditLog(user.role, user.name, 'LOGIN_SUCCESS', 'Signed in securely.');
  return { ok: true, status: 200, token, user, patient };
}

export async function getPortalBootstrap(user: UserAccount): Promise<PortalBootstrapData> {
  if (isSupabaseConfigured) {
    const sb = getSupabaseAdmin();
    const { data: docsData } = await sb
      .from('vitalis_users')
      .select('id, username, email, role, name, doc_code, pid, spec, exp, fee, active')
      .eq('role', 'DOCTOR');
    const doctors = (docsData || []).map((d) => mapUserRow(d as DbUserRow));

    if (user.role === 'PATIENT') {
      const pid = user.pid || '';
      const [patient, { data: appts }, { data: rxs }, { data: invs }] = await Promise.all([
        pid ? getPatientByPid(pid) : Promise.resolve(null),
        sb.from('vitalis_appointments').select('*').eq('pid', pid).order('appointment_date', { ascending: false }),
        sb.from('vitalis_prescriptions').select('*').eq('pid', pid).order('created_at', { ascending: false }),
        sb.from('vitalis_invoices').select('*').eq('pid', pid).order('created_at', { ascending: false }),
      ]);
      return {
        user,
        patient,
        doctors,
        patients: patient ? [patient] : [],
        appointments: (appts || []).map(mapSupabaseAppt),
        prescriptions: (rxs || []).map(mapSupabaseRx),
        invoices: (invs || []).map(mapSupabaseInvoice),
        users: [],
        auditLogs: [],
      };
    }

    const [{ data: pats }, { data: appts }, { data: rxs }, { data: invs }, { data: allUsers }, { data: logs }] =
      await Promise.all([
        sb.from('vitalis_patients').select('*').order('created_at', { ascending: false }),
        user.role === 'DOCTOR' && user.docCode
          ? sb.from('vitalis_appointments').select('*').eq('doc_code', user.docCode).order('appointment_date', { ascending: true })
          : sb.from('vitalis_appointments').select('*').order('appointment_date', { ascending: false }),
        user.role === 'DOCTOR' && user.docCode
          ? sb.from('vitalis_prescriptions').select('*').eq('doc_code', user.docCode).order('created_at', { ascending: false })
          : sb.from('vitalis_prescriptions').select('*').order('created_at', { ascending: false }),
        sb.from('vitalis_invoices').select('*').order('created_at', { ascending: false }),
        user.role === 'ADMIN'
          ? sb.from('vitalis_users').select('id, username, email, role, name, doc_code, pid, spec, exp, fee, active')
          : Promise.resolve({ data: [] }),
        user.role === 'ADMIN'
          ? sb.from('vitalis_audit_logs').select('*').order('created_at', { ascending: false }).limit(100)
          : Promise.resolve({ data: [] }),
      ]);

    return {
      user,
      patient: null,
      doctors,
      patients: (pats || []).map(mapSupabasePatient),
      appointments: (appts || []).map(mapSupabaseAppt),
      prescriptions: (rxs || []).map(mapSupabaseRx),
      invoices: (invs || []).map(mapSupabaseInvoice),
      users: (allUsers || []).map((u) => mapUserRow(u as DbUserRow)),
      auditLogs: (logs || []).map(mapSupabaseLog),
    };
  }

  // Local SQLite mode
  const db = await getSqlite();
  const docsRows = db
    .prepare('SELECT id, username, email, role, name, doc_code, pid, spec, exp, fee, active FROM vitalis_users WHERE role = ?')
    .all('DOCTOR') as unknown as DbUserRow[];
  const doctors = docsRows.map(mapUserRow);

  if (user.role === 'PATIENT') {
    const pid = user.pid || '';
    const patient = pid ? await getPatientByPid(pid) : null;
    const appts = db
      .prepare('SELECT * FROM vitalis_appointments WHERE pid = ? ORDER BY appointment_date DESC, slot ASC')
      .all(pid) as Record<string, unknown>[];
    const rxs = db
      .prepare('SELECT * FROM vitalis_prescriptions WHERE pid = ? ORDER BY created_at DESC')
      .all(pid) as Record<string, unknown>[];
    const invs = db
      .prepare('SELECT * FROM vitalis_invoices WHERE pid = ? ORDER BY created_at DESC')
      .all(pid) as Record<string, unknown>[];

    return {
      user,
      patient,
      doctors,
      patients: patient ? [patient] : [],
      appointments: appts.map(mapSqliteAppt),
      prescriptions: rxs.map(mapSqliteRx),
      invoices: invs.map(mapSqliteInvoice),
      users: [],
      auditLogs: [],
    };
  }

  const pats = db.prepare('SELECT * FROM vitalis_patients ORDER BY created_at DESC').all() as Record<string, unknown>[];
  const appts =
    user.role === 'DOCTOR' && user.docCode
      ? (db
          .prepare('SELECT * FROM vitalis_appointments WHERE doc_code = ? ORDER BY appointment_date ASC, slot ASC')
          .all(user.docCode) as Record<string, unknown>[])
      : (db
          .prepare('SELECT * FROM vitalis_appointments ORDER BY appointment_date DESC, slot ASC')
          .all() as Record<string, unknown>[]);
  const rxs =
    user.role === 'DOCTOR' && user.docCode
      ? (db
          .prepare('SELECT * FROM vitalis_prescriptions WHERE doc_code = ? ORDER BY created_at DESC')
          .all(user.docCode) as Record<string, unknown>[])
      : (db
          .prepare('SELECT * FROM vitalis_prescriptions ORDER BY created_at DESC')
          .all() as Record<string, unknown>[]);
  const invs = db.prepare('SELECT * FROM vitalis_invoices ORDER BY created_at DESC').all() as Record<string, unknown>[];
  const usersRows =
    user.role === 'ADMIN'
      ? (db
          .prepare('SELECT id, username, email, role, name, doc_code, pid, spec, exp, fee, active FROM vitalis_users ORDER BY created_at DESC')
          .all() as unknown as DbUserRow[])
      : [];
  const logsRows =
    user.role === 'ADMIN'
      ? (db
          .prepare('SELECT * FROM vitalis_audit_logs ORDER BY rowid DESC LIMIT 100')
          .all() as Record<string, unknown>[])
      : [];

  return {
    user,
    patient: null,
    doctors,
    patients: pats.map(mapSqlitePatient),
    appointments: appts.map(mapSqliteAppt),
    prescriptions: rxs.map(mapSqliteRx),
    invoices: invs.map(mapSqliteInvoice),
    users: usersRows.map(mapUserRow),
    auditLogs: logsRows.map((l) => ({
      id: String(l.id),
      ts: String(l.ts),
      role: String(l.actor_role),
      who: String(l.actor_name),
      action: String(l.action),
      details: String(l.details),
    })),
  };
}

export async function getBookedSlots(docCode: string, date: string): Promise<string[]> {
  if (isSupabaseConfigured) {
    const sb = getSupabaseAdmin();
    const { data } = await sb
      .from('vitalis_appointments')
      .select('slot')
      .eq('doc_code', docCode)
      .eq('appointment_date', date)
      .eq('status', 'Scheduled');
    return (data || []).map((r) => String(r.slot));
  }
  const db = await getSqlite();
  const rows = db
    .prepare('SELECT slot FROM vitalis_appointments WHERE doc_code = ? AND appointment_date = ? AND status = ?')
    .all(docCode, date, 'Scheduled') as { slot: string }[];
  return rows.map((r) => r.slot);
}

export async function updateOwnPatientProfile(
  user: UserAccount,
  updates: {
    name?: string;
    phone?: string;
    bloodGroup?: string;
    emergencyContact?: string;
    address?: string;
    medicalHistory?: string;
  },
): Promise<{ ok: boolean; error?: string; patient?: PatientRecord; user?: UserAccount }> {
  if (user.role !== 'PATIENT' || !user.pid) {
    return { ok: false, error: 'Only registered patient accounts can edit patient medical profiles here.' };
  }
  const current = await getPatientByPid(user.pid);
  if (!current) return { ok: false, error: 'Patient record not found.' };

  const nextName = (updates.name || current.name).trim();
  const nextPhone = (updates.phone || current.phone).trim();
  const nextBlood = updates.bloodGroup || current.bloodGroup;
  const nextEmergency = updates.emergencyContact !== undefined ? updates.emergencyContact.trim() : current.emergencyContact;
  const nextAddress = updates.address !== undefined ? updates.address.trim() : current.address;
  const nextHistory = updates.medicalHistory !== undefined ? updates.medicalHistory.trim() || 'None reported.' : current.medicalHistory;

  if (nextName.length < 2) return { ok: false, error: 'Name must be at least 2 characters.' };
  if (normalizePhone(nextPhone).length < 10) return { ok: false, error: 'Enter a valid 10-digit phone number.' };

  if (isSupabaseConfigured) {
    const sb = getSupabaseAdmin();
    const { error } = await sb
      .from('vitalis_patients')
      .update({
        name: nextName,
        phone: nextPhone,
        blood_group: nextBlood,
        emergency_contact: nextEmergency,
        address: nextAddress,
        medical_history: nextHistory,
        updated_at: new Date().toISOString(),
      })
      .eq('pid', user.pid);
    if (error) return { ok: false, error: error.message };

    await sb.from('vitalis_users').update({ name: nextName }).eq('id', user.id);
    await addAuditLog(user.role, nextName, 'PROFILE_UPDATED', `Updated patient details for ${user.pid}.`);
    const patient = await getPatientByPid(user.pid);
    return { ok: true, patient: patient || undefined, user: { ...user, name: nextName } };
  }

  const db = await getSqlite();
  db.prepare(`
    UPDATE vitalis_patients
    SET name = ?, phone = ?, blood_group = ?, emergency_contact = ?, address = ?, medical_history = ?, updated_at = datetime('now')
    WHERE pid = ?
  `).run(nextName, nextPhone, nextBlood, nextEmergency, nextAddress, nextHistory, user.pid);
  db.prepare('UPDATE vitalis_users SET name = ? WHERE id = ?').run(nextName, user.id);
  await addAuditLog(user.role, nextName, 'PROFILE_UPDATED', `Updated patient details for ${user.pid}.`);
  const patient = await getPatientByPid(user.pid);
  return { ok: true, patient: patient || undefined, user: { ...user, name: nextName } };
}

export async function bookAppointment(
  actor: UserAccount,
  input: {
    pid?: string;
    docCode: string;
    date: string;
    slot: string;
    visitType?: string;
    reason: string;
    notes?: string;
  },
): Promise<{ ok: boolean; status: number; error?: string; appointment?: AppointmentRecord; invoice?: InvoiceRecord }> {
  const targetPid = actor.role === 'PATIENT' ? actor.pid || '' : input.pid || '';
  if (!targetPid) return { ok: false, status: 400, error: 'Select a valid patient record.' };

  if (!CLINIC_SLOTS.includes(input.slot)) {
    return { ok: false, status: 400, error: 'Select a valid clinic time slot.' };
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.date)) {
    return { ok: false, status: 400, error: 'Select a valid appointment date.' };
  }
  const reason = (input.reason || '').trim();
  if (reason.length < 3) {
    return { ok: false, status: 400, error: 'Please describe the reason for your visit.' };
  }

  const patient = await getPatientByPid(targetPid);
  if (!patient) return { ok: false, status: 404, error: 'Patient record not found.' };

  // Find doctor
  const summary = await getPublicSummary();
  const doctor = summary.doctors.find((d) => d.docCode === input.docCode);
  if (!doctor) return { ok: false, status: 404, error: 'Specialist not found.' };

  const booked = await getBookedSlots(doctor.docCode || '', input.date);
  if (booked.includes(input.slot)) {
    return {
      ok: false,
      status: 409,
      error: `${doctor.name} is already booked on ${input.date} at ${input.slot}. Please choose another slot.`,
    };
  }

  const aptId = makeShortId('APT');
  const invId = makeShortId('INV');
  const visitType = (input.visitType || 'In-person consultation').trim();
  const notes = (input.notes || '').trim();
  const fee = doctor.fee || 800;

  const appointment: AppointmentRecord = {
    id: aptId,
    pid: patient.pid,
    patientName: patient.name,
    docCode: doctor.docCode || input.docCode,
    doctorName: doctor.name,
    spec: doctor.spec || 'General',
    date: input.date,
    slot: input.slot,
    visitType,
    reason,
    notes,
    status: 'Scheduled',
  };

  const items: InvoiceLineItem[] = [
    { description: `${appointment.spec} consultation (${doctor.name})`, category: 'Consultation', amount: fee },
  ];
  const invoice: InvoiceRecord = {
    id: invId,
    appointmentId: aptId,
    pid: patient.pid,
    patientName: patient.name,
    items,
    total: fee,
    paid: false,
    paymentMethod: null,
    receiptNo: null,
    date: isoDateOffset(0),
    paidAt: null,
  };

  if (isSupabaseConfigured) {
    const sb = getSupabaseAdmin();
    const { error: aptErr } = await sb.from('vitalis_appointments').insert({
      id: appointment.id,
      pid: appointment.pid,
      patient_name: appointment.patientName,
      doc_code: appointment.docCode,
      doctor_name: appointment.doctorName,
      spec: appointment.spec,
      appointment_date: appointment.date,
      slot: appointment.slot,
      visit_type: appointment.visitType,
      reason: appointment.reason,
      notes: appointment.notes,
      status: 'Scheduled',
    });

    if (aptErr) {
      if (aptErr.code === '23505') {
        return { ok: false, status: 409, error: 'That time slot was just booked. Please select another slot.' };
      }
      return { ok: false, status: 500, error: aptErr.message };
    }

    await sb.from('vitalis_invoices').insert({
      id: invoice.id,
      appointment_id: invoice.appointmentId,
      pid: invoice.pid,
      patient_name: invoice.patientName,
      items: invoice.items,
      total: invoice.total,
      paid: false,
      invoice_date: invoice.date,
    });

    await addAuditLog(
      actor.role,
      actor.name,
      'APPOINTMENT_BOOKED',
      `Booked ${appointment.id} for ${patient.name} (${patient.pid}) with ${doctor.name} on ${appointment.date} at ${appointment.slot}.`,
    );
    return { ok: true, status: 201, appointment, invoice };
  }

  const db = await getSqlite();
  try {
    db.prepare(`
      INSERT INTO vitalis_appointments (id, pid, patient_name, doc_code, doctor_name, spec, appointment_date, slot, visit_type, reason, notes, status)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Scheduled')
    `).run(
      appointment.id,
      appointment.pid,
      appointment.patientName,
      appointment.docCode,
      appointment.doctorName,
      appointment.spec,
      appointment.date,
      appointment.slot,
      appointment.visitType,
      appointment.reason,
      appointment.notes,
    );
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    if (msg.includes('UNIQUE constraint')) {
      return { ok: false, status: 409, error: 'That time slot was just booked. Please select another slot.' };
    }
    throw err;
  }

  db.prepare(`
    INSERT INTO vitalis_invoices (id, appointment_id, pid, patient_name, items_json, total, paid, invoice_date)
    VALUES (?, ?, ?, ?, ?, ?, 0, ?)
  `).run(invoice.id, invoice.appointmentId, invoice.pid, invoice.patientName, JSON.stringify(invoice.items), invoice.total, invoice.date);

  await addAuditLog(
    actor.role,
    actor.name,
    'APPOINTMENT_BOOKED',
    `Booked ${appointment.id} for ${patient.name} (${patient.pid}) with ${doctor.name} on ${appointment.date} at ${appointment.slot}.`,
  );
  return { ok: true, status: 201, appointment, invoice };
}

export async function updateAppointmentStatus(
  actor: UserAccount,
  aptId: string,
  nextStatus: 'Cancelled' | 'Completed',
): Promise<{ ok: boolean; status: number; error?: string }> {
  if (isSupabaseConfigured) {
    const sb = getSupabaseAdmin();
    const { data: apt } = await sb.from('vitalis_appointments').select('*').eq('id', aptId).maybeSingle();
    if (!apt) return { ok: false, status: 404, error: 'Appointment not found.' };
    if (actor.role === 'PATIENT') {
      if (apt.pid !== actor.pid || nextStatus !== 'Cancelled') {
        return { ok: false, status: 403, error: 'Patients can only cancel their own appointments.' };
      }
    }
    if (actor.role === 'DOCTOR' && apt.doc_code !== actor.docCode) {
      return { ok: false, status: 403, error: 'Doctors can only update their own scheduled visits.' };
    }
    const { error } = await sb.from('vitalis_appointments').update({ status: nextStatus }).eq('id', aptId);
    if (error) return { ok: false, status: 500, error: error.message };
    await addAuditLog(actor.role, actor.name, `APPOINTMENT_${nextStatus.toUpperCase()}`, `${aptId} marked ${nextStatus}.`);
    return { ok: true, status: 200 };
  }

  const db = await getSqlite();
  const apt = db.prepare('SELECT * FROM vitalis_appointments WHERE id = ?').get(aptId) as Record<string, unknown> | undefined;
  if (!apt) return { ok: false, status: 404, error: 'Appointment not found.' };
  if (actor.role === 'PATIENT') {
    if (String(apt.pid) !== actor.pid || nextStatus !== 'Cancelled') {
      return { ok: false, status: 403, error: 'Patients can only cancel their own appointments.' };
    }
  }
  if (actor.role === 'DOCTOR' && String(apt.doc_code) !== actor.docCode) {
    return { ok: false, status: 403, error: 'Doctors can only update their own scheduled visits.' };
  }

  db.prepare('UPDATE vitalis_appointments SET status = ? WHERE id = ?').run(nextStatus, aptId);
  await addAuditLog(actor.role, actor.name, `APPOINTMENT_${nextStatus.toUpperCase()}`, `${aptId} marked ${nextStatus}.`);
  return { ok: true, status: 200 };
}

export async function issuePrescription(
  actor: UserAccount,
  input: {
    appointmentId: string;
    diagnosis: string;
    meds: MedicineItem[];
    note: string;
  },
): Promise<{ ok: boolean; status: number; error?: string; rx?: PrescriptionRecord }> {
  if (actor.role !== 'DOCTOR') {
    return { ok: false, status: 403, error: 'Only doctors can issue digital prescriptions.' };
  }
  if (!input.diagnosis.trim() || !Array.isArray(input.meds) || input.meds.length === 0) {
    return { ok: false, status: 400, error: 'Diagnosis and at least one medication are required.' };
  }

  const rxId = makeShortId('RX');
  const rxDate = isoDateOffset(0);

  if (isSupabaseConfigured) {
    const sb = getSupabaseAdmin();
    const { data: apt } = await sb.from('vitalis_appointments').select('*').eq('id', input.appointmentId).maybeSingle();
    if (!apt) return { ok: false, status: 404, error: 'Appointment not found.' };
    if (apt.doc_code !== actor.docCode) return { ok: false, status: 403, error: 'Unauthorized for this appointment.' };

    const rx: PrescriptionRecord = {
      id: rxId,
      appointmentId: apt.id,
      pid: apt.pid,
      patientName: apt.patient_name,
      docCode: apt.doc_code,
      doctorName: apt.doctor_name,
      diagnosis: input.diagnosis.trim(),
      meds: input.meds,
      note: input.note.trim(),
      date: rxDate,
    };

    const { error } = await sb.from('vitalis_prescriptions').insert({
      id: rx.id,
      appointment_id: rx.appointmentId,
      pid: rx.pid,
      patient_name: rx.patientName,
      doc_code: rx.docCode,
      doctor_name: rx.doctorName,
      diagnosis: rx.diagnosis,
      meds: rx.meds,
      note: rx.note,
      rx_date: rx.date,
    });
    if (error) return { ok: false, status: 500, error: error.message };
    await sb.from('vitalis_appointments').update({ status: 'Completed' }).eq('id', apt.id);
    await addAuditLog(actor.role, actor.name, 'PRESCRIPTION_ISSUED', `Issued ${rx.id} for ${rx.patientName}.`);
    return { ok: true, status: 201, rx };
  }

  const db = await getSqlite();
  const apt = db.prepare('SELECT * FROM vitalis_appointments WHERE id = ?').get(input.appointmentId) as Record<string, unknown> | undefined;
  if (!apt) return { ok: false, status: 404, error: 'Appointment not found.' };
  if (String(apt.doc_code) !== actor.docCode) return { ok: false, status: 403, error: 'Unauthorized for this appointment.' };

  const rx: PrescriptionRecord = {
    id: rxId,
    appointmentId: String(apt.id),
    pid: String(apt.pid),
    patientName: String(apt.patient_name),
    docCode: String(apt.doc_code),
    doctorName: String(apt.doctor_name),
    diagnosis: input.diagnosis.trim(),
    meds: input.meds,
    note: input.note.trim(),
    date: rxDate,
  };

  db.prepare(`
    INSERT INTO vitalis_prescriptions (id, appointment_id, pid, patient_name, doc_code, doctor_name, diagnosis, meds_json, note, rx_date)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(rx.id, rx.appointmentId, rx.pid, rx.patientName, rx.docCode, rx.doctorName, rx.diagnosis, JSON.stringify(rx.meds), rx.note, rx.date);
  db.prepare('UPDATE vitalis_appointments SET status = ? WHERE id = ?').run('Completed', rx.appointmentId);
  await addAuditLog(actor.role, actor.name, 'PRESCRIPTION_ISSUED', `Issued ${rx.id} for ${rx.patientName}.`);
  return { ok: true, status: 201, rx };
}

export async function createInvoice(
  actor: UserAccount,
  input: { pid: string; items: InvoiceLineItem[] },
): Promise<{ ok: boolean; status: number; error?: string; invoice?: InvoiceRecord }> {
  if (actor.role !== 'STAFF' && actor.role !== 'ADMIN') {
    return { ok: false, status: 403, error: 'Only front desk staff or administrators can create invoices.' };
  }
  const patient = await getPatientByPid(input.pid);
  if (!patient) return { ok: false, status: 404, error: 'Patient not found.' };
  if (!Array.isArray(input.items) || input.items.length === 0) {
    return { ok: false, status: 400, error: 'Add at least one billing line item.' };
  }

  const total = input.items.reduce((sum, item) => sum + Math.max(0, Number(item.amount) || 0), 0);
  const inv: InvoiceRecord = {
    id: makeShortId('INV'),
    appointmentId: null,
    pid: patient.pid,
    patientName: patient.name,
    items: input.items,
    total,
    paid: false,
    paymentMethod: null,
    receiptNo: null,
    date: isoDateOffset(0),
    paidAt: null,
  };

  if (isSupabaseConfigured) {
    const sb = getSupabaseAdmin();
    const { error } = await sb.from('vitalis_invoices').insert({
      id: inv.id,
      appointment_id: null,
      pid: inv.pid,
      patient_name: inv.patientName,
      items: inv.items,
      total: inv.total,
      paid: false,
      invoice_date: inv.date,
    });
    if (error) return { ok: false, status: 500, error: error.message };
    await addAuditLog(actor.role, actor.name, 'INVOICE_CREATED', `Created ${inv.id} (${inv.total}) for ${patient.pid}.`);
    return { ok: true, status: 201, invoice: inv };
  }

  const db = await getSqlite();
  db.prepare(`
    INSERT INTO vitalis_invoices (id, appointment_id, pid, patient_name, items_json, total, paid, invoice_date)
    VALUES (?, NULL, ?, ?, ?, ?, 0, ?)
  `).run(inv.id, inv.pid, inv.patientName, JSON.stringify(inv.items), inv.total, inv.date);
  await addAuditLog(actor.role, actor.name, 'INVOICE_CREATED', `Created ${inv.id} (${inv.total}) for ${patient.pid}.`);
  return { ok: true, status: 201, invoice: inv };
}

export async function payInvoice(
  actor: UserAccount,
  invoiceId: string,
  method: string,
): Promise<{ ok: boolean; status: number; error?: string; receiptNo?: string }> {
  const receiptNo = makeShortId('RCPT');
  const paidAt = new Date().toLocaleString();

  if (isSupabaseConfigured) {
    const sb = getSupabaseAdmin();
    const { data: inv } = await sb.from('vitalis_invoices').select('*').eq('id', invoiceId).maybeSingle();
    if (!inv) return { ok: false, status: 404, error: 'Invoice not found.' };
    if (actor.role === 'PATIENT' && inv.pid !== actor.pid) {
      return { ok: false, status: 403, error: 'Cannot pay another patient invoice.' };
    }
    if (inv.paid) return { ok: false, status: 409, error: 'Invoice is already settled.' };

    const { error } = await sb
      .from('vitalis_invoices')
      .update({ paid: true, payment_method: method, receipt_no: receiptNo, paid_at: paidAt })
      .eq('id', invoiceId);
    if (error) return { ok: false, status: 500, error: error.message };
    await addAuditLog(actor.role, actor.name, 'INVOICE_PAID', `Settled ${invoiceId} via ${method}. Receipt ${receiptNo}.`);
    return { ok: true, status: 200, receiptNo };
  }

  const db = await getSqlite();
  const inv = db.prepare('SELECT * FROM vitalis_invoices WHERE id = ?').get(invoiceId) as Record<string, unknown> | undefined;
  if (!inv) return { ok: false, status: 404, error: 'Invoice not found.' };
  if (actor.role === 'PATIENT' && String(inv.pid) !== actor.pid) {
    return { ok: false, status: 403, error: 'Cannot pay another patient invoice.' };
  }
  if (inv.paid) return { ok: false, status: 409, error: 'Invoice is already settled.' };

  db.prepare('UPDATE vitalis_invoices SET paid = 1, payment_method = ?, receipt_no = ?, paid_at = ? WHERE id = ?').run(
    method,
    receiptNo,
    paidAt,
    invoiceId,
  );
  await addAuditLog(actor.role, actor.name, 'INVOICE_PAID', `Settled ${invoiceId} via ${method}. Receipt ${receiptNo}.`);
  return { ok: true, status: 200, receiptNo };
}

export async function createStaffOrDoctorAccount(
  actor: UserAccount,
  input: {
    role: 'DOCTOR' | 'STAFF' | 'ADMIN';
    name: string;
    email: string;
    password: string;
    spec?: string;
    exp?: string;
    fee?: number;
  },
): Promise<{ ok: boolean; status: number; error?: string; user?: UserAccount }> {
  if (actor.role !== 'ADMIN') {
    return { ok: false, status: 403, error: 'Only administrators can provision staff or doctor accounts.' };
  }
  const email = normalizeEmail(input.email);
  const name = input.name.trim();
  if (name.length < 2 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || input.password.length < 8) {
    return { ok: false, error: 'Valid name, email, and 8+ character password are required.', status: 400 };
  }

  const docCode = input.role === 'DOCTOR' ? `DOC-${crypto.randomInt(104, 999)}` : null;

  if (isSupabaseConfigured) {
    const sb = getSupabaseAdmin();
    const { data: authData, error: authErr } = await sb.auth.admin.createUser({
      email,
      password: input.password,
      email_confirm: true,
      user_metadata: { name, role: input.role },
    });
    if (authErr || !authData.user) {
      return { ok: false, status: 400, error: authErr?.message || 'Unable to create auth account.' };
    }
    const userId = crypto.randomUUID();
    const { error } = await sb.from('vitalis_users').insert({
      id: userId,
      auth_uid: authData.user.id,
      username: email,
      email,
      role: input.role,
      name,
      doc_code: docCode,
      spec: input.spec || null,
      exp: input.exp || null,
      fee: input.fee || 0,
      active: true,
    });
    if (error) return { ok: false, status: 400, error: error.message };
    await addAuditLog(actor.role, actor.name, 'ACCOUNT_CREATED', `Created ${input.role} account for ${name}.`);
    return {
      ok: true,
      status: 201,
      user: {
        id: userId,
        username: email,
        email,
        role: input.role,
        name,
        docCode,
        spec: input.spec || null,
        exp: input.exp || null,
        fee: input.fee || 0,
        active: true,
      },
    };
  }

  const db = await getSqlite();
  const existing = db.prepare('SELECT id FROM vitalis_users WHERE lower(email) = ? OR lower(username) = ?').get(email, email);
  if (existing) {
    return { ok: false, status: 409, error: 'An account with that email already exists.' };
  }
  const userId = `U-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;
  const pwHash = hashPassword(input.password);
  db.prepare(`
    INSERT INTO vitalis_users (id, username, email, password_hash, role, name, doc_code, spec, exp, fee, active)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)
  `).run(userId, email, email, pwHash, input.role, name, docCode, input.spec || null, input.exp || null, input.fee || 0);
  await addAuditLog(actor.role, actor.name, 'ACCOUNT_CREATED', `Created ${input.role} account for ${name}.`);
  return {
    ok: true,
    status: 201,
    user: {
      id: userId,
      username: email,
      email,
      role: input.role,
      name,
      docCode,
      spec: input.spec || null,
      exp: input.exp || null,
      fee: input.fee || 0,
      active: true,
    },
  };
}

export async function toggleUserActive(
  actor: UserAccount,
  targetUserId: string,
): Promise<{ ok: boolean; status: number; error?: string }> {
  if (actor.role !== 'ADMIN') return { ok: false, status: 403, error: 'Administrator access required.' };
  if (actor.id === targetUserId) return { ok: false, status: 400, error: 'You cannot suspend your own administrator account.' };

  if (isSupabaseConfigured) {
    const sb = getSupabaseAdmin();
    const { data } = await sb.from('vitalis_users').select('id, name, active').eq('id', targetUserId).maybeSingle();
    if (!data) return { ok: false, status: 404, error: 'User account not found.' };
    const next = !data.active;
    await sb.from('vitalis_users').update({ active: next }).eq('id', targetUserId);
    await addAuditLog(actor.role, actor.name, 'ACCOUNT_STATUS_CHANGED', `${data.name} marked ${next ? 'Active' : 'Suspended'}.`);
    return { ok: true, status: 200 };
  }

  const db = await getSqlite();
  const row = db.prepare('SELECT id, name, active FROM vitalis_users WHERE id = ?').get(targetUserId) as
    | { id: string; name: string; active: number }
    | undefined;
  if (!row) return { ok: false, status: 404, error: 'User account not found.' };
  const next = row.active ? 0 : 1;
  db.prepare('UPDATE vitalis_users SET active = ? WHERE id = ?').run(next, targetUserId);
  await addAuditLog(actor.role, actor.name, 'ACCOUNT_STATUS_CHANGED', `${row.name} marked ${next ? 'Active' : 'Suspended'}.`);
  return { ok: true, status: 200 };
}

function mapSupabasePatient(row: Record<string, unknown>): PatientRecord {
  return {
    pid: String(row.pid),
    userId: row.user_id ? String(row.user_id) : null,
    name: String(row.name),
    dob: String(row.dob),
    age: Number(row.age),
    gender: String(row.gender),
    bloodGroup: String(row.blood_group),
    phone: String(row.phone),
    email: String(row.email),
    emergencyContact: String(row.emergency_contact || ''),
    address: String(row.address || ''),
    medicalHistory: String(row.medical_history || 'None reported.'),
    registeredOn: String(row.registered_on),
  };
}

function mapSqlitePatient(row: Record<string, unknown>): PatientRecord {
  return mapSupabasePatient(row);
}

function mapSupabaseAppt(row: Record<string, unknown>): AppointmentRecord {
  return {
    id: String(row.id),
    pid: String(row.pid),
    patientName: String(row.patient_name),
    docCode: String(row.doc_code),
    doctorName: String(row.doctor_name),
    spec: String(row.spec),
    date: String(row.appointment_date),
    slot: String(row.slot),
    visitType: String(row.visit_type || 'In-person consultation'),
    reason: String(row.reason),
    notes: String(row.notes || ''),
    status: row.status as AppointmentRecord['status'],
  };
}

function mapSqliteAppt(row: Record<string, unknown>): AppointmentRecord {
  return mapSupabaseAppt(row);
}

function mapSupabaseRx(row: Record<string, unknown>): PrescriptionRecord {
  return {
    id: String(row.id),
    appointmentId: String(row.appointment_id),
    pid: String(row.pid),
    patientName: String(row.patient_name),
    docCode: String(row.doc_code),
    doctorName: String(row.doctor_name),
    diagnosis: String(row.diagnosis),
    meds: Array.isArray(row.meds) ? (row.meds as MedicineItem[]) : [],
    note: String(row.note || ''),
    date: String(row.rx_date),
  };
}

function mapSqliteRx(row: Record<string, unknown>): PrescriptionRecord {
  return {
    id: String(row.id),
    appointmentId: String(row.appointment_id),
    pid: String(row.pid),
    patientName: String(row.patient_name),
    docCode: String(row.doc_code),
    doctorName: String(row.doctor_name),
    diagnosis: String(row.diagnosis),
    meds: JSON.parse(String(row.meds_json || '[]')) as MedicineItem[],
    note: String(row.note || ''),
    date: String(row.rx_date),
  };
}

function mapSupabaseInvoice(row: Record<string, unknown>): InvoiceRecord {
  return {
    id: String(row.id),
    appointmentId: row.appointment_id ? String(row.appointment_id) : null,
    pid: String(row.pid),
    patientName: String(row.patient_name),
    items: Array.isArray(row.items) ? (row.items as InvoiceLineItem[]) : [],
    total: Number(row.total || 0),
    paid: Boolean(row.paid),
    paymentMethod: row.payment_method ? String(row.payment_method) : null,
    receiptNo: row.receipt_no ? String(row.receipt_no) : null,
    date: String(row.invoice_date),
    paidAt: row.paid_at ? String(row.paid_at) : null,
  };
}

function mapSqliteInvoice(row: Record<string, unknown>): InvoiceRecord {
  return {
    id: String(row.id),
    appointmentId: row.appointment_id ? String(row.appointment_id) : null,
    pid: String(row.pid),
    patientName: String(row.patient_name),
    items: JSON.parse(String(row.items_json || '[]')) as InvoiceLineItem[],
    total: Number(row.total || 0),
    paid: Boolean(row.paid),
    paymentMethod: row.payment_method ? String(row.payment_method) : null,
    receiptNo: row.receipt_no ? String(row.receipt_no) : null,
    date: String(row.invoice_date),
    paidAt: row.paid_at ? String(row.paid_at) : null,
  };
}

function mapSupabaseLog(row: Record<string, unknown>): AuditLogEntry {
  return {
    id: String(row.id),
    ts: String(row.ts),
    role: String(row.actor_role),
    who: String(row.actor_name),
    action: String(row.action),
    details: String(row.details),
  };
}
