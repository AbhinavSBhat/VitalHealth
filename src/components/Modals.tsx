import { useState } from 'react';
import { Phone, Printer, X } from 'lucide-react';
import { formatCurrency, type InvoiceRecord, type PrescriptionRecord } from '../shared/types.ts';

export function EmergencyModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  if (!open) return null;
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
        aria-labelledby="sos-title"
        className="w-full max-w-md rounded-xl border border-[#dde3ec] bg-white p-6 shadow-xl dark:border-[#26304a] dark:bg-[#121826]"
      >
        <div className="flex items-start justify-between gap-4">
          <div>
            <h3 id="sos-title" className="text-xl font-semibold text-[#b42318] dark:text-[#ff8d82]">
              24/7 Emergency Triage
            </h3>
            <p className="mt-1 text-sm text-[#5b6678] dark:text-[#98a3b8]">
              HAL 2nd Stage Trauma &amp; Cardiac Care Desk
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close emergency dialog"
            className="rounded-lg border border-[#dde3ec] p-2 text-[#5b6678] hover:bg-[#f6f8fb] dark:border-[#26304a] dark:text-[#98a3b8] dark:hover:bg-[#182033]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-5 rounded-xl border border-[#b42318]/25 bg-[#fde4e1]/70 p-4 dark:border-[#ff8d82]/25 dark:bg-[#3a1512]">
          <div className="flex items-center gap-2 text-sm font-semibold text-[#b42318] dark:text-[#ff8d82]">
            <Phone className="h-4 w-4 shrink-0" />
            <span>Direct Ambulance Dispatch: 1-800-900</span>
          </div>
          <p className="mt-1.5 text-xs leading-relaxed text-[#101828] dark:text-[#e8edf6]">
            Cardiac, stroke, and acute trauma teams are on standby round the clock at Block A Ground Floor, HAL 2nd Stage, Bengaluru.
          </p>
        </div>

        <div className="mt-5 flex justify-end">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg bg-[#2556e0] px-4 py-2 text-sm font-medium text-white hover:bg-[#1e46bd] dark:bg-[#6b93ff] dark:text-[#0b0f17]"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
}

