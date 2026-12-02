import { useEffect, useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  Calendar,
  CheckCircle2,
  Clock,
  Edit3,
  FileText,
  LogOut,
  Moon,
  Plus,
  Receipt,
  Sun,
  Trash2,
  UserCheck,
  XCircle,
} from 'lucide-react';
import {
  BLOOD_GROUPS,
  CLINIC_SLOTS,
  VISIT_TYPES,
  formatCurrency,
  isoDateOffset,
  type AppointmentRecord,
  type InvoiceLineItem,
  type InvoiceRecord,
  type MedicineItem,
  type PatientRecord,
  type PortalBootstrapData,
  type PrescriptionRecord,
  type RegistrationPayload,
  type UserAccount,
  type UserRole,
} from '../shared/types.ts';
import { PatientRegistrationForm } from './PatientRegistrationForm.tsx';

const TABS_BY_ROLE: Record<UserRole, [string, string][]> = {
  PATIENT: [
    ['home', 'Overview & Profile'],
    ['book', 'Book a visit'],
    ['rx', 'Prescriptions'],
    ['bill', 'Billing'],
  ],
  DOCTOR: [
    ['home', 'Schedule'],
    ['write', 'Write prescription'],
    ['issued', 'Issued'],
  ],
  STAFF: [
    ['home', 'Front desk'],
    ['reg', 'Register patient'],
    ['book', 'Schedule a visit'],
    ['bill', 'Billing'],
  ],
  ADMIN: [
    ['home', 'Operations'],
    ['users', 'Accounts'],
    ['audit', 'Audit log'],
  ],
};

function StatusLabel({ status }: { status: string }) {
  if (status === 'Completed' || status === 'Paid' || status === 'Active') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#0a7a45] dark:text-[#5fdb9b]">
        <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
        {status}
      </span>
    );
  }
  if (status === 'Scheduled' || status === 'Unpaid') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#9a5b00] dark:text-[#f5bd5c]">
        <Clock className="h-3.5 w-3.5 shrink-0" />
        {status}
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#b42318] dark:text-[#ff8d82]">
      <XCircle className="h-3.5 w-3.5 shrink-0" />
      {status}
    </span>
  );
}

function MetricCard({ label, value }: { label: string; value: string | number }) {
  return (
    <div className="rounded-xl border border-[#dde3ec] bg-white px-5 py-4 dark:border-[#26304a] dark:bg-[#121826]">
      <div className="text-xs font-medium text-[#5b6678] dark:text-[#98a3b8]">{label}</div>
      <div className="font-display font-mono-tabular mt-1 text-2xl font-semibold text-[#101828] dark:text-[#e8edf6]">
        {value}
      </div>
    </div>
  );
}

