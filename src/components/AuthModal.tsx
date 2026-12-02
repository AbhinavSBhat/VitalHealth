import { useEffect, useState, type FormEvent } from 'react';
import { AlertCircle, ShieldCheck, X } from 'lucide-react';
import type { PatientRecord, RegistrationPayload, UserAccount, UserRole } from '../shared/types.ts';
import { PatientRegistrationForm } from './PatientRegistrationForm.tsx';

const ROLES: UserRole[] = ['PATIENT', 'DOCTOR', 'STAFF', 'ADMIN'];

export function AuthModal({
  open,
  initialRole,
  initialMode,
  adminClaimed,
  onClose,
  onLogin,
  onRegisterSelf,
  onClaimAdmin,
  onQuickEnterPortal,
}: {
  open: boolean;
  initialRole: UserRole;
  initialMode: 'login' | 'register';
  adminClaimed: boolean;
  onClose: () => void;
  onLogin: (identifier: string, password: string, role: UserRole) => Promise<string | null>;
  onRegisterSelf: (payload: RegistrationPayload) => Promise<{
    ok: boolean;
    errors?: Record<string, string>;
    errorMessage?: string;
    patient?: PatientRecord;
    user?: UserAccount;
    token?: string;
  }>;
  onClaimAdmin: (payload: { name: string; email: string; password: string }) => Promise<string | null>;
  onQuickEnterPortal: (auth: { token: string; user: UserAccount; patient: PatientRecord }, goToBook: boolean) => void;
}) {
  const [role, setRole] = useState<UserRole>(initialRole);
  const [mode, setMode] = useState<'login' | 'register'>(initialMode);
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [adminName, setAdminName] = useState('');
  const [adminEmail, setAdminEmail] = useState('');
  const [adminPw, setAdminPw] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (open) {
      setRole(initialRole);
      setMode(initialMode);
      setError(null);
      setIdentifier('');
      setPassword('');
    }
  }, [open, initialRole, initialMode]);

  if (!open) return null;

  const handleRoleSwitch = (nextRole: UserRole) => {
    setRole(nextRole);
    setError(null);
    if (nextRole !== 'PATIENT') setMode('login');
  };

  const handleLoginSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const errMsg = await onLogin(identifier, password, role);
      if (errMsg) setError(errMsg);
    } finally {
      setSubmitting(false);
    }
  };

  const handleClaimSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const errMsg = await onClaimAdmin({
        name: adminName,
        email: adminEmail,
        password: adminPw,
      });
      if (errMsg) setError(errMsg);
    } finally {
      setSubmitting(false);
    }
  };

  const inputCls =
    'w-full rounded-lg border border-[#dde3ec] bg-[#f6f8fb] px-3 py-2 text-sm text-[#101828] focus-visible:outline-2 focus-visible:outline-[#2556e0] dark:border-[#26304a] dark:bg-[#182033] dark:text-[#e8edf6] dark:focus-visible:outline-[#6b93ff]';

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#05080f]/60 p-4 backdrop-blur-xs"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="auth-modal-title"
        className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-xl border border-[#dde3ec] bg-white p-6 shadow-xl dark:border-[#26304a] dark:bg-[#121826]"
      >
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2 id="auth-modal-title" className="text-2xl font-semibold text-[#101828] dark:text-[#e8edf6]">
              {mode === 'register' && role === 'PATIENT'
                ? 'New patient registration'
                : role === 'ADMIN' && !adminClaimed
                  ? 'Initial administrator setup'
                  : 'Portal sign in'}
            </h2>
            <p className="mt-1 text-sm text-[#5b6678] dark:text-[#98a3b8]">
              {mode === 'register' && role === 'PATIENT'
                ? 'Create your patient ID and secure portal account.'
                : role === 'ADMIN' && !adminClaimed
                  ? 'Claim the primary administrator account for this clinic workspace.'
                  : 'Choose your role portal, then enter your credentials.'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close dialog"
            className="rounded-lg border border-[#dde3ec] p-2 text-[#5b6678] transition-colors hover:bg-[#f6f8fb] hover:text-[#101828] dark:border-[#26304a] dark:text-[#98a3b8] dark:hover:bg-[#182033] dark:hover:text-[#e8edf6]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div
          role="tablist"
          aria-label="Select portal role"
          className="mt-5 grid grid-cols-4 gap-1 rounded-lg bg-[#f6f8fb] p-1 dark:bg-[#182033]"
        >
          {ROLES.map((r) => (
            <button
              key={r}
              type="button"
              role="tab"
              aria-selected={role === r}
              onClick={() => handleRoleSwitch(r)}
              className={`rounded-md py-2 text-xs font-medium transition-colors whitespace-nowrap ${
                role === r
                  ? 'bg-white text-[#101828] shadow-xs dark:bg-[#121826] dark:text-[#e8edf6]'
                  : 'text-[#5b6678] hover:text-[#101828] dark:text-[#98a3b8] dark:hover:text-[#e8edf6]'
              }`}
            >
              {r[0] + r.slice(1).toLowerCase()}
            </button>
          ))}
        </div>

        {role === 'PATIENT' && (
          <div className="mt-3 grid grid-cols-2 gap-1 rounded-lg border border-[#dde3ec] bg-[#f6f8fb] p-1 dark:border-[#26304a] dark:bg-[#182033]">
            <button
              type="button"
              onClick={() => {
                setMode('login');
                setError(null);
              }}
              className={`rounded-md py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                mode === 'login'
                  ? 'bg-[#2556e0] text-white dark:bg-[#6b93ff] dark:text-[#0b0f17]'
                  : 'text-[#5b6678] hover:text-[#101828] dark:text-[#98a3b8] dark:hover:text-[#e8edf6]'
              }`}
            >
              Existing patient sign in
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('register');
                setError(null);
              }}
              className={`rounded-md py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                mode === 'register'
                  ? 'bg-[#2556e0] text-white dark:bg-[#6b93ff] dark:text-[#0b0f17]'
                  : 'text-[#5b6678] hover:text-[#101828] dark:text-[#98a3b8] dark:hover:text-[#e8edf6]'
              }`}
            >
              New patient registration
            </button>
          </div>
        )}

        {mode === 'register' && role === 'PATIENT' ? (
          <div className="mt-5">
            <PatientRegistrationForm
              mode="self"
              compact
              onSubmit={onRegisterSelf}
              onEnterPortal={(auth) => onQuickEnterPortal(auth, false)}
              onBookNow={(auth) => onQuickEnterPortal(auth, true)}
              onSwitchToLogin={() => setMode('login')}
            />
          </div>
        ) : role === 'ADMIN' && !adminClaimed ? (
          <form onSubmit={handleClaimSubmit} className="mt-5 grid gap-4">
            <div className="flex items-start gap-2.5 rounded-lg border border-[#2556e0]/20 bg-[#e8eefd]/70 p-3 text-xs text-[#101828] dark:border-[#6b93ff]/25 dark:bg-[#1b2748]/50 dark:text-[#e8edf6]">
              <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-[#2556e0] dark:text-[#6b93ff]" />
              <span>
                No administrator account has been set up yet. Choose your administrator email and password below to activate Admin operations and provision Doctor or Staff logins.
              </span>
            </div>
            {error && (
              <div
                role="alert"
                className="flex items-start gap-2 rounded-lg bg-[#fde4e1] px-3 py-2 text-xs font-medium text-[#b42318] dark:bg-[#3a1512] dark:text-[#ff8d82]"
              >
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                <span>{error}</span>
              </div>
            )}
            <div>
              <label htmlFor="claim-admin-name" className="mb-1.5 block text-xs font-medium text-[#5b6678] dark:text-[#98a3b8]">
                Administrator full name
              </label>
              <input
                id="claim-admin-name"
                type="text"
                required
                placeholder="e.g., Abhinav Bhat"
                value={adminName}
                onChange={(e) => setAdminName(e.target.value)}
                className={inputCls}
              />
            </div>
            <div>
              <label htmlFor="claim-admin-email" className="mb-1.5 block text-xs font-medium text-[#5b6678] dark:text-[#98a3b8]">
                Administrator email
              </label>
              <input
                id="claim-admin-email"
                type="email"
                required
                placeholder="admin@vitalis.org"
                value={adminEmail}
                onChange={(e) => setAdminEmail(e.target.value)}
                className={inputCls}
              />
            </div>
            <div>
              <label htmlFor="claim-admin-pw" className="mb-1.5 block text-xs font-medium text-[#5b6678] dark:text-[#98a3b8]">
                Password (min. 8 characters)
              </label>
              <input
                id="claim-admin-pw"
                type="password"
                required
                minLength={8}
                autoComplete="new-password"
                value={adminPw}
                onChange={(e) => setAdminPw(e.target.value)}
                className={inputCls}
              />
            </div>
            <button
              type="submit"
              disabled={submitting}
              className="w-full rounded-lg bg-[#2556e0] px-4 py-2.5 text-sm font-medium text-white transition-colors hover:bg-[#1e46bd] disabled:opacity-60 dark:bg-[#6b93ff] dark:text-[#0b0f17] dark:hover:bg-[#82a5ff]"
            >
              {submitting ? 'Setting up...' : 'Claim administrator account'}
            </button>
          </form>
        ) : (
          <form onSubmit={handleLoginSubmit} className="mt-5 grid gap-4">
            {error && (
              <div
                role="alert"
                className="flex items-start gap-2 rounded-lg bg-[#fde4e1] px-3 py-2 text-xs font-medium text-[#b42318] dark:bg-[#3a1512] dark:text-[#ff8d82]"
              >
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                <span>{error}</span>
              </div>
            )}

            <div>
              <label htmlFor="login-identifier" className="mb-1.5 block text-xs font-medium text-[#5b6678] dark:text-[#98a3b8]">
                Email or portal ID
              </label>
              <input
                id="login-identifier"
                type="text"
                required
                autoComplete="username"
                placeholder={role === 'PATIENT' ? 'patient@example.com' : 'name@vitalis.org'}
                value={identifier}
                onChange={(e) => setIdentifier(e.target.value)}
                className={inputCls}
              />
            </div>

            <div>
              <label htmlFor="login-password" className="mb-1.5 block text-xs font-medium text-[#5b6678] dark:text-[#98a3b8]">
                Password
              </label>
              <input
                id="login-password"
                type="password"
                required
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className={inputCls}
              />
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="w-full rounded-lg bg-[#2556e0] px-4 py-2.5 text-sm font-medium text-white transition-colors hover:bg-[#1e46bd] disabled:opacity-60 dark:bg-[#6b93ff] dark:text-[#0b0f17] dark:hover:bg-[#82a5ff]"
            >
              {submitting ? 'Signing in...' : `Enter ${role.toLowerCase()} portal`}
            </button>

            <p className="text-xs text-[#5b6678] dark:text-[#98a3b8]">
              {role === 'PATIENT'
                ? 'New patient? Switch to New patient registration above to create your PAT-2026 record.'
                : 'Doctor and front desk accounts are provisioned from the Admin portal.'}
            </p>
          </form>
        )}
      </div>
    </div>
  );
}