export function InvoiceModal({
  invoice,
  onClose,
  onPay,
  paying,
}: {
  invoice: InvoiceRecord | null;
  onClose: () => void;
  onPay: (invoiceId: string, method: string) => Promise<void>;
  paying: boolean;
}) {
  const [method, setMethod] = useState('UPI');
  if (!invoice) return null;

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
        aria-labelledby="invoice-modal-title"
        className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-xl border border-[#dde3ec] bg-white p-6 shadow-xl dark:border-[#26304a] dark:bg-[#121826]"
      >
        <div className="flex items-start justify-between gap-4">
          <div>
            <h3 id="invoice-modal-title" className="text-xl font-semibold text-[#101828] dark:text-[#e8edf6]">
              Invoice {invoice.id}
            </h3>
            <p className="mt-0.5 font-mono-tabular text-xs text-[#5b6678] dark:text-[#98a3b8]">
              {invoice.patientName} · {invoice.pid} · {invoice.date}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close invoice"
            className="rounded-lg border border-[#dde3ec] p-2 text-[#5b6678] hover:bg-[#f6f8fb] dark:border-[#26304a] dark:text-[#98a3b8] dark:hover:bg-[#182033]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-4 overflow-x-auto rounded-lg border border-[#dde3ec] dark:border-[#26304a]">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-[#dde3ec] bg-[#f6f8fb] text-xs text-[#5b6678] dark:border-[#26304a] dark:bg-[#182033] dark:text-[#98a3b8]">
              <tr>
                <th className="px-3.5 py-2 font-medium">Description</th>
                <th className="px-3.5 py-2 font-medium">Category</th>
                <th className="px-3.5 py-2 text-right font-medium">Amount</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#dde3ec] dark:divide-[#26304a]">
              {invoice.items.map((item, idx) => (
                <tr key={idx}>
                  <td className="px-3.5 py-2.5 text-[#101828] dark:text-[#e8edf6]">{item.description}</td>
                  <td className="px-3.5 py-2.5 text-xs text-[#5b6678] dark:text-[#98a3b8]">{item.category}</td>
                  <td className="px-3.5 py-2.5 text-right font-mono-tabular font-medium text-[#101828] dark:text-[#e8edf6]">
                    {formatCurrency(item.amount)}
                  </td>
                </tr>
              ))}
            </tbody>
            <tfoot className="border-t border-[#dde3ec] bg-[#f6f8fb] dark:border-[#26304a] dark:bg-[#182033]">
              <tr>
                <td colSpan={2} className="px-3.5 py-2.5 text-sm font-semibold text-[#101828] dark:text-[#e8edf6]">
                  Total
                </td>
                <td className="px-3.5 py-2.5 text-right font-mono-tabular text-base font-semibold text-[#101828] dark:text-[#e8edf6]">
                  {formatCurrency(invoice.total)}
                </td>
              </tr>
            </tfoot>
          </table>
        </div>

        {invoice.paid ? (
          <div className="mt-4 rounded-lg border border-[#0a7a45]/30 bg-[#dff5e9] p-3.5 text-xs text-[#0a7a45] dark:border-[#5fdb9b]/30 dark:bg-[#0d3522] dark:text-[#5fdb9b]">
            <div className="font-semibold">Settled via {invoice.paymentMethod}</div>
            <div className="mt-0.5 font-mono-tabular">
              Receipt: {invoice.receiptNo} · {invoice.paidAt}
            </div>
          </div>
        ) : (
          <div className="mt-4 flex flex-col gap-3 sm:flex-row sm:items-center">
            <select
              value={method}
              onChange={(e) => setMethod(e.target.value)}
              aria-label="Payment method"
              className="flex-1 rounded-lg border border-[#dde3ec] bg-[#f6f8fb] px-3 py-2 text-sm text-[#101828] dark:border-[#26304a] dark:bg-[#182033] dark:text-[#e8edf6]"
            >
              <option>UPI</option>
              <option>Credit / debit card</option>
              <option>Cash at counter</option>
              <option>Health insurance</option>
            </select>
            <button
              type="button"
              disabled={paying}
              onClick={() => onPay(invoice.id, method)}
              className="rounded-lg bg-[#2556e0] px-4 py-2 text-sm font-medium text-white hover:bg-[#1e46bd] disabled:opacity-60 whitespace-nowrap shrink-0 dark:bg-[#6b93ff] dark:text-[#0b0f17]"
            >
              {paying ? 'Processing...' : 'Confirm payment'}
            </button>
          </div>
        )}

        <div className="mt-5 flex justify-end">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-[#dde3ec] px-4 py-2 text-sm font-medium text-[#101828] hover:bg-[#f6f8fb] dark:border-[#26304a] dark:text-[#e8edf6] dark:hover:bg-[#182033]"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
}

export function PrescriptionModal({
  rx,
  onClose,
}: {
  rx: PrescriptionRecord | null;
  onClose: () => void;
}) {
  if (!rx) return null;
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
        aria-labelledby="rx-modal-title"
        className="max-h-[90vh] w-full max-w-xl overflow-y-auto rounded-xl border border-[#dde3ec] bg-white p-6 shadow-xl dark:border-[#26304a] dark:bg-[#121826]"
      >
        <div>
          <h3 id="rx-modal-title" className="text-xl font-semibold text-[#101828] dark:text-[#e8edf6]">
            {rx.doctorName}
          </h3>
          <p className="mt-0.5 font-mono-tabular text-xs text-[#5b6678] dark:text-[#98a3b8]">
            Prescription {rx.id} · {rx.date}
          </p>
        </div>

        <div className="mt-4 grid grid-cols-1 gap-3 border-y border-[#dde3ec] py-3 text-sm sm:grid-cols-2 dark:border-[#26304a]">
          <div>
            <span className="block text-xs text-[#5b6678] dark:text-[#98a3b8]">Patient</span>
            <span className="font-semibold text-[#101828] dark:text-[#e8edf6]">{rx.patientName}</span>{' '}
            <span className="font-mono-tabular text-xs text-[#5b6678] dark:text-[#98a3b8]">({rx.pid})</span>
          </div>
          <div>
            <span className="block text-xs text-[#5b6678] dark:text-[#98a3b8]">Diagnosis</span>
            <span className="font-semibold text-[#101828] dark:text-[#e8edf6]">{rx.diagnosis}</span>
          </div>
        </div>

        <div className="mt-4 overflow-x-auto rounded-lg border border-[#dde3ec] dark:border-[#26304a]">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-[#dde3ec] bg-[#f6f8fb] text-xs text-[#5b6678] dark:border-[#26304a] dark:bg-[#182033] dark:text-[#98a3b8]">
              <tr>
                <th className="px-3.5 py-2 font-medium">Medicine</th>
                <th className="px-3.5 py-2 font-medium">Dose</th>
                <th className="px-3.5 py-2 font-medium">Frequency</th>
                <th className="px-3.5 py-2 font-medium">Duration</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#dde3ec] dark:divide-[#26304a]">
              {rx.meds.map((m, idx) => (
                <tr key={idx}>
                  <td className="px-3.5 py-2.5 font-semibold text-[#101828] dark:text-[#e8edf6]">{m.name}</td>
                  <td className="px-3.5 py-2.5 text-[#5b6678] dark:text-[#98a3b8]">{m.dose}</td>
                  <td className="px-3.5 py-2.5 text-[#5b6678] dark:text-[#98a3b8]">{m.frequency}</td>
                  <td className="px-3.5 py-2.5 text-[#5b6678] dark:text-[#98a3b8]">{m.duration}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {rx.note && (
          <p className="mt-4 rounded-lg border border-[#dde3ec] bg-[#f6f8fb] p-3.5 text-xs text-[#101828] dark:border-[#26304a] dark:bg-[#182033] dark:text-[#e8edf6]">
            {rx.note}
          </p>
        )}

        <div className="no-print mt-5 flex justify-end gap-3">
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#dde3ec] px-4 py-2 text-sm font-medium text-[#101828] hover:bg-[#f6f8fb] dark:border-[#26304a] dark:text-[#e8edf6] dark:hover:bg-[#182033]"
          >
            <Printer className="h-4 w-4" />
            Print
          </button>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg bg-[#2556e0] px-4 py-2 text-sm font-medium text-white hover:bg-[#1e46bd] dark:bg-[#6b93ff] dark:text-[#0b0f17]"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