export function PortalView({
  data,
  tab,
  dark,
  onChangeTab,
  onToggleTheme,
  onLogout,
  onFetchAvailability,
  onUpdateProfile,
  onBookAppointment,
  onUpdateAppointmentStatus,
  onIssuePrescription,
  onRegisterPatientStaff,
  onCreateInvoice,
  onCreateAccount,
  onToggleUser,
  onShowInvoice,
  onShowRx,
}: {
  data: PortalBootstrapData;
  tab: string;
  dark: boolean;
  onChangeTab: (nextTab: string) => void;
  onToggleTheme: () => void;
  onLogout: () => void;
  onFetchAvailability: (docCode: string, date: string) => Promise<string[]>;
  onUpdateProfile: (updates: {
    name: string;
    phone: string;
    bloodGroup: string;
    emergencyContact: string;
    address: string;
    medicalHistory: string;
  }) => Promise<boolean>;
  onBookAppointment: (payload: {
    pid?: string;
    docCode: string;
    date: string;
    slot: string;
    visitType: string;
    reason: string;
    notes?: string;
  }) => Promise<boolean>;
  onUpdateAppointmentStatus: (id: string, status: 'Cancelled' | 'Completed') => Promise<void>;
  onIssuePrescription: (payload: {
    appointmentId: string;
    diagnosis: string;
    meds: MedicineItem[];
    note: string;
  }) => Promise<boolean>;
  onRegisterPatientStaff: (payload: RegistrationPayload) => Promise<{
    ok: boolean;
    errors?: Record<string, string>;
    errorMessage?: string;
    patient?: PatientRecord;
  }>;
  onCreateInvoice: (payload: { pid: string; items: InvoiceLineItem[] }) => Promise<boolean>;
  onCreateAccount: (payload: {
    role: 'DOCTOR' | 'STAFF' | 'ADMIN';
    name: string;
    email: string;
    password: string;
    spec?: string;
    exp?: string;
    fee?: number;
  }) => Promise<boolean>;
  onToggleUser: (userId: string) => Promise<void>;
  onShowInvoice: (inv: InvoiceRecord) => void;
  onShowRx: (rx: PrescriptionRecord) => void;
}) {
  const { user: me, patient: myPatient, doctors, patients, appointments, prescriptions, invoices, users, auditLogs } = data;
  const tabs = TABS_BY_ROLE[me.role];
  const activeTab = tabs.some(([k]) => k === tab) ? tab : 'home';

  // Profile Edit State (Patient)
  const [editingProfile, setEditingProfile] = useState(false);
  const [profName, setProfName] = useState(myPatient?.name || me.name);
  const [profPhone, setProfPhone] = useState(myPatient?.phone || '');
  const [profBlood, setProfBlood] = useState(myPatient?.bloodGroup || 'O+');
  const [profEmergency, setProfEmergency] = useState(myPatient?.emergencyContact || '');
  const [profAddress, setProfAddress] = useState(myPatient?.address || '');
  const [profHistory, setProfHistory] = useState(myPatient?.medicalHistory || '');
  const [savingProfile, setSavingProfile] = useState(false);

  useEffect(() => {
    if (myPatient) {
      setProfName(myPatient.name);
      setProfPhone(myPatient.phone);
      setProfBlood(myPatient.bloodGroup);
      setProfEmergency(myPatient.emergencyContact);
      setProfAddress(myPatient.address);
      setProfHistory(myPatient.medicalHistory);
    }
  }, [myPatient]);

  // Booking State
  const [selectedPid, setSelectedPid] = useState(patients[0]?.pid || '');
  const [selectedDocCode, setSelectedDocCode] = useState(doctors[0]?.docCode || 'DOC-101');
  const [bookDate, setBookDate] = useState(isoDateOffset(0));
  const [selectedSlot, setSelectedSlot] = useState('');
  const [visitType, setVisitType] = useState(VISIT_TYPES[0]);
  const [bookReason, setBookReason] = useState('');
  const [bookNotes, setBookNotes] = useState('');
  const [bookedSlots, setBookedSlots] = useState<string[]>([]);
  const [loadingSlots, setLoadingSlots] = useState(false);
  const [bookingBusy, setBookingBusy] = useState(false);

  useEffect(() => {
    if (!selectedPid && patients[0]?.pid) {
      setSelectedPid(patients[0].pid);
    }
  }, [patients, selectedPid]);

  useEffect(() => {
    if (activeTab !== 'book' || !selectedDocCode || !bookDate) return;
    let cancelled = false;
    setLoadingSlots(true);
    onFetchAvailability(selectedDocCode, bookDate)
      .then((slots) => {
        if (!cancelled) {
          setBookedSlots(slots);
          if (slots.includes(selectedSlot)) {
            setSelectedSlot('');
          }
        }
      })
      .finally(() => {
        if (!cancelled) setLoadingSlots(false);
      });
    return () => {
      cancelled = true;
    };
  }, [activeTab, selectedDocCode, bookDate, appointments.length]);

  // Doctor Rx State
  const scheduledDoctorApts = appointments.filter((a) => a.docCode === me.docCode && a.status === 'Scheduled');
  const [rxAptId, setRxAptId] = useState(scheduledDoctorApts[0]?.id || '');
  const [rxDx, setRxDx] = useState('');
  const [rxNote, setRxNote] = useState('');
  const [rxMeds, setRxMeds] = useState<MedicineItem[]>([
    { name: '', dose: '', frequency: '', duration: '' },
  ]);

  useEffect(() => {
    if (!rxAptId && scheduledDoctorApts[0]?.id) {
      setRxAptId(scheduledDoctorApts[0].id);
    }
  }, [scheduledDoctorApts, rxAptId]);

  // Staff Invoice Creation State
  const [invPid, setInvPid] = useState(patients[0]?.pid || '');
  const [invItems, setInvItems] = useState<InvoiceLineItem[]>([
    { description: 'Specialist consultation', category: 'Consultation', amount: 800 },
    { description: 'Diagnostics & lab screening', category: 'Lab', amount: 450 },
  ]);

  // Admin Create Account State
  const [newAccRole, setNewAccRole] = useState<'DOCTOR' | 'STAFF' | 'ADMIN'>('DOCTOR');
  const [newAccName, setNewAccName] = useState('');
  const [newAccEmail, setNewAccEmail] = useState('');
  const [newAccPw, setNewAccPw] = useState('');
  const [newAccSpec, setNewAccSpec] = useState('Cardiology');
  const [newAccExp, setNewAccExp] = useState('8 years');
  const [newAccFee, setNewAccFee] = useState('800');
  const [creatingAcc, setCreatingAcc] = useState(false);

  const inputCls =
    'w-full rounded-lg border border-[#dde3ec] bg-[#f6f8fb] px-3 py-2 text-sm text-[#101828] focus-visible:outline-2 focus-visible:outline-[#2556e0] dark:border-[#26304a] dark:bg-[#182033] dark:text-[#e8edf6] dark:focus-visible:outline-[#6b93ff]';

  const handleProfileSave = async (e: FormEvent) => {
    e.preventDefault();
    setSavingProfile(true);
    try {
      const ok = await onUpdateProfile({
        name: profName,
        phone: profPhone,
        bloodGroup: profBlood,
        emergencyContact: profEmergency,
        address: profAddress,
        medicalHistory: profHistory,
      });
      if (ok) setEditingProfile(false);
    } finally {
      setSavingProfile(false);
    }
  };

  const handleBookSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!selectedSlot) return;
    setBookingBusy(true);
    try {
      const ok = await onBookAppointment({
        pid: me.role === 'PATIENT' ? me.pid || undefined : selectedPid,
        docCode: selectedDocCode,
        date: bookDate,
        slot: selectedSlot,
        visitType,
        reason: bookReason,
        notes: bookNotes,
      });
      if (ok) {
        setSelectedSlot('');
        setBookReason('');
        setBookNotes('');
      }
    } finally {
      setBookingBusy(false);
    }
  };

  const bookingPatient: PatientRecord | null =
    me.role === 'PATIENT'
      ? myPatient
      : patients.find((p) => p.pid === selectedPid) || patients[0] || null;
  const bookingDoctor = doctors.find((d) => d.docCode === selectedDocCode) || doctors[0];

  const renderBookingSection = (allowPatientPick: boolean) => (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
      <div className="lg:col-span-8">
        <form
          onSubmit={handleBookSubmit}
          className="rounded-xl border border-[#dde3ec] bg-white p-6 dark:border-[#26304a] dark:bg-[#121826]"
        >
          <h2 className="font-display text-2xl font-semibold text-[#101828] dark:text-[#e8edf6]">
            Schedule a specialist visit
          </h2>
          <p className="mt-1 text-sm text-[#5b6678] dark:text-[#98a3b8]">
            Select a doctor, date, and open clinic slot. Booked slots are locked automatically.
          </p>

          <div className="mt-5 grid grid-cols-1 gap-4 sm:grid-cols-2">
            {allowPatientPick && (
              <div className="sm:col-span-2">
                <label className="mb-1.5 block text-xs font-medium text-[#5b6678] dark:text-[#98a3b8]">
                  Select registered patient
                </label>
                <select
                  value={selectedPid}
                  onChange={(e) => setSelectedPid(e.target.value)}
                  className={inputCls}
                >
                  {patients.map((p) => (
                    <option key={p.pid} value={p.pid}>
                      {p.pid} · {p.name} ({p.phone})
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div>
              <label className="mb-1.5 block text-xs font-medium text-[#5b6678] dark:text-[#98a3b8]">
                Specialist
              </label>
              <select
                value={selectedDocCode}
                onChange={(e) => {
                  setSelectedDocCode(e.target.value);
                  setSelectedSlot('');
                }}
                className={inputCls}
              >
                {doctors.map((d) => (
                  <option key={d.docCode} value={d.docCode || ''}>
                    {d.name} ({d.spec}) · {formatCurrency(d.fee ?? 0)}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-medium text-[#5b6678] dark:text-[#98a3b8]">
                Appointment date
              </label>
              <input
                type="date"
                min={isoDateOffset(0)}
                value={bookDate}
                onChange={(e) => {
                  setBookDate(e.target.value);
                  setSelectedSlot('');
                }}
                className={inputCls}
                required
              />
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-medium text-[#5b6678] dark:text-[#98a3b8]">
                Consultation type
              </label>
              <select
                value={visitType}
                onChange={(e) => setVisitType(e.target.value)}
                className={inputCls}
              >
                {VISIT_TYPES.map((vt) => (
                  <option key={vt} value={vt}>
                    {vt}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-medium text-[#5b6678] dark:text-[#98a3b8]">
                Reason for visit
              </label>
              <input
                type="text"
                required
                placeholder="e.g., Chest discomfort or follow-up ECG"
                value={bookReason}
                onChange={(e) => setBookReason(e.target.value)}
                className={inputCls}
              />
            </div>

            <div className="sm:col-span-2">
              <div className="mb-2 flex items-center justify-between">
                <span className="text-xs font-medium text-[#5b6678] dark:text-[#98a3b8]">
                  Available clinic time slots
                </span>
                {loadingSlots && (
                  <span className="text-xs text-[#5b6678] dark:text-[#98a3b8]">Checking availability...</span>
                )}
              </div>
              <div className="grid grid-cols-3 gap-2 sm:grid-cols-4">
                {CLINIC_SLOTS.map((slot) => {
                  const isTaken = bookedSlots.includes(slot);
                  const isPicked = selectedSlot === slot;
                  return (
                    <button
                      key={slot}
                      type="button"
                      disabled={isTaken}
                      onClick={() => setSelectedSlot(slot)}
                      className={`rounded-lg border px-2.5 py-2 text-xs font-medium transition-colors whitespace-nowrap ${
                        isTaken
                          ? 'cursor-not-allowed border-[#dde3ec] bg-[#f6f8fb] text-[#5b6678]/50 line-through dark:border-[#26304a] dark:bg-[#182033] dark:text-[#98a3b8]/40'
                          : isPicked
                            ? 'border-[#2556e0] bg-[#2556e0] text-white dark:border-[#6b93ff] dark:bg-[#6b93ff] dark:text-[#0b0f17]'
                            : 'border-[#dde3ec] bg-white text-[#101828] hover:border-[#2556e0] hover:bg-[#e8eefd]/50 dark:border-[#26304a] dark:bg-[#121826] dark:text-[#e8edf6] dark:hover:border-[#6b93ff]'
                      }`}
                    >
                      {slot}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="sm:col-span-2">
              <label className="mb-1.5 block text-xs font-medium text-[#5b6678] dark:text-[#98a3b8]">
                Additional symptoms or notes for doctor (optional)
              </label>
              <input
                type="text"
                placeholder="Duration of symptoms, current medications, etc."
                value={bookNotes}
                onChange={(e) => setBookNotes(e.target.value)}
                className={inputCls}
              />
            </div>
          </div>

          <div className="mt-6 flex flex-wrap items-center justify-between gap-4 border-t border-[#dde3ec] pt-5 dark:border-[#26304a]">
            <div className="text-xs text-[#5b6678] dark:text-[#98a3b8]">
              Consultation fee:{' '}
              <span className="font-mono-tabular font-semibold text-[#101828] dark:text-[#e8edf6]">
                {formatCurrency(bookingDoctor?.fee ?? 800)}
              </span>
            </div>
            <button
              type="submit"
              disabled={!selectedSlot || bookingBusy || !bookReason.trim()}
              className="inline-flex items-center gap-2 rounded-lg bg-[#2556e0] px-5 py-2.5 text-sm font-medium text-white transition-colors hover:bg-[#1e46bd] disabled:cursor-not-allowed disabled:opacity-50 whitespace-nowrap shrink-0 dark:bg-[#6b93ff] dark:text-[#0b0f17]"
            >
              <Calendar className="h-4 w-4" />
              {bookingBusy ? 'Booking...' : selectedSlot ? `Confirm ${selectedSlot}` : 'Select a time slot'}
            </button>
          </div>
        </form>
      </div>

      <div className="lg:col-span-4">
        <div className="rounded-xl border border-[#dde3ec] bg-white p-6 dark:border-[#26304a] dark:bg-[#121826]">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-base font-semibold text-[#101828] dark:text-[#e8edf6]">
              Patient details on booking
            </h3>
            <UserCheck className="h-4 w-4 text-[#2556e0] dark:text-[#6b93ff]" />
          </div>
          <p className="mt-1 text-xs text-[#5b6678] dark:text-[#98a3b8]">
            These verified details will be attached to your specialist visit.
          </p>

          {bookingPatient ? (
            <dl className="mt-4 space-y-3 border-t border-[#dde3ec] pt-4 text-sm dark:border-[#26304a]">
              <div>
                <dt className="text-xs text-[#5b6678] dark:text-[#98a3b8]">Patient ID</dt>
                <dd className="font-mono-tabular font-semibold text-[#2556e0] dark:text-[#6b93ff]">
                  {bookingPatient.pid}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-[#5b6678] dark:text-[#98a3b8]">Full name</dt>
                <dd className="font-semibold text-[#101828] dark:text-[#e8edf6]">{bookingPatient.name}</dd>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <dt className="text-xs text-[#5b6678] dark:text-[#98a3b8]">Age / Gender</dt>
                  <dd className="text-[#101828] dark:text-[#e8edf6]">
                    {bookingPatient.age} yrs · {bookingPatient.gender}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-[#5b6678] dark:text-[#98a3b8]">Blood group</dt>
                  <dd className="font-mono-tabular font-semibold text-[#101828] dark:text-[#e8edf6]">
                    {bookingPatient.bloodGroup}
                  </dd>
                </div>
              </div>
              <div>
                <dt className="text-xs text-[#5b6678] dark:text-[#98a3b8]">Contact phone</dt>
                <dd className="font-mono-tabular text-[#101828] dark:text-[#e8edf6]">{bookingPatient.phone}</dd>
              </div>
              <div>
                <dt className="text-xs text-[#5b6678] dark:text-[#98a3b8]">Email</dt>
                <dd className="truncate text-[#101828] dark:text-[#e8edf6]">{bookingPatient.email}</dd>
              </div>
              <div>
                <dt className="text-xs text-[#5b6678] dark:text-[#98a3b8]">Allergies &amp; medical history</dt>
                <dd className="mt-0.5 text-xs leading-relaxed text-[#101828] dark:text-[#e8edf6]">
                  {bookingPatient.medicalHistory}
                </dd>
              </div>
            </dl>
          ) : (
            <p className="mt-4 text-xs text-[#5b6678] dark:text-[#98a3b8]">No patient record selected.</p>
          )}
        </div>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-[#f6f8fb] dark:bg-[#0b0f17]">
      <header className="sticky top-0 z-20 border-b border-[#dde3ec] bg-white/90 backdrop-blur-md dark:border-[#26304a] dark:bg-[#121826]/90">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-8 px-6 py-3.5">
          <div className="flex items-center gap-2.5 text-lg font-semibold tracking-tight text-[#101828] whitespace-nowrap shrink-0 dark:text-[#e8edf6]">
            <span aria-hidden="true" className="relative inline-block h-7 w-7 rounded-lg bg-[#2556e0] dark:bg-[#6b93ff]">
              <span className="absolute left-1/2 top-1/2 h-1 w-4 -translate-x-1/2 -translate-y-1/2 rounded-xs bg-white dark:bg-[#0b0f17]" />
              <span className="absolute left-1/2 top-1/2 h-4 w-1 -translate-x-1/2 -translate-y-1/2 rounded-xs bg-white dark:bg-[#0b0f17]" />
            </span>
            <span className="font-display">Vitalis Health</span>
          </div>

          <nav aria-label="Portal sections" className="hidden items-center gap-6 md:flex">
            {tabs.map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => onChangeTab(key)}
                className={`text-sm font-medium transition-colors whitespace-nowrap shrink-0 ${
                  activeTab === key
                    ? 'text-[#2556e0] underline underline-offset-4 dark:text-[#6b93ff]'
                    : 'text-[#5b6678] hover:text-[#101828] dark:text-[#98a3b8] dark:hover:text-[#e8edf6]'
                }`}
              >
                {label}
              </button>
            ))}
          </nav>

          <div className="flex items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={onToggleTheme}
              aria-label={dark ? 'Switch to light mode' : 'Switch to dark mode'}
              className="rounded-lg border border-[#dde3ec] p-2 text-[#5b6678] hover:bg-[#f6f8fb] dark:border-[#26304a] dark:text-[#98a3b8] dark:hover:bg-[#182033]"
            >
              {dark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>
            <button
              type="button"
              onClick={onLogout}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#dde3ec] px-3 py-2 text-xs font-medium text-[#101828] transition-colors hover:bg-[#f6f8fb] whitespace-nowrap shrink-0 dark:border-[#26304a] dark:text-[#e8edf6] dark:hover:bg-[#182033]"
            >
              <LogOut className="h-3.5 w-3.5" />
              Sign out
            </button>
          </div>
        </div>

        {/* Mobile tab strip */}
        <div className="flex gap-1 overflow-x-auto border-t border-[#dde3ec] px-4 py-2 md:hidden dark:border-[#26304a]">
          {tabs.map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => onChangeTab(key)}
              className={`rounded-md px-3 py-1.5 text-xs font-medium whitespace-nowrap shrink-0 ${
                activeTab === key
                  ? 'bg-[#2556e0] text-white dark:bg-[#6b93ff] dark:text-[#0b0f17]'
                  : 'text-[#5b6678] dark:text-[#98a3b8]'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-6 py-8">
        {/* Authenticated Identity Strip */}
        <div className="mb-6 flex flex-wrap items-center justify-between gap-4 border-b border-[#dde3ec] pb-5 dark:border-[#26304a]">
          <div>
            <div className="text-xs font-medium text-[#5b6678] dark:text-[#98a3b8]">
              {me.role[0] + me.role.slice(1).toLowerCase()} portal
              {me.pid ? ` · ${me.pid}` : me.docCode ? ` · ${me.docCode}` : ''}
              {` · ${me.email}`}
            </div>
            <h1 className="font-display mt-1 text-3xl font-semibold text-[#101828] dark:text-[#e8edf6]">
              Welcome, {me.name}
            </h1>
          </div>
          {me.role === 'PATIENT' && activeTab !== 'book' && (
            <button
              type="button"
              onClick={() => onChangeTab('book')}
              className="inline-flex items-center gap-2 rounded-lg bg-[#2556e0] px-4 py-2.5 text-sm font-medium text-white hover:bg-[#1e46bd] whitespace-nowrap shrink-0 dark:bg-[#6b93ff] dark:text-[#0b0f17]"
            >
              <Calendar className="h-4 w-4" />
              Book an appointment
            </button>
          )}
        </div>

        {/* PATIENT PORTAL */}
        {me.role === 'PATIENT' && activeTab === 'home' && (
          <div className="space-y-8">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <MetricCard label="Patient ID" value={myPatient?.pid || me.pid || '—'} />
              <MetricCard
                label="Scheduled visits"
                value={appointments.filter((a) => a.status === 'Scheduled').length}
              />
              <MetricCard label="Prescriptions" value={prescriptions.length} />
              <MetricCard
                label="Unpaid balance"
                value={formatCurrency(
                  invoices.filter((i) => !i.paid).reduce((s, i) => s + i.total, 0),
                )}
              />
            </div>

            {/* Verified User Details Card */}
            {myPatient && (
              <section className="rounded-xl border border-[#dde3ec] bg-white p-6 dark:border-[#26304a] dark:bg-[#121826]">
                <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#dde3ec] pb-4 dark:border-[#26304a]">
                  <div>
                    <h2 className="font-display text-xl font-semibold text-[#101828] dark:text-[#e8edf6]">
                      My profile &amp; medical details
                    </h2>
                    <p className="mt-0.5 text-xs text-[#5b6678] dark:text-[#98a3b8]">
                      Registered on {myPatient.registeredOn} · Shared with your consulting specialist when booking
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setEditingProfile((v) => !v)}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-[#dde3ec] px-3.5 py-2 text-xs font-medium text-[#101828] hover:bg-[#f6f8fb] whitespace-nowrap shrink-0 dark:border-[#26304a] dark:text-[#e8edf6] dark:hover:bg-[#182033]"
                  >
                    <Edit3 className="h-3.5 w-3.5" />
                    {editingProfile ? 'Cancel editing' : 'Edit my details'}
                  </button>
                </div>

                {editingProfile ? (
                  <form onSubmit={handleProfileSave} className="mt-5 grid grid-cols-1 gap-4 sm:grid-cols-2">
                    <div>
                      <label className="mb-1.5 block text-xs font-medium text-[#5b6678] dark:text-[#98a3b8]">
                        Full legal name
                      </label>
                      <input
                        type="text"
                        required
                        value={profName}
                        onChange={(e) => setProfName(e.target.value)}
                        className={inputCls}
                      />
                    </div>
                    <div>
                      <label className="mb-1.5 block text-xs font-medium text-[#5b6678] dark:text-[#98a3b8]">
                        Mobile number
                      </label>
                      <input
                        type="tel"
                        required
                        value={profPhone}
                        onChange={(e) => setProfPhone(e.target.value)}
                        className={inputCls}
                      />
                    </div>
                    <div>
                      <label className="mb-1.5 block text-xs font-medium text-[#5b6678] dark:text-[#98a3b8]">
                        Blood group
                      </label>
                      <select
                        value={profBlood}
                        onChange={(e) => setProfBlood(e.target.value)}
                        className={inputCls}
                      >
                        {BLOOD_GROUPS.map((bg) => (
                          <option key={bg} value={bg}>
                            {bg}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="mb-1.5 block text-xs font-medium text-[#5b6678] dark:text-[#98a3b8]">
                        Emergency contact
                      </label>
                      <input
                        type="text"
                        value={profEmergency}
                        onChange={(e) => setProfEmergency(e.target.value)}
                        placeholder="Name & phone"
                        className={inputCls}
                      />
                    </div>
                    <div className="sm:col-span-2">
                      <label className="mb-1.5 block text-xs font-medium text-[#5b6678] dark:text-[#98a3b8]">
                        Residential address
                      </label>
                      <input
                        type="text"
                        value={profAddress}
                        onChange={(e) => setProfAddress(e.target.value)}
                        placeholder="Street, area, city"
                        className={inputCls}
                      />
                    </div>
                    <div className="sm:col-span-2">
                      <label className="mb-1.5 block text-xs font-medium text-[#5b6678] dark:text-[#98a3b8]">
                        Known allergies &amp; medical history
                      </label>
                      <input
                        type="text"
                        value={profHistory}
                        onChange={(e) => setProfHistory(e.target.value)}
                        className={inputCls}
                      />
                    </div>
                    <div className="sm:col-span-2 flex justify-end gap-3 pt-2">
                      <button
                        type="submit"
                        disabled={savingProfile}
                        className="rounded-lg bg-[#2556e0] px-4 py-2 text-sm font-medium text-white hover:bg-[#1e46bd] disabled:opacity-60 dark:bg-[#6b93ff] dark:text-[#0b0f17]"
                      >
                        {savingProfile ? 'Saving...' : 'Save profile changes'}
                      </button>
                    </div>
                  </form>
                ) : (
                  <dl className="mt-5 grid grid-cols-1 gap-x-6 gap-y-4 text-sm sm:grid-cols-2 lg:grid-cols-4">
                    <div>
                      <dt className="text-xs text-[#5b6678] dark:text-[#98a3b8]">Patient ID</dt>
                      <dd className="mt-0.5 font-mono-tabular font-semibold text-[#2556e0] dark:text-[#6b93ff]">
                        {myPatient.pid}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-xs text-[#5b6678] dark:text-[#98a3b8]">Full name</dt>
                      <dd className="mt-0.5 font-semibold text-[#101828] dark:text-[#e8edf6]">{myPatient.name}</dd>
                    </div>
                    <div>
                      <dt className="text-xs text-[#5b6678] dark:text-[#98a3b8]">Date of birth &amp; age</dt>
                      <dd className="mt-0.5 font-mono-tabular text-[#101828] dark:text-[#e8edf6]">
                        {myPatient.dob} ({myPatient.age} yrs)
                      </dd>
                    </div>
                    <div>
                      <dt className="text-xs text-[#5b6678] dark:text-[#98a3b8]">Gender &amp; blood group</dt>
                      <dd className="mt-0.5 text-[#101828] dark:text-[#e8edf6]">
                        {myPatient.gender} · <span className="font-mono-tabular font-semibold">{myPatient.bloodGroup}</span>
                      </dd>
                    </div>
                    <div>
                      <dt className="text-xs text-[#5b6678] dark:text-[#98a3b8]">Mobile phone</dt>
                      <dd className="mt-0.5 font-mono-tabular text-[#101828] dark:text-[#e8edf6]">{myPatient.phone}</dd>
                    </div>
                    <div>
                      <dt className="text-xs text-[#5b6678] dark:text-[#98a3b8]">Email address</dt>
                      <dd className="mt-0.5 truncate text-[#101828] dark:text-[#e8edf6]">{myPatient.email}</dd>
                    </div>
                    <div>
                      <dt className="text-xs text-[#5b6678] dark:text-[#98a3b8]">Emergency contact</dt>
                      <dd className="mt-0.5 text-[#101828] dark:text-[#e8edf6]">
                        {myPatient.emergencyContact || 'Not provided'}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-xs text-[#5b6678] dark:text-[#98a3b8]">Address</dt>
                      <dd className="mt-0.5 text-[#101828] dark:text-[#e8edf6]">
                        {myPatient.address || 'Not provided'}
                      </dd>
                    </div>
                    <div className="sm:col-span-2 lg:col-span-4 border-t border-[#dde3ec] pt-3 dark:border-[#26304a]">
                      <dt className="text-xs text-[#5b6678] dark:text-[#98a3b8]">Allergies &amp; medical history</dt>
                      <dd className="mt-1 text-sm text-[#101828] dark:text-[#e8edf6]">{myPatient.medicalHistory}</dd>
                    </div>
                  </dl>
                )}
              </section>
            )}

            {/* Appointments List */}
            <section className="rounded-xl border border-[#dde3ec] bg-white p-6 dark:border-[#26304a] dark:bg-[#121826]">
              <div className="flex items-center justify-between gap-4">
                <h2 className="font-display text-xl font-semibold text-[#101828] dark:text-[#e8edf6]">
                  Your appointments
                </h2>
                <button
                  type="button"
                  onClick={() => onChangeTab('book')}
                  className="text-xs font-medium text-[#2556e0] hover:underline dark:text-[#6b93ff]"
                >
                  Schedule new visit
                </button>
              </div>
              {appointments.length === 0 ? (
                <div className="mt-4 border-t border-[#dde3ec] py-8 text-center dark:border-[#26304a]">
                  <p className="text-sm text-[#5b6678] dark:text-[#98a3b8]">
                    You have no appointments scheduled yet.
                  </p>
                  <button
                    type="button"
                    onClick={() => onChangeTab('book')}
                    className="mt-3 rounded-lg bg-[#2556e0] px-4 py-2 text-xs font-medium text-white dark:bg-[#6b93ff] dark:text-[#0b0f17]"
                  >
                    Book first appointment
                  </button>
                </div>
              ) : (
                <div className="mt-4 overflow-x-auto">
                  <table className="w-full text-left text-sm">
                    <thead className="border-b border-[#dde3ec] text-xs text-[#5b6678] dark:border-[#26304a] dark:text-[#98a3b8]">
                      <tr>
                        <th className="py-2.5 pr-4 font-medium">ID</th>
                        <th className="py-2.5 pr-4 font-medium">Specialist</th>
                        <th className="py-2.5 pr-4 font-medium">Date &amp; Slot</th>
                        <th className="py-2.5 pr-4 font-medium">Type &amp; Reason</th>
                        <th className="py-2.5 pr-4 font-medium">Status</th>
                        <th className="py-2.5 text-right font-medium">Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#dde3ec] dark:divide-[#26304a]">
                      {appointments.map((apt) => (
                        <tr key={apt.id}>
                          <td className="py-3 pr-4 font-mono-tabular text-xs font-semibold text-[#101828] dark:text-[#e8edf6]">
                            {apt.id}
                          </td>
                          <td className="py-3 pr-4">
                            <div className="font-semibold text-[#101828] dark:text-[#e8edf6]">{apt.doctorName}</div>
                            <div className="text-xs text-[#5b6678] dark:text-[#98a3b8]">{apt.spec}</div>
                          </td>
                          <td className="py-3 pr-4 font-mono-tabular text-xs text-[#101828] dark:text-[#e8edf6]">
                            {apt.date} · {apt.slot}
                          </td>
                          <td className="py-3 pr-4">
                            <div className="text-xs font-medium text-[#101828] dark:text-[#e8edf6]">{apt.visitType}</div>
                            <div className="text-xs text-[#5b6678] dark:text-[#98a3b8]">{apt.reason}</div>
                          </td>
                          <td className="py-3 pr-4">
                            <StatusLabel status={apt.status} />
                          </td>
                          <td className="py-3 text-right">
                            {apt.status === 'Scheduled' && (
                              <button
                                type="button"
                                onClick={() => onUpdateAppointmentStatus(apt.id, 'Cancelled')}
                                className="text-xs font-medium text-[#b42318] hover:underline dark:text-[#ff8d82]"
                              >
                                Cancel
                              </button>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          </div>
        )}

        {me.role === 'PATIENT' && activeTab === 'book' && renderBookingSection(false)}

        {((me.role === 'PATIENT' && activeTab === 'rx') || (me.role === 'DOCTOR' && activeTab === 'issued')) && (
          <section className="rounded-xl border border-[#dde3ec] bg-white p-6 dark:border-[#26304a] dark:bg-[#121826]">
            <h2 className="font-display text-xl font-semibold text-[#101828] dark:text-[#e8edf6]">
              Digital prescriptions
            </h2>
            {prescriptions.length === 0 ? (
              <p className="mt-4 text-sm text-[#5b6678] dark:text-[#98a3b8]">No prescriptions recorded yet.</p>
            ) : (
              <div className="mt-4 divide-y divide-[#dde3ec] dark:divide-[#26304a]">
                {prescriptions.map((rx) => (
                  <div key={rx.id} className="flex flex-wrap items-center justify-between gap-4 py-4">
                    <div>
                      <div className="font-semibold text-[#101828] dark:text-[#e8edf6]">
                        {rx.diagnosis}
                      </div>
                      <div className="mt-0.5 text-xs text-[#5b6678] dark:text-[#98a3b8]">
                        <span className="font-mono-tabular">{rx.id}</span> · {rx.doctorName} · Patient: {rx.patientName} · {rx.date}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => onShowRx(rx)}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-[#dde3ec] px-3.5 py-2 text-xs font-medium text-[#101828] hover:bg-[#f6f8fb] whitespace-nowrap shrink-0 dark:border-[#26304a] dark:text-[#e8edf6] dark:hover:bg-[#182033]"
                    >
                      <FileText className="h-3.5 w-3.5" />
                      View &amp; print
                    </button>
                  </div>
                ))}
              </div>
            )}
          </section>
        )}

        {(me.role === 'PATIENT' || me.role === 'STAFF') && activeTab === 'bill' && (
          <div className="space-y-6">
            {me.role === 'STAFF' && (
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  const ok = await onCreateInvoice({ pid: invPid, items: invItems });
                  if (ok) {
                    setInvItems([{ description: 'Specialist consultation', category: 'Consultation', amount: 800 }]);
                  }
                }}
                className="rounded-xl border border-[#dde3ec] bg-white p-6 dark:border-[#26304a] dark:bg-[#121826]"
              >
                <h2 className="font-display text-xl font-semibold text-[#101828] dark:text-[#e8edf6]">
                  Generate itemised invoice
                </h2>
                <div className="mt-4 grid gap-4">
                  <div className="max-w-sm">
                    <label className="mb-1.5 block text-xs font-medium text-[#5b6678] dark:text-[#98a3b8]">
                      Patient
                    </label>
                    <select value={invPid} onChange={(e) => setInvPid(e.target.value)} className={inputCls}>
                      {patients.map((p) => (
                        <option key={p.pid} value={p.pid}>
                          {p.pid} · {p.name}
                        </option>
                      ))}
                    </select>
                  </div>

                  {invItems.map((item, idx) => (
                    <div key={idx} className="grid grid-cols-1 gap-3 sm:grid-cols-12">
                      <input
                        type="text"
                        placeholder="Line item description"
                        value={item.description}
                        onChange={(e) => {
                          const next = [...invItems];
                          next[idx] = { ...item, description: e.target.value };
                          setInvItems(next);
                        }}
                        className={`${inputCls} sm:col-span-6`}
                        required
                      />
                      <select
                        value={item.category}
                        onChange={(e) => {
                          const next = [...invItems];
                          next[idx] = { ...item, category: e.target.value };
                          setInvItems(next);
                        }}
                        className={`${inputCls} sm:col-span-3`}
                      >
                        <option>Consultation</option>
                        <option>Lab</option>
                        <option>Medicine</option>
                        <option>Procedure</option>
                      </select>
                      <div className="flex gap-2 sm:col-span-3">
                        <input
                          type="number"
                          min={0}
                          value={item.amount}
                          onChange={(e) => {
                            const next = [...invItems];
                            next[idx] = { ...item, amount: Number(e.target.value) };
                            setInvItems(next);
                          }}
                          className={inputCls}
                          required
                        />
                        {invItems.length > 1 && (
                          <button
                            type="button"
                            onClick={() => setInvItems(invItems.filter((_, i) => i !== idx))}
                            aria-label="Remove item"
                            className="rounded-lg border border-[#dde3ec] p-2 text-[#b42318] dark:border-[#26304a]"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        )}
                      </div>
                    </div>
                  ))}

                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <button
                      type="button"
                      onClick={() =>
                        setInvItems([...invItems, { description: '', category: 'Lab', amount: 300 }])
                      }
                      className="inline-flex items-center gap-1.5 text-xs font-medium text-[#2556e0] hover:underline dark:text-[#6b93ff]"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      Add line item
                    </button>
                    <button
                      type="submit"
                      className="rounded-lg bg-[#2556e0] px-4 py-2 text-sm font-medium text-white hover:bg-[#1e46bd] dark:bg-[#6b93ff] dark:text-[#0b0f17]"
                    >
                      Create invoice
                    </button>
                  </div>
                </div>
              </form>
            )}

            <section className="rounded-xl border border-[#dde3ec] bg-white p-6 dark:border-[#26304a] dark:bg-[#121826]">
              <h2 className="font-display text-xl font-semibold text-[#101828] dark:text-[#e8edf6]">
                Invoices &amp; receipts
              </h2>
              {invoices.length === 0 ? (
                <p className="mt-4 text-sm text-[#5b6678] dark:text-[#98a3b8]">No invoices on file.</p>
              ) : (
                <div className="mt-4 overflow-x-auto">
                  <table className="w-full text-left text-sm">
                    <thead className="border-b border-[#dde3ec] text-xs text-[#5b6678] dark:border-[#26304a] dark:text-[#98a3b8]">
                      <tr>
                        <th className="py-2.5 pr-4 font-medium">Invoice</th>
                        <th className="py-2.5 pr-4 font-medium">Patient</th>
                        <th className="py-2.5 pr-4 font-medium">Date</th>
                        <th className="py-2.5 pr-4 text-right font-medium">Total</th>
                        <th className="py-2.5 pr-4 font-medium">Status</th>
                        <th className="py-2.5 text-right font-medium">Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#dde3ec] dark:divide-[#26304a]">
                      {invoices.map((inv) => (
                        <tr key={inv.id}>
                          <td className="py-3 pr-4 font-mono-tabular text-xs font-semibold text-[#101828] dark:text-[#e8edf6]">
                            {inv.id}
                          </td>
                          <td className="py-3 pr-4 text-[#101828] dark:text-[#e8edf6]">
                            {inv.patientName}{' '}
                            <span className="font-mono-tabular text-xs text-[#5b6678] dark:text-[#98a3b8]">
                              ({inv.pid})
                            </span>
                          </td>
                          <td className="py-3 pr-4 font-mono-tabular text-xs text-[#5b6678] dark:text-[#98a3b8]">
                            {inv.date}
                          </td>
                          <td className="py-3 pr-4 text-right font-mono-tabular font-semibold text-[#101828] dark:text-[#e8edf6]">
                            {formatCurrency(inv.total)}
                          </td>
                          <td className="py-3 pr-4">
                            <StatusLabel status={inv.paid ? 'Paid' : 'Unpaid'} />
                          </td>
                          <td className="py-3 text-right">
                            <button
                              type="button"
                              onClick={() => onShowInvoice(inv)}
                              className="inline-flex items-center gap-1.5 text-xs font-medium text-[#2556e0] hover:underline dark:text-[#6b93ff]"
                            >
                              <Receipt className="h-3.5 w-3.5" />
                              {inv.paid ? 'View receipt' : 'Pay now'}
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          </div>
        )}

        {/* DOCTOR PORTAL */}
        {me.role === 'DOCTOR' && activeTab === 'home' && (
          <div className="space-y-6">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              <MetricCard label="Doctor ID" value={me.docCode || '—'} />
              <MetricCard label="Scheduled visits" value={scheduledDoctorApts.length} />
              <MetricCard label="Issued prescriptions" value={prescriptions.length} />
            </div>

            <section className="rounded-xl border border-[#dde3ec] bg-white p-6 dark:border-[#26304a] dark:bg-[#121826]">
              <h2 className="font-display text-xl font-semibold text-[#101828] dark:text-[#e8edf6]">
                Clinical schedule
              </h2>
              {appointments.length === 0 ? (
                <p className="mt-4 text-sm text-[#5b6678] dark:text-[#98a3b8]">No appointments assigned yet.</p>
              ) : (
                <div className="mt-4 overflow-x-auto">
                  <table className="w-full text-left text-sm">
                    <thead className="border-b border-[#dde3ec] text-xs text-[#5b6678] dark:border-[#26304a] dark:text-[#98a3b8]">
                      <tr>
                        <th className="py-2.5 pr-4 font-medium">ID</th>
                        <th className="py-2.5 pr-4 font-medium">Patient</th>
                        <th className="py-2.5 pr-4 font-medium">Date &amp; Slot</th>
                        <th className="py-2.5 pr-4 font-medium">Reason</th>
                        <th className="py-2.5 pr-4 font-medium">Status</th>
                        <th className="py-2.5 text-right font-medium">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#dde3ec] dark:divide-[#26304a]">
                      {appointments.map((apt) => (
                        <tr key={apt.id}>
                          <td className="py-3 pr-4 font-mono-tabular text-xs font-semibold text-[#101828] dark:text-[#e8edf6]">
                            {apt.id}
                          </td>
                          <td className="py-3 pr-4">
                            <div className="font-semibold text-[#101828] dark:text-[#e8edf6]">{apt.patientName}</div>
                            <div className="font-mono-tabular text-xs text-[#5b6678] dark:text-[#98a3b8]">{apt.pid}</div>
                          </td>
                          <td className="py-3 pr-4 font-mono-tabular text-xs text-[#101828] dark:text-[#e8edf6]">
                            {apt.date} · {apt.slot}
                          </td>
                          <td className="py-3 pr-4 text-xs text-[#5b6678] dark:text-[#98a3b8]">{apt.reason}</td>
                          <td className="py-3 pr-4">
                            <StatusLabel status={apt.status} />
                          </td>
                          <td className="py-3 text-right">
                            {apt.status === 'Scheduled' && (
                              <div className="flex justify-end gap-3">
                                <button
                                  type="button"
                                  onClick={() => {
                                    setRxAptId(apt.id);
                                    onChangeTab('write');
                                  }}
                                  className="text-xs font-medium text-[#2556e0] hover:underline dark:text-[#6b93ff]"
                                >
                                  Write Rx
                                </button>
                                <button
                                  type="button"
                                  onClick={() => onUpdateAppointmentStatus(apt.id, 'Completed')}
                                  className="text-xs font-medium text-[#0a7a45] hover:underline dark:text-[#5fdb9b]"
                                >
                                  Complete
                                </button>
                              </div>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          </div>
        )}

        {me.role === 'DOCTOR' && activeTab === 'write' && (
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              const cleanMeds = rxMeds.filter((m) => m.name.trim());
              if (!rxAptId || cleanMeds.length === 0) return;
              const ok = await onIssuePrescription({
                appointmentId: rxAptId,
                diagnosis: rxDx,
                meds: cleanMeds,
                note: rxNote,
              });
              if (ok) {
                setRxDx('');
                setRxNote('');
                setRxMeds([{ name: '', dose: '', frequency: '', duration: '' }]);
              }
            }}
            className="max-w-3xl rounded-xl border border-[#dde3ec] bg-white p-6 dark:border-[#26304a] dark:bg-[#121826]"
          >
            <h2 className="font-display text-xl font-semibold text-[#101828] dark:text-[#e8edf6]">
              Issue digital prescription
            </h2>
            {scheduledDoctorApts.length === 0 ? (
              <p className="mt-4 text-sm text-[#5b6678] dark:text-[#98a3b8]">
                No scheduled visits pending prescription.
              </p>
            ) : (
              <div className="mt-4 grid gap-4">
                <div>
                  <label className="mb-1.5 block text-xs font-medium text-[#5b6678] dark:text-[#98a3b8]">
                    Scheduled visit
                  </label>
                  <select value={rxAptId} onChange={(e) => setRxAptId(e.target.value)} className={inputCls}>
                    {scheduledDoctorApts.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.id} · {a.patientName} ({a.pid}) · {a.date} {a.slot}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="mb-1.5 block text-xs font-medium text-[#5b6678] dark:text-[#98a3b8]">
                    Clinical diagnosis
                  </label>
                  <input
                    type="text"
                    required
                    placeholder="e.g., Essential hypertension, stage 1"
                    value={rxDx}
                    onChange={(e) => setRxDx(e.target.value)}
                    className={inputCls}
                  />
                </div>

                <div className="space-y-3">
                  <div className="text-xs font-medium text-[#5b6678] dark:text-[#98a3b8]">Medications</div>
                  {rxMeds.map((med, idx) => (
                    <div key={idx} className="grid grid-cols-1 gap-2 sm:grid-cols-4">
                      <input
                        type="text"
                        placeholder="Medicine name"
                        required
                        value={med.name}
                        onChange={(e) => {
                          const next = [...rxMeds];
                          next[idx] = { ...med, name: e.target.value };
                          setRxMeds(next);
                        }}
                        className={inputCls}
                      />
                      <input
                        type="text"
                        placeholder="Dose (e.g., 1 tab)"
                        required
                        value={med.dose}
                        onChange={(e) => {
                          const next = [...rxMeds];
                          next[idx] = { ...med, dose: e.target.value };
                          setRxMeds(next);
                        }}
                        className={inputCls}
                      />
                      <input
                        type="text"
                        placeholder="Frequency (e.g., OD)"
                        required
                        value={med.frequency}
                        onChange={(e) => {
                          const next = [...rxMeds];
                          next[idx] = { ...med, frequency: e.target.value };
                          setRxMeds(next);
                        }}
                        className={inputCls}
                      />
                      <div className="flex gap-2">
                        <input
                          type="text"
                          placeholder="Duration"
                          required
                          value={med.duration}
                          onChange={(e) => {
                            const next = [...rxMeds];
                            next[idx] = { ...med, duration: e.target.value };
                            setRxMeds(next);
                          }}
                          className={inputCls}
                        />
                        {rxMeds.length > 1 && (
                          <button
                            type="button"
                            onClick={() => setRxMeds(rxMeds.filter((_, i) => i !== idx))}
                            className="rounded-lg border border-[#dde3ec] p-2 text-[#b42318] dark:border-[#26304a]"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                  <button
                    type="button"
                    onClick={() =>
                      setRxMeds([...rxMeds, { name: '', dose: '', frequency: '', duration: '' }])
                    }
                    className="inline-flex items-center gap-1.5 text-xs font-medium text-[#2556e0] hover:underline dark:text-[#6b93ff]"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    Add medication
                  </button>
                </div>

                <div>
                  <label className="mb-1.5 block text-xs font-medium text-[#5b6678] dark:text-[#98a3b8]">
                    Clinical instructions
                  </label>
                  <input
                    type="text"
                    placeholder="Follow-up cadence, dietary advice, warning signs"
                    value={rxNote}
                    onChange={(e) => setRxNote(e.target.value)}
                    className={inputCls}
                  />
                </div>

                <div className="flex justify-end pt-2">
                  <button
                    type="submit"
                    className="rounded-lg bg-[#2556e0] px-5 py-2.5 text-sm font-medium text-white hover:bg-[#1e46bd] dark:bg-[#6b93ff] dark:text-[#0b0f17]"
                  >
                    Issue prescription &amp; complete visit
                  </button>
                </div>
              </div>
            )}
          </form>
        )}

        {/* STAFF PORTAL */}
        {me.role === 'STAFF' && activeTab === 'home' && (
          <div className="space-y-6">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-4">
              <MetricCard label="Registered patients" value={patients.length} />
              <MetricCard label="Scheduled visits" value={appointments.filter((a) => a.status === 'Scheduled').length} />
              <MetricCard label="Unpaid invoices" value={invoices.filter((i) => !i.paid).length} />
              <MetricCard label="Specialists" value={doctors.length} />
            </div>

            <section className="rounded-xl border border-[#dde3ec] bg-white p-6 dark:border-[#26304a] dark:bg-[#121826]">
              <h2 className="font-display text-xl font-semibold text-[#101828] dark:text-[#e8edf6]">
                All clinic appointments
              </h2>
              <div className="mt-4 overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="border-b border-[#dde3ec] text-xs text-[#5b6678] dark:border-[#26304a] dark:text-[#98a3b8]">
                    <tr>
                      <th className="py-2.5 pr-4 font-medium">ID</th>
                      <th className="py-2.5 pr-4 font-medium">Patient</th>
                      <th className="py-2.5 pr-4 font-medium">Doctor</th>
                      <th className="py-2.5 pr-4 font-medium">Date &amp; Slot</th>
                      <th className="py-2.5 pr-4 font-medium">Status</th>
                      <th className="py-2.5 text-right font-medium">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#dde3ec] dark:divide-[#26304a]">
                    {appointments.map((apt) => (
                      <tr key={apt.id}>
                        <td className="py-3 pr-4 font-mono-tabular text-xs font-semibold">{apt.id}</td>
                        <td className="py-3 pr-4">
                          {apt.patientName}{' '}
                          <span className="font-mono-tabular text-xs text-[#5b6678]">({apt.pid})</span>
                        </td>
                        <td className="py-3 pr-4 text-xs">{apt.doctorName}</td>
                        <td className="py-3 pr-4 font-mono-tabular text-xs">
                          {apt.date} · {apt.slot}
                        </td>
                        <td className="py-3 pr-4">
                          <StatusLabel status={apt.status} />
                        </td>
                        <td className="py-3 text-right">
                          {apt.status === 'Scheduled' && (
                            <div className="flex justify-end gap-3">
                              <button
                                type="button"
                                onClick={() => onUpdateAppointmentStatus(apt.id, 'Completed')}
                                className="text-xs font-medium text-[#0a7a45] hover:underline dark:text-[#5fdb9b]"
                              >
                                Complete
                              </button>
                              <button
                                type="button"
                                onClick={() => onUpdateAppointmentStatus(apt.id, 'Cancelled')}
                                className="text-xs font-medium text-[#b42318] hover:underline dark:text-[#ff8d82]"
                              >
                                Cancel
                              </button>
                            </div>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          </div>
        )}

        {me.role === 'STAFF' && activeTab === 'reg' && (
          <div className="max-w-3xl rounded-xl border border-[#dde3ec] bg-white p-6 dark:border-[#26304a] dark:bg-[#121826]">
            <h2 className="font-display mb-4 text-xl font-semibold text-[#101828] dark:text-[#e8edf6]">
              Front desk patient registration
            </h2>
            <PatientRegistrationForm mode="staff" onSubmit={onRegisterPatientStaff} />
          </div>
        )}

        {me.role === 'STAFF' && activeTab === 'book' && renderBookingSection(true)}

        {/* ADMIN PORTAL */}
        {me.role === 'ADMIN' && activeTab === 'home' && (
          <div className="space-y-6">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-4">
              <MetricCard label="Total users" value={users.length} />
              <MetricCard label="Registered patients" value={patients.length} />
              <MetricCard label="Appointments" value={appointments.length} />
              <MetricCard
                label="Collected revenue"
                value={formatCurrency(
                  invoices.filter((i) => i.paid).reduce((s, i) => s + i.total, 0),
                )}
              />
            </div>

            <section className="rounded-xl border border-[#dde3ec] bg-white p-6 dark:border-[#26304a] dark:bg-[#121826]">
              <h2 className="font-display text-xl font-semibold text-[#101828] dark:text-[#e8edf6]">
                Registered patient directory
              </h2>
              <div className="mt-4 overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="border-b border-[#dde3ec] text-xs text-[#5b6678] dark:border-[#26304a] dark:text-[#98a3b8]">
                    <tr>
                      <th className="py-2.5 pr-4 font-medium">Patient ID</th>
                      <th className="py-2.5 pr-4 font-medium">Name</th>
                      <th className="py-2.5 pr-4 font-medium">Age / Blood</th>
                      <th className="py-2.5 pr-4 font-medium">Phone</th>
                      <th className="py-2.5 pr-4 font-medium">Email</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#dde3ec] dark:divide-[#26304a]">
                    {patients.map((p) => (
                      <tr key={p.pid}>
                        <td className="py-3 pr-4 font-mono-tabular text-xs font-semibold text-[#2556e0] dark:text-[#6b93ff]">
                          {p.pid}
                        </td>
                        <td className="py-3 pr-4 font-semibold">{p.name}</td>
                        <td className="py-3 pr-4 text-xs">
                          {p.age} yrs · {p.bloodGroup}
                        </td>
                        <td className="py-3 pr-4 font-mono-tabular text-xs">{p.phone}</td>
                        <td className="py-3 pr-4 text-xs text-[#5b6678] dark:text-[#98a3b8]">{p.email}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          </div>
        )}

        {me.role === 'ADMIN' && activeTab === 'users' && (
          <div className="space-y-6">
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                setCreatingAcc(true);
                try {
                  const ok = await onCreateAccount({
                    role: newAccRole,
                    name: newAccName,
                    email: newAccEmail,
                    password: newAccPw,
                    spec: newAccRole === 'DOCTOR' ? newAccSpec : undefined,
                    exp: newAccRole === 'DOCTOR' ? newAccExp : undefined,
                    fee: newAccRole === 'DOCTOR' ? Number(newAccFee) || 800 : undefined,
                  });
                  if (ok) {
                    setNewAccName('');
                    setNewAccEmail('');
                    setNewAccPw('');
                  }
                } finally {
                  setCreatingAcc(false);
                }
              }}
              className="rounded-xl border border-[#dde3ec] bg-white p-6 dark:border-[#26304a] dark:bg-[#121826]"
            >
              <h2 className="font-display text-xl font-semibold text-[#101828] dark:text-[#e8edf6]">
                Provision clinician or staff account
              </h2>
              <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-3">
                <div>
                  <label className="mb-1.5 block text-xs font-medium text-[#5b6678] dark:text-[#98a3b8]">Role</label>
                  <select
                    value={newAccRole}
                    onChange={(e) => setNewAccRole(e.target.value as 'DOCTOR' | 'STAFF' | 'ADMIN')}
                    className={inputCls}
                  >
                    <option value="DOCTOR">Doctor</option>
                    <option value="STAFF">Front desk staff</option>
                    <option value="ADMIN">Administrator</option>
                  </select>
                </div>
                <div>
                  <label className="mb-1.5 block text-xs font-medium text-[#5b6678] dark:text-[#98a3b8]">Full name</label>
                  <input
                    type="text"
                    required
                    placeholder="Dr. Vikram Rao, MD"
                    value={newAccName}
                    onChange={(e) => setNewAccName(e.target.value)}
                    className={inputCls}
                  />
                </div>
                <div>
                  <label className="mb-1.5 block text-xs font-medium text-[#5b6678] dark:text-[#98a3b8]">Work email</label>
                  <input
                    type="email"
                    required
                    placeholder="name@vitalis.org"
                    value={newAccEmail}
                    onChange={(e) => setNewAccEmail(e.target.value)}
                    className={inputCls}
                  />
                </div>
                <div>
                  <label className="mb-1.5 block text-xs font-medium text-[#5b6678] dark:text-[#98a3b8]">
                    Password (min. 8 chars)
                  </label>
                  <input
                    type="password"
                    required
                    minLength={8}
                    value={newAccPw}
                    onChange={(e) => setNewAccPw(e.target.value)}
                    className={inputCls}
                  />
                </div>
                {newAccRole === 'DOCTOR' && (
                  <>
                    <div>
                      <label className="mb-1.5 block text-xs font-medium text-[#5b6678] dark:text-[#98a3b8]">
                        Specialty
                      </label>
                      <input
                        type="text"
                        value={newAccSpec}
                        onChange={(e) => setNewAccSpec(e.target.value)}
                        className={inputCls}
                      />
                    </div>
                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <label className="mb-1.5 block text-xs font-medium text-[#5b6678] dark:text-[#98a3b8]">
                          Experience
                        </label>
                        <input
                          type="text"
                          value={newAccExp}
                          onChange={(e) => setNewAccExp(e.target.value)}
                          className={inputCls}
                        />
                      </div>
                      <div>
                        <label className="mb-1.5 block text-xs font-medium text-[#5b6678] dark:text-[#98a3b8]">
                          Fee (INR)
                        </label>
                        <input
                          type="number"
                          value={newAccFee}
                          onChange={(e) => setNewAccFee(e.target.value)}
                          className={inputCls}
                        />
                      </div>
                    </div>
                  </>
                )}
              </div>
              <div className="mt-4 flex justify-end">
                <button
                  type="submit"
                  disabled={creatingAcc}
                  className="rounded-lg bg-[#2556e0] px-4 py-2 text-sm font-medium text-white hover:bg-[#1e46bd] disabled:opacity-60 dark:bg-[#6b93ff] dark:text-[#0b0f17]"
                >
                  {creatingAcc ? 'Creating...' : 'Create account'}
                </button>
              </div>
            </form>

            <section className="rounded-xl border border-[#dde3ec] bg-white p-6 dark:border-[#26304a] dark:bg-[#121826]">
              <h2 className="font-display text-xl font-semibold text-[#101828] dark:text-[#e8edf6]">
                Portal accounts
              </h2>
              <div className="mt-4 overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="border-b border-[#dde3ec] text-xs text-[#5b6678] dark:border-[#26304a] dark:text-[#98a3b8]">
                    <tr>
                      <th className="py-2.5 pr-4 font-medium">Name</th>
                      <th className="py-2.5 pr-4 font-medium">Role</th>
                      <th className="py-2.5 pr-4 font-medium">Email / ID</th>
                      <th className="py-2.5 pr-4 font-medium">Status</th>
                      <th className="py-2.5 text-right font-medium">Access</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#dde3ec] dark:divide-[#26304a]">
                    {users.map((u) => (
                      <tr key={u.id}>
                        <td className="py-3 pr-4 font-semibold">{u.name}</td>
                        <td className="py-3 pr-4 text-xs text-[#5b6678] dark:text-[#98a3b8]">{u.role}</td>
                        <td className="py-3 pr-4 font-mono-tabular text-xs">{u.email}</td>
                        <td className="py-3 pr-4">
                          <StatusLabel status={u.active ? 'Active' : 'Suspended'} />
                        </td>
                        <td className="py-3 text-right">
                          {u.id !== me.id && (
                            <button
                              type="button"
                              onClick={() => onToggleUser(u.id)}
                              className="text-xs font-medium text-[#2556e0] hover:underline dark:text-[#6b93ff]"
                            >
                              {u.active ? 'Suspend' : 'Activate'}
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          </div>
        )}

        {me.role === 'ADMIN' && activeTab === 'audit' && (
          <section className="rounded-xl border border-[#dde3ec] bg-white p-6 dark:border-[#26304a] dark:bg-[#121826]">
            <div className="flex items-center gap-2">
              <AlertTriangle className="h-4 w-4 text-[#2556e0] dark:text-[#6b93ff]" />
              <h2 className="font-display text-xl font-semibold text-[#101828] dark:text-[#e8edf6]">
                Security &amp; clinical audit log
              </h2>
            </div>
            <div className="mt-4 overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-[#dde3ec] text-[#5b6678] dark:border-[#26304a] dark:text-[#98a3b8]">
                  <tr>
                    <th className="py-2.5 pr-4 font-medium">Timestamp</th>
                    <th className="py-2.5 pr-4 font-medium">Actor</th>
                    <th className="py-2.5 pr-4 font-medium">Action</th>
                    <th className="py-2.5 font-medium">Details</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#dde3ec] dark:divide-[#26304a]">
                  {auditLogs.map((log) => (
                    <tr key={log.id}>
                      <td className="py-2.5 pr-4 font-mono-tabular text-[#5b6678] dark:text-[#98a3b8]">{log.ts}</td>
                      <td className="py-2.5 pr-4 font-medium text-[#101828] dark:text-[#e8edf6]">
                        {log.who} ({log.role})
                      </td>
                      <td className="py-2.5 pr-4 font-mono-tabular text-[#2556e0] dark:text-[#6b93ff]">{log.action}</td>
                      <td className="py-2.5 text-[#5b6678] dark:text-[#98a3b8]">{log.details}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        )}
      </main>
    </div>
  );
}
