import express, { type NextFunction, type Request, type Response } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import {
  validateRegistrationInput,
  type RegistrationPayload,
  type UserAccount,
  type UserRole,
} from '../shared/types.ts';
import {
  addAuditLog,
  bookAppointment,
  claimInitialAdmin,
  createInvoice,
  createStaffOrDoctorAccount,
  getBookedSlots,
  getPatientByPid,
  getPortalBootstrap,
  getPublicSummary,
  isAdminClaimed,
  issuePrescription,
  loginWithPassword,
  payInvoice,
  registerPatientByStaff,
  registerPatientSelf,
  toggleUserActive,
  updateAppointmentStatus,
  updateOwnPatientProfile,
  verifyBearerToken,
} from './db.ts';

interface AuthRequest extends Request {
  authUser?: UserAccount;
}

const VALID_ROLES: UserRole[] = ['PATIENT', 'DOCTOR', 'STAFF', 'ADMIN'];

async function requireAuth(req: AuthRequest, res: Response, next: NextFunction) {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Authentication required. Please sign in.' });
    return;
  }
  const token = header.slice('Bearer '.length).trim();
  try {
    const user = await verifyBearerToken(token);
    if (!user) {
      res.status(401).json({ error: 'Your session has expired. Please sign in again.' });
      return;
    }
    req.authUser = user;
    next();
  } catch (err) {
    console.error('Auth verification error:', err);
    res.status(401).json({ error: 'Invalid authentication token.' });
  }
}

