import { useCallback, useEffect, useState } from 'react';
import { api } from './lib/api.ts';
import {
  CLINIC_SLOTS,
  DEPARTMENTS,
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
} from './shared/types.ts';
import { AuthModal } from './components/AuthModal.tsx';
import { LandingView } from './components/LandingView.tsx';
import { EmergencyModal, InvoiceModal, PrescriptionModal } from './components/Modals.tsx';
import { PortalView } from './components/PortalView.tsx';

interface ToastItem {
  id: number;
  message: string;
  isError: boolean;
}

const THEME_STORAGE_KEY = 'vitalis_theme_pref';

const DEFAULT_SUMMARY: PublicSummary = {
  doctors: [],
  departments: DEPARTMENTS,
  slots: CLINIC_SLOTS,
  stats: {
    registeredPatients: 0,
    specialistsCount: 3,
    dailySlotsCount: CLINIC_SLOTS.length,
  },
  adminClaimed: false,
};

export default function App() {
  const [summary, setSummary] = useState<PublicSummary>(DEFAULT_SUMMARY);
  // Bearer token and session user held strictly in React memory (never localStorage/sessionStorage)
  const [token, setToken] = useState<string | null>(null);
  const [portalData, setPortalData] = useState<PortalBootstrapData | null>(null);
  const [tab, setTab] = useState<string>('home');
  const [dark, setDark] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem(THEME_STORAGE_KEY);
      if (saved === 'dark') return true;
      if (saved === 'light') return false;
      return window.matchMedia('(prefers-color-scheme: dark)').matches;
    } catch {
      return false;
    }
  });
  const [authModal, setAuthModal] = useState<{
    open: boolean;
    role: UserRole;
    mode: 'login' | 'register';
  }>({ open: false, role: 'PATIENT', mode: 'login' });
  const [sosOpen, setSosOpen] = useState(false);
  const [activeInvoiceId, setActiveInvoiceId] = useState<string | null>(null);
  const [payingInvoice, setPayingInvoice] = useState(false);
  const [activeRx, setActiveRx] = useState<PrescriptionRecord | null>(null);
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  useEffect(() => {
    document.documentElement.classList.toggle('dark', dark);
    try {
      localStorage.setItem(THEME_STORAGE_KEY, dark ? 'dark' : 'light');
    } catch {
      // Ignore storage failures
    }
  }, [dark]);

  const notify = useCallback((message: string, isError = false) => {
    const id = Date.now() + Math.floor(Math.random() * 1000);
    setToasts((prev) => [...prev, { id, message, isError }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4500);
  }, []);

  const refreshPublicSummary = useCallback(async () => {
    try {
      const data = await api.getPublicSummary();
      setSummary(data);
    } catch (err) {
      console.error('Failed to load summary:', err);
    }
  }, []);

  const refreshPortal = useCallback(
    async (authToken: string) => {
      const data = await api.getPortalBootstrap(authToken);
      setPortalData(data);
    },
    [],
  );

  useEffect(() => {
    void refreshPublicSummary();
  }, [refreshPublicSummary]);

  const handleLogin = async (
    identifier: string,
    password: string,
    role: UserRole,
  ): Promise<string | null> => {
    try {
      const res = await api.login(identifier, password, role);
      setToken(res.token);
      await refreshPortal(res.token);
      setTab('home');
      setAuthModal((prev) => ({ ...prev, open: false }));
      notify(`Welcome, ${res.user.name}.`);
      return null;
    } catch (err: unknown) {
      return err instanceof Error ? err.message : 'Unable to sign in.';
    }
  };

  const handleClaimAdmin = async (payload: {
    name: string;
    email: string;
    password: string;
  }): Promise<string | null> => {
    try {
      const res = await api.claimAdmin(payload);
      setToken(res.token);
      await refreshPortal(res.token);
      await refreshPublicSummary();
      setTab('home');
      setAuthModal((prev) => ({ ...prev, open: false }));
      notify(`Administrator account active for ${res.user.name}.`);
      return null;
    } catch (err: unknown) {
      return err instanceof Error ? err.message : 'Could not claim administrator account.';
    }
  };

  const handleRegisterSelf = async (payload: RegistrationPayload) => {
    try {
      const res = await api.registerPatient(payload);
      await refreshPublicSummary();
      notify(`Registered ${res.patient.pid} (${res.patient.name}).`);
      return {
        ok: true,
        patient: res.patient,
        user: res.user,
        token: res.token,
      };
    } catch (err: unknown) {
      const eObj = err as Error & { errors?: Record<string, string> };
      const msg = eObj.message || 'Registration failed.';
      notify(msg, true);
      return {
        ok: false,
        errors: eObj.errors,
        errorMessage: msg,
      };
    }
  };

  const handleQuickEnterPortal = async (
    auth: { token: string; user: UserAccount; patient: PatientRecord },
    goToBook: boolean,
  ) => {
    setToken(auth.token);
    await refreshPortal(auth.token);
    setTab(goToBook ? 'book' : 'home');
    setAuthModal((prev) => ({ ...prev, open: false }));
    notify(`Signed in as ${auth.user.name}.`);
  };

  const handleLogout = async () => {
    if (token) {
      await api.logout(token).catch(() => {});
    }
    setToken(null);
    setPortalData(null);
    setTab('home');
    await refreshPublicSummary();
    notify('Signed out.');
  };

  const handleFetchAvailability = async (docCode: string, date: string): Promise<string[]> => {
    if (!token) return [];
    try {
      const res = await api.getAvailability(token, docCode, date);
      return res.bookedSlots;
    } catch {
      return [];
    }
  };

  const handleUpdateProfile = async (updates: {
    name: string;
    phone: string;
    bloodGroup: string;
    emergencyContact: string;
    address: string;
    medicalHistory: string;
  }): Promise<boolean> => {
    if (!token) return false;
    try {
      await api.updateProfile(token, updates);
      await refreshPortal(token);
      notify('Your profile and medical details were saved.');
      return true;
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Unable to update profile.', true);
      return false;
    }
  };

  const handleBookAppointment = async (payload: {
    pid?: string;
    docCode: string;
    date: string;
    slot: string;
    visitType: string;
    reason: string;
    notes?: string;
  }): Promise<boolean> => {
    if (!token) return false;
    try {
      const res = await api.bookAppointment(token, payload);
      await refreshPortal(token);
      setTab('home');
      notify(`Booked ${res.appointment.id} for ${payload.date} at ${payload.slot}.`);
      return true;
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Could not book appointment.', true);
      return false;
    }
  };

  const handleUpdateAppointmentStatus = async (id: string, status: 'Cancelled' | 'Completed') => {
    if (!token) return;
    try {
      await api.updateAppointmentStatus(token, id, status);
      await refreshPortal(token);
      notify(`${id} marked ${status.toLowerCase()}.`);
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Could not update appointment.', true);
    }
  };

  const handleIssuePrescription = async (payload: {
    appointmentId: string;
    diagnosis: string;
    meds: MedicineItem[];
    note: string;
  }): Promise<boolean> => {
    if (!token) return false;
    try {
      const res = await api.issuePrescription(token, payload);
      await refreshPortal(token);
      setTab('home');
      notify(`Prescription ${res.rx.id} attached to the patient record.`);
      return true;
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Could not issue prescription.', true);
      return false;
    }
  };

  const handleRegisterPatientStaff = async (payload: RegistrationPayload) => {
    if (!token) return { ok: false, errorMessage: 'Authentication required.' };
    try {
      const res = await api.registerPatientStaff(token, payload);
      await refreshPortal(token);
      await refreshPublicSummary();
      notify(`Registered ${res.patient.pid} (${res.patient.name}).`);
      return { ok: true, patient: res.patient };
    } catch (err: unknown) {
      const eObj = err as Error & { errors?: Record<string, string> };
      const msg = eObj.message || 'Could not register patient.';
      notify(msg, true);
      return { ok: false, errors: eObj.errors, errorMessage: msg };
    }
  };

  const handleCreateInvoice = async (payload: { pid: string; items: InvoiceLineItem[] }): Promise<boolean> => {
    if (!token) return false;
    try {
      const res = await api.createInvoice(token, payload);
      await refreshPortal(token);
      notify(`Invoice ${res.invoice.id} created.`);
      return true;
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Could not create invoice.', true);
      return false;
    }
  };

  const handlePayInvoice = async (invoiceId: string, method: string) => {
    if (!token) return;
    setPayingInvoice(true);
    try {
      const res = await api.payInvoice(token, invoiceId, method);
      await refreshPortal(token);
      notify(`Payment received. Receipt ${res.receiptNo}`);
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Payment failed.', true);
    } finally {
      setPayingInvoice(false);
    }
  };

  const handleCreateAccount = async (payload: {
    role: 'DOCTOR' | 'STAFF' | 'ADMIN';
    name: string;
    email: string;
    password: string;
    spec?: string;
    exp?: string;
    fee?: number;
  }): Promise<boolean> => {
    if (!token) return false;
    try {
      const res = await api.createStaffOrDoctor(token, payload);
      await refreshPortal(token);
      await refreshPublicSummary();
      notify(`Created ${res.user.role.toLowerCase()} account for ${res.user.name}.`);
      return true;
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Could not create account.', true);
      return false;
    }
  };

  const handleToggleUser = async (userId: string) => {
    if (!token) return;
    try {
      await api.toggleUserActive(token, userId);
      await refreshPortal(token);
      notify('Account status updated.');
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Could not update account.', true);
    }
  };

  const activeInvoice =
    activeInvoiceId && portalData
      ? portalData.invoices.find((i) => i.id === activeInvoiceId) ?? null
      : null;

  return (
    <>
      <div aria-live="polite" className="no-print fixed right-4 top-4 z-[99] grid max-w-sm gap-2">
        {toasts.map((t) => (
          <div
            key={t.id}
            className={`rounded-lg px-4 py-2.5 text-sm font-medium shadow-lg ${
              t.isError
                ? 'bg-[#b42318] text-white dark:bg-[#ff8d82] dark:text-[#0b0f17]'
                : 'bg-[#101828] text-white dark:bg-[#e8edf6] dark:text-[#0b0f17]'
            }`}
          >
            {t.message}
          </div>
        ))}
      </div>

      {token && portalData ? (
        <PortalView
          data={portalData}
          tab={tab}
          dark={dark}
          onChangeTab={setTab}
          onToggleTheme={() => setDark((d) => !d)}
          onLogout={handleLogout}
          onFetchAvailability={handleFetchAvailability}
          onUpdateProfile={handleUpdateProfile}
          onBookAppointment={handleBookAppointment}
          onUpdateAppointmentStatus={handleUpdateAppointmentStatus}
          onIssuePrescription={handleIssuePrescription}
          onRegisterPatientStaff={handleRegisterPatientStaff}
          onCreateInvoice={handleCreateInvoice}
          onCreateAccount={handleCreateAccount}
          onToggleUser={handleToggleUser}
          onShowInvoice={(inv) => setActiveInvoiceId(inv.id)}
          onShowRx={(rx) => setActiveRx(rx)}
        />
      ) : (
        <LandingView
          summary={summary}
          dark={dark}
          onToggleTheme={() => setDark((d) => !d)}
          onOpenPortal={(role, mode = 'login') => setAuthModal({ open: true, role, mode })}
          onOpenSos={() => setSosOpen(true)}
          onRegisterSelf={handleRegisterSelf}
          onQuickEnterPortal={handleQuickEnterPortal}
          onRecheckDatabase={refreshPublicSummary}
        />
      )}

      <AuthModal
        open={authModal.open}
        initialRole={authModal.role}
        initialMode={authModal.mode}
        adminClaimed={summary.adminClaimed}
        onClose={() => setAuthModal((prev) => ({ ...prev, open: false }))}
        onLogin={handleLogin}
        onRegisterSelf={handleRegisterSelf}
        onClaimAdmin={handleClaimAdmin}
        onQuickEnterPortal={handleQuickEnterPortal}
      />

      <EmergencyModal open={sosOpen} onClose={() => setSosOpen(false)} />
      <InvoiceModal
        invoice={activeInvoice}
        onClose={() => setActiveInvoiceId(null)}
        onPay={handlePayInvoice}
        paying={payingInvoice}
      />
      <PrescriptionModal rx={activeRx} onClose={() => setActiveRx(null)} />
    </>
  );
}
