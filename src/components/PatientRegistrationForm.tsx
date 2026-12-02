import { useId, useState, type FormEvent } from 'react';
import { AlertCircle, ArrowRight, CheckCircle2, Eye, EyeOff } from 'lucide-react';
import {
  BLOOD_GROUPS,
  GENDERS,
  computeAgeFromDob,
  validateRegistrationInput,
  type PatientRecord,
  type RegistrationPayload,
  type UserAccount,
} from '../shared/types.ts';

interface ConfirmedRegistration {
  patient: PatientRecord;
  user?: UserAccount;
  token?: string;
}

const emptyForm = (): RegistrationPayload => ({
  name: '',
  dob: '',
  gender: 'Female',
  bloodGroup: 'O+',
  phone: '',
  email: '',
  emergencyContact: '',
  address: '',
  medicalHistory: '',
  password: '',
  consent: false,
});

export function PatientRegistrationForm({
  mode,
  compact = false,
  onSubmit,
  onEnterPortal,
  onBookNow,
  onSwitchToLogin,
}: {
  mode: 'self' | 'staff';
  compact?: boolean;
  onSubmit: (
    payload: RegistrationPayload,
  ) => Promise<{
    ok: boolean;
    errors?: Record<string, string>;
    errorMessage?: string;
    patient?: PatientRecord;
    user?: UserAccount;
    token?: string;
  }>;
  onEnterPortal?: (auth: { token: string; user: UserAccount; patient: PatientRecord }) => void;
  onBookNow?: (auth: { token: string; user: UserAccount; patient: PatientRecord }) => void;
  onSwitchToLogin?: () => void;
}) {
  const formId = useId();
  const [form, setForm] = useState<RegistrationPayload>(emptyForm);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [showPw, setShowPw] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [confirmed, setConfirmed] = useState<ConfirmedRegistration | null>(null);

  const computedAge = form.dob ? computeAgeFromDob(form.dob) : null;

  const updateField = <K extends keyof RegistrationPayload>(
    key: K,
    val: RegistrationPayload[K],
  ) => {
    setForm((prev) => ({ ...prev, [key]: val }));
    if (errors[key] || errors.form) {
      setErrors((prev) => {
        const next = { ...prev };
        delete next[key];
        delete next.form;
        return next;
      });
    }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const check = validateRegistrationInput(form, true);
    if (!check.valid) {
      setErrors(check.errors);
      return;
    }

    setSubmitting(true);
    try {
      const res = await onSubmit(form);
      if (res.ok && res.patient) {
        setConfirmed({ patient: res.patient, user: res.user, token: res.token });
        setForm(emptyForm());
        setErrors({});
      } else {
        setErrors(res.errors || { form: res.errorMessage || 'Could not complete registration.' });
      }
    } catch (err: unknown) {
      const eObj = err as Error & { errors?: Record<string, string> };
      setErrors(eObj.errors || { form: eObj.message || 'Registration failed.' });
    } finally {
      setSubmitting(false);
    }
  };

  if (confirmed) {
    return (
      <div
        className="rounded-xl border border-[#dde3ec] bg-white p-6 dark:border-[#26304a] dark:bg-[#121826]"
        role="status"
        aria-live="polite"
      >
        <div className="flex items-start gap-3">
          <CheckCircle2 className="mt-0.5 h-6 w-6 shrink-0 text-[#0a7a45] dark:text-[#5fdb9b]" />
          <div className="min-w-0 flex-1">
            <h3 className="text-xl font-semibold text-[#101828] dark:text-[#e8edf6]">
              Patient registration confirmed
            </h3>
            <p className="mt-1 text-sm text-[#5b6678] dark:text-[#98a3b8]">
              Electronic health record and encrypted portal login are saved to the database.
            </p>
          </div>
        </div>

        <dl className="mt-5 grid grid-cols-1 gap-4 border-y border-[#dde3ec] py-4 sm:grid-cols-3 dark:border-[#26304a]">
          <div>
            <dt className="text-xs font-medium text-[#5b6678] dark:text-[#98a3b8]">Patient ID</dt>
            <dd className="mt-1 font-mono-tabular text-base font-semibold text-[#2556e0] dark:text-[#6b93ff]">
              {confirmed.patient.pid}
            </dd>
          </div>
          <div>
            <dt className="text-xs font-medium text-[#5b6678] dark:text-[#98a3b8]">Patient name</dt>
            <dd className="mt-1 text-sm font-semibold text-[#101828] dark:text-[#e8edf6]">
              {confirmed.patient.name}
            </dd>
          </div>
          <div>
            <dt className="text-xs font-medium text-[#5b6678] dark:text-[#98a3b8]">Login email</dt>
            <dd className="mt-1 truncate text-sm text-[#101828] dark:text-[#e8edf6]">
              {confirmed.patient.email}
            </dd>
          </div>
        </dl>

        <div className="mt-5 flex flex-wrap items-center gap-3">
          {onBookNow && confirmed.token && confirmed.user && (
            <button
              type="button"
              onClick={() =>
                onBookNow({
                  token: confirmed.token!,
                  user: confirmed.user!,
                  patient: confirmed.patient,
                })
              }
              className="inline-flex items-center gap-2 rounded-lg bg-[#2556e0] px-4 py-2.5 text-sm font-medium text-white transition-colors hover:bg-[#1e46bd] whitespace-nowrap shrink-0 dark:bg-[#6b93ff] dark:text-[#0b0f17] dark:hover:bg-[#82a5ff]"
            >
              Book first appointment
              <ArrowRight className="h-4 w-4" />
            </button>
          )}
          {onEnterPortal && confirmed.token && confirmed.user && (
            <button
              type="button"
              onClick={() =>
                onEnterPortal({
                  token: confirmed.token!,
                  user: confirmed.user!,
                  patient: confirmed.patient,
                })
              }
              className="inline-flex items-center rounded-lg border border-[#dde3ec] px-4 py-2.5 text-sm font-medium text-[#101828] transition-colors hover:bg-[#f6f8fb] whitespace-nowrap shrink-0 dark:border-[#26304a] dark:text-[#e8edf6] dark:hover:bg-[#182033]"
            >
              Open patient overview
            </button>
          )}
          <button
            type="button"
            onClick={() => setConfirmed(null)}
            className="text-sm font-medium text-[#5b6678] hover:text-[#101828] dark:text-[#98a3b8] dark:hover:text-[#e8edf6]"
          >
            Register another patient
          </button>
        </div>
      </div>
    );
  }

  const inputClass = (hasErr?: string) =>
    `w-full rounded-lg border px-3 py-2 text-sm bg-[#f6f8fb] text-[#101828] placeholder:text-[#5b6678]/70 focus-visible:outline-2 focus-visible:outline-[#2556e0] dark:bg-[#182033] dark:text-[#e8edf6] dark:placeholder:text-[#98a3b8]/60 dark:focus-visible:outline-[#6b93ff] ${
      hasErr ? 'border-[#b42318] dark:border-[#ff8d82]' : 'border-[#dde3ec] dark:border-[#26304a]'
    }`;

  return (
    <form
      onSubmit={handleSubmit}
      noValidate
      className={compact ? 'grid gap-4' : 'grid gap-5'}
      aria-label="Patient registration form"
    >
      {errors.form && (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-lg border border-[#b42318]/30 bg-[#fde4e1] px-3.5 py-2.5 text-sm text-[#b42318] dark:border-[#ff8d82]/30 dark:bg-[#3a1512] dark:text-[#ff8d82]"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{errors.form}</span>
        </div>
      )}

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <div className="sm:col-span-2">
          <label htmlFor={`${formId}-name`} className="mb-1.5 block text-xs font-medium text-[#5b6678] dark:text-[#98a3b8]">
            Full legal name
          </label>
          <input
            id={`${formId}-name`}
            type="text"
            required
            placeholder="e.g., Priya Deshmukh"
            value={form.name}
            onChange={(e) => updateField('name', e.target.value)}
            className={inputClass(errors.name)}
          />
          {errors.name && <p className="mt-1 text-xs text-[#b42318] dark:text-[#ff8d82]">{errors.name}</p>}
        </div>

        <div>
          <label htmlFor={`${formId}-dob`} className="mb-1.5 flex items-center justify-between text-xs font-medium text-[#5b6678] dark:text-[#98a3b8]">
            <span>Date of birth</span>
            {computedAge !== null && (
              <span className="font-mono-tabular text-[#2556e0] dark:text-[#6b93ff]">
                {computedAge} yrs
              </span>
            )}
          </label>
          <input
            id={`${formId}-dob`}
            type="date"
            required
            value={form.dob}
            onChange={(e) => updateField('dob', e.target.value)}
            className={inputClass(errors.dob)}
          />
          {errors.dob && <p className="mt-1 text-xs text-[#b42318] dark:text-[#ff8d82]">{errors.dob}</p>}
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label htmlFor={`${formId}-gender`} className="mb-1.5 block text-xs font-medium text-[#5b6678] dark:text-[#98a3b8]">
              Gender
            </label>
            <select
              id={`${formId}-gender`}
              value={form.gender}
              onChange={(e) => updateField('gender', e.target.value)}
              className={inputClass(errors.gender)}
            >
              {GENDERS.map((g) => (
                <option key={g} value={g}>
                  {g}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor={`${formId}-blood`} className="mb-1.5 block text-xs font-medium text-[#5b6678] dark:text-[#98a3b8]">
              Blood group
            </label>
            <select
              id={`${formId}-blood`}
              value={form.bloodGroup}
              onChange={(e) => updateField('bloodGroup', e.target.value)}
              className={inputClass(errors.bloodGroup)}
            >
              {BLOOD_GROUPS.map((bg) => (
                <option key={bg} value={bg}>
                  {bg}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div>
          <label htmlFor={`${formId}-phone`} className="mb-1.5 block text-xs font-medium text-[#5b6678] dark:text-[#98a3b8]">
            Mobile number
          </label>
          <input
            id={`${formId}-phone`}
            type="tel"
            required
            placeholder="+91 98450 00000"
            value={form.phone}
            onChange={(e) => updateField('phone', e.target.value)}
            className={inputClass(errors.phone)}
          />
          {errors.phone && <p className="mt-1 text-xs text-[#b42318] dark:text-[#ff8d82]">{errors.phone}</p>}
        </div>

        <div>
          <label htmlFor={`${formId}-email`} className="mb-1.5 block text-xs font-medium text-[#5b6678] dark:text-[#98a3b8]">
            Email address
          </label>
          <input
            id={`${formId}-email`}
            type="email"
            required
            placeholder="name@example.com"
            value={form.email}
            onChange={(e) => updateField('email', e.target.value)}
            className={inputClass(errors.email)}
          />
          {errors.email && <p className="mt-1 text-xs text-[#b42318] dark:text-[#ff8d82]">{errors.email}</p>}
        </div>

        <div>
          <label htmlFor={`${formId}-emergency`} className="mb-1.5 block text-xs font-medium text-[#5b6678] dark:text-[#98a3b8]">
            Emergency contact
          </label>
          <input
            id={`${formId}-emergency`}
            type="text"
            placeholder="Name & phone (optional)"
            value={form.emergencyContact || ''}
            onChange={(e) => updateField('emergencyContact', e.target.value)}
            className={inputClass()}
          />
        </div>

        <div>
          <label htmlFor={`${formId}-address`} className="mb-1.5 block text-xs font-medium text-[#5b6678] dark:text-[#98a3b8]">
            Residential address
          </label>
          <input
            id={`${formId}-address`}
            type="text"
            placeholder="Street, area, city (optional)"
            value={form.address || ''}
            onChange={(e) => updateField('address', e.target.value)}
            className={inputClass()}
          />
        </div>

        <div className="sm:col-span-2">
          <label htmlFor={`${formId}-history`} className="mb-1.5 block text-xs font-medium text-[#5b6678] dark:text-[#98a3b8]">
            Known allergies or medical conditions
          </label>
          <input
            id={`${formId}-history`}
            type="text"
            placeholder="e.g., Penicillin allergy, mild asthma, or leave blank"
            value={form.medicalHistory || ''}
            onChange={(e) => updateField('medicalHistory', e.target.value)}
            className={inputClass()}
          />
        </div>

        <div className="sm:col-span-2">
          <label htmlFor={`${formId}-pw`} className="mb-1.5 block text-xs font-medium text-[#5b6678] dark:text-[#98a3b8]">
            {mode === 'self' ? 'Create portal password (min. 8 characters)' : 'Initial patient portal password (min. 8 characters)'}
          </label>
          <div className="relative">
            <input
              id={`${formId}-pw`}
              type={showPw ? 'text' : 'password'}
              required
              autoComplete="new-password"
              placeholder="Minimum 8 characters"
              value={form.password || ''}
              onChange={(e) => updateField('password', e.target.value)}
              className={`${inputClass(errors.password)} pr-10`}
            />
            <button
              type="button"
              onClick={() => setShowPw((v) => !v)}
              aria-label={showPw ? 'Hide password' : 'Show password'}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-[#5b6678] hover:text-[#101828] dark:text-[#98a3b8] dark:hover:text-[#e8edf6]"
            >
              {showPw ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
            </button>
          </div>
          {errors.password && <p className="mt-1 text-xs text-[#b42318] dark:text-[#ff8d82]">{errors.password}</p>}
        </div>

        <div className="sm:col-span-2">
          <label className="flex cursor-pointer items-start gap-2.5 text-xs text-[#5b6678] dark:text-[#98a3b8]">
            <input
              type="checkbox"
              checked={form.consent}
              onChange={(e) => updateField('consent', e.target.checked)}
              className="mt-0.5 h-4 w-4 rounded border-[#dde3ec] text-[#2556e0] focus:ring-[#2556e0]"
            />
            <span>
              I consent to storing my electronic health record securely for appointment scheduling, prescriptions, and clinical billing.
            </span>
          </label>
          {errors.consent && <p className="mt-1 text-xs text-[#b42318] dark:text-[#ff8d82]">{errors.consent}</p>}
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-4 pt-1">
        <button
          type="submit"
          disabled={submitting}
          className="inline-flex items-center gap-2 rounded-lg bg-[#2556e0] px-5 py-2.5 text-sm font-medium text-white transition-colors hover:bg-[#1e46bd] disabled:opacity-60 whitespace-nowrap shrink-0 dark:bg-[#6b93ff] dark:text-[#0b0f17] dark:hover:bg-[#82a5ff]"
        >
          {submitting
            ? 'Saving record...'
            : mode === 'self'
              ? 'Complete patient registration'
              : 'Create patient record'}
        </button>
        {onSwitchToLogin && (
          <button
            type="button"
            onClick={onSwitchToLogin}
            className="text-xs font-medium text-[#2556e0] hover:underline dark:text-[#6b93ff]"
          >
            Already registered? Sign in
          </button>
        )}
      </div>
    </form>
  );
}