export function createApiApp() {
  const app = express();
  app.use(express.json({ limit: '256kb' }));

  const allowedOrigins = new Set(
    [
      process.env.APP_URL,
      ...(process.env.ALLOWED_ORIGINS || '').split(','),
      'https://healthyvitals.netlify.app',
      'https://vitalshealth.netlify.app',
    ]
      .map((o) => (o || '').trim().replace(/\/+$/, ''))
      .filter(Boolean),
  );

  app.use((req: Request, res: Response, next: NextFunction) => {
    const origin = (req.headers.origin || '').trim().replace(/\/+$/, '');
    if (origin && allowedOrigins.has(origin)) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Vary', 'Origin');
      res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PATCH,DELETE,OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
    }
    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
    next();
  });

  const router = express.Router();

  // Public summary (doctors directory, departments, slots, aggregate counts — zero PII)
  router.get('/public/summary', async (_req: Request, res: Response) => {
    try {
      const summary = await getPublicSummary();
      res.json(summary);
    } catch (err) {
      console.error('Public summary error:', err);
      res.status(500).json({ error: 'Unable to load hospital directory.' });
    }
  });

  router.get('/supabase/schema-sql', (_req: Request, res: Response) => {
    try {
      const sqlPath = path.resolve(process.cwd(), 'supabase/schema.sql');
      const sql = fs.readFileSync(sqlPath, 'utf8');
      res.json({ sql });
    } catch {
      res.status(404).json({ error: 'Schema SQL file not found.' });
    }
  });

  router.get('/auth/status', async (_req: Request, res: Response) => {
    try {
      const adminClaimed = await isAdminClaimed();
      res.json({ adminClaimed });
    } catch (err) {
      console.error('Auth status error:', err);
      res.status(500).json({ error: 'Unable to check portal auth status.' });
    }
  });

  // One-time admin claim when no admin exists and ADMIN_BOOTSTRAP_PASSCODE is unset
  router.post('/auth/claim-admin', async (req: Request, res: Response) => {
    try {
      const { name, email, password } = req.body ?? {};
      const result = await claimInitialAdmin({
        name: String(name || ''),
        email: String(email || ''),
        password: String(password || ''),
      });
      if (!result.ok) {
        res.status(400).json({ error: result.error || 'Could not claim administrator account.' });
        return;
      }
      res.status(201).json({ token: result.token, user: result.user });
    } catch (err) {
      console.error('Claim admin error:', err);
      res.status(500).json({ error: 'Unable to set up administrator account.' });
    }
  });

  // Patient self-registration
  router.post('/auth/register', async (req: Request, res: Response) => {
    try {
      const payload = (req.body ?? {}) as RegistrationPayload;
      const validation = validateRegistrationInput(payload, true);
      if (!validation.valid) {
        res.status(400).json({
          ok: false,
          errors: validation.errors,
          errorMessage: Object.values(validation.errors)[0] || 'Please check the highlighted fields.',
        });
        return;
      }

      const result = await registerPatientSelf(payload);
      if (!result.ok) {
        res.status(409).json(result);
        return;
      }
      res.status(201).json(result);
    } catch (err) {
      console.error('Registration error:', err);
      res.status(500).json({ ok: false, errorMessage: 'Unable to complete registration. Please try again.' });
    }
  });

  // Portal login with role isolation
  router.post('/auth/login', async (req: Request, res: Response) => {
    try {
      const { identifier, password, role } = req.body ?? {};
      if (!VALID_ROLES.includes(role)) {
        res.status(400).json({ error: 'Invalid portal role selected.' });
        return;
      }
      if (typeof identifier !== 'string' || !identifier.trim() || typeof password !== 'string' || !password) {
        res.status(400).json({ error: 'Enter both your email/ID and password.' });
        return;
      }

      const result = await loginWithPassword(identifier, password, role);
      if (!result.ok) {
        res.status(result.status).json({ error: result.error });
        return;
      }
      res.json({
        token: result.token,
        user: result.user,
        patient: result.patient,
      });
    } catch (err) {
      console.error('Login error:', err);
      res.status(500).json({ error: 'Unable to sign in right now.' });
    }
  });

  router.post('/auth/logout', requireAuth, async (req: AuthRequest, res: Response) => {
    try {
      if (req.authUser) {
        await addAuditLog(req.authUser.role, req.authUser.name, 'LOGOUT', 'Signed out of portal.');
      }
      res.json({ ok: true });
    } catch (err) {
      console.error('Logout error:', err);
      res.json({ ok: true });
    }
  });

  router.get('/auth/me', requireAuth, async (req: AuthRequest, res: Response) => {
    try {
      const user = req.authUser!;
      const patient = user.pid ? await getPatientByPid(user.pid) : null;
      res.json({ user, patient });
    } catch (err) {
      console.error('Auth me error:', err);
      res.status(500).json({ error: 'Unable to fetch user profile.' });
    }
  });

  // Authenticated portal data bootstrap (role-scoped)
  router.get('/portal/bootstrap', requireAuth, async (req: AuthRequest, res: Response) => {
    try {
      const data = await getPortalBootstrap(req.authUser!);
      res.json(data);
    } catch (err) {
      console.error('Portal bootstrap error:', err);
      res.status(500).json({ error: 'Unable to load portal records.' });
    }
  });

  // Update logged-in patient profile & medical details
  router.patch('/profile', requireAuth, async (req: AuthRequest, res: Response) => {
    try {
      const result = await updateOwnPatientProfile(req.authUser!, req.body ?? {});
      if (!result.ok) {
        res.status(400).json({ error: result.error });
        return;
      }
      res.json(result);
    } catch (err) {
      console.error('Profile update error:', err);
      res.status(500).json({ error: 'Unable to update patient details.' });
    }
  });

  // Live conflict-free slot availability for a doctor & date
  router.get('/appointments/availability', requireAuth, async (req: AuthRequest, res: Response) => {
    try {
      const docCode = String(req.query.docCode || '');
      const date = String(req.query.date || '');
      if (!docCode || !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
        res.status(400).json({ error: 'Doctor code and valid YYYY-MM-DD date are required.' });
        return;
      }
      const bookedSlots = await getBookedSlots(docCode, date);
      res.json({ bookedSlots });
    } catch (err) {
      console.error('Availability error:', err);
      res.status(500).json({ error: 'Unable to check slot availability.' });
    }
  });

  // Book appointment (conflict-free atomic insert)
  router.post('/appointments', requireAuth, async (req: AuthRequest, res: Response) => {
    try {
      const result = await bookAppointment(req.authUser!, req.body ?? {});
      if (!result.ok) {
        res.status(result.status).json({ error: result.error });
        return;
      }
      res.status(201).json(result);
    } catch (err) {
      console.error('Book appointment error:', err);
      res.status(500).json({ error: 'Unable to book appointment.' });
    }
  });

  // Cancel or complete appointment
  router.patch('/appointments/:id/status', requireAuth, async (req: AuthRequest, res: Response) => {
    try {
      const id = String(req.params.id || '');
      const status = req.body?.status;
      if (status !== 'Cancelled' && status !== 'Completed') {
        res.status(400).json({ error: 'Invalid appointment status.' });
        return;
      }
      const result = await updateAppointmentStatus(req.authUser!, id, status);
      if (!result.ok) {
        res.status(result.status).json({ error: result.error });
        return;
      }
      res.json({ ok: true });
    } catch (err) {
      console.error('Appointment status error:', err);
      res.status(500).json({ error: 'Unable to update appointment status.' });
    }
  });

  // Issue digital prescription (Doctor)
  router.post('/prescriptions', requireAuth, async (req: AuthRequest, res: Response) => {
    try {
      const result = await issuePrescription(req.authUser!, req.body ?? {});
      if (!result.ok) {
        res.status(result.status).json({ error: result.error });
        return;
      }
      res.status(201).json(result);
    } catch (err) {
      console.error('Issue prescription error:', err);
      res.status(500).json({ error: 'Unable to issue prescription.' });
    }
  });

  // Staff-assisted patient registration
  router.post('/patients', requireAuth, async (req: AuthRequest, res: Response) => {
    try {
      const payload = (req.body ?? {}) as RegistrationPayload;
      const validation = validateRegistrationInput(payload, true);
      if (!validation.valid) {
        res.status(400).json({
          ok: false,
          errors: validation.errors,
          errorMessage: Object.values(validation.errors)[0] || 'Please fix the highlighted fields.',
        });
        return;
      }
      const result = await registerPatientByStaff(req.authUser!, payload);
      if (!result.ok) {
        res.status(result.status).json(result);
        return;
      }
      res.status(201).json(result);
    } catch (err) {
      console.error('Staff patient register error:', err);
      res.status(500).json({ ok: false, errorMessage: 'Unable to register patient.' });
    }
  });

  // Create itemised invoice (Staff / Admin)
  router.post('/invoices', requireAuth, async (req: AuthRequest, res: Response) => {
    try {
      const result = await createInvoice(req.authUser!, req.body ?? {});
      if (!result.ok) {
        res.status(result.status).json({ error: result.error });
        return;
      }
      res.status(201).json(result);
    } catch (err) {
      console.error('Create invoice error:', err);
      res.status(500).json({ error: 'Unable to create invoice.' });
    }
  });

  // Pay invoice (Patient for own invoice, or Staff / Admin)
  router.post('/invoices/:id/pay', requireAuth, async (req: AuthRequest, res: Response) => {
    try {
      const id = String(req.params.id || '');
      const method = String(req.body?.method || 'UPI');
      const result = await payInvoice(req.authUser!, id, method);
      if (!result.ok) {
        res.status(result.status).json({ error: result.error });
        return;
      }
      res.json(result);
    } catch (err) {
      console.error('Pay invoice error:', err);
      res.status(500).json({ error: 'Payment could not be processed.' });
    }
  });

  // Admin: create Doctor / Staff / Admin account
  router.post('/admin/users', requireAuth, async (req: AuthRequest, res: Response) => {
    try {
      const result = await createStaffOrDoctorAccount(req.authUser!, req.body ?? {});
      if (!result.ok) {
        res.status(result.status).json({ error: result.error });
        return;
      }
      res.status(201).json(result);
    } catch (err) {
      console.error('Create user error:', err);
      res.status(500).json({ error: 'Unable to create staff/doctor account.' });
    }
  });

  // Admin: toggle user active/suspended
  router.patch('/admin/users/:id/toggle', requireAuth, async (req: AuthRequest, res: Response) => {
    try {
      const id = String(req.params.id || '');
      const result = await toggleUserActive(req.authUser!, id);
      if (!result.ok) {
        res.status(result.status).json({ error: result.error });
        return;
      }
      res.json({ ok: true });
    } catch (err) {
      console.error('Toggle user error:', err);
      res.status(500).json({ error: 'Unable to update user status.' });
    }
  });

  // Mount under both /api and /.netlify/functions/api so Express works identically on Node and Netlify Functions
  app.use('/api', router);
  app.use('/.netlify/functions/api', router);

  return app;
}
