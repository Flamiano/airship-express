import React, { useRef, useState } from 'react';
import { Plus, Paperclip, X } from 'lucide-react';
import { Modal } from '../ui/Modal';
import { Button } from '../ui/Button';
import {
  LEAVE_DOCUMENT_ACCEPT,
  LEAVE_DOCUMENT_RULES,
  LEAVE_TYPES,
  checkLeaveDocument,
  documentRequired,
  isLeaveType,
  leaveDays,
} from '../../utils/leaveRules';

export interface LeaveRequestSubmission {
  employee_id: string;
  leave_type: string;
  start_date: string;
  end_date: string;
  reason: string;
  document: File | null;
}

interface LeaveRequestModalProps {
  open: boolean;
  onClose: () => void;
  onSubmit: (payload: LeaveRequestSubmission) => Promise<void>;
  employees?: any[];
}

const today = () => new Date().toISOString().split('T')[0];
const emptyForm = () => ({ employee_id: '', leave_type: 'Vacation', start_date: today(), end_date: today(), reason: '' });

const fieldClass =
  'w-full bg-ink/[0.03] dark:bg-paper/[0.05] border border-line rounded-xl p-2.5 text-xs text-ink focus:outline-none focus:ring-2 focus:ring-accent/30 transition-all';

/**
 * Form modal for submitting a leave request, with an optional/required supporting
 * document depending on the leave type (rules in utils/leaveRules.ts).
 * HR Admin then approves/rejects. Submits to POST /api/leave.
 */
export function LeaveRequestModal({ open, onClose, onSubmit, employees = [] }: LeaveRequestModalProps) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [form, setForm] = useState(emptyForm);
  const [document, setDocument] = useState<File | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);

  const leaveType = isLeaveType(form.leave_type) ? form.leave_type : 'Vacation';
  const days = leaveDays(form.start_date, form.end_date);
  const docRule = LEAVE_DOCUMENT_RULES[leaveType];
  const docRequired = days !== null && documentRequired(leaveType, days);

  const clearDocument = () => {
    setDocument(null);
    if (fileInput.current) fileInput.current.value = '';
  };

  const handleFile = (file: File | undefined) => {
    if (!file) return clearDocument();
    const problem = checkLeaveDocument(file);
    if (problem) {
      setError(problem);
      clearDocument();
      return;
    }
    setError(null);
    setDocument(file);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (days === null) return setError('The end date cannot be before the start date.');
    if (docRequired && !document) return setError(`${leaveType} leave needs an attachment: ${docRule.label}.`);

    setLoading(true);
    try {
      await onSubmit({ ...form, document });
      setForm(emptyForm());
      clearDocument();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to request leave');
    } finally {
      setLoading(false);
    }
  };

  return (
    <Modal open={open} onClose={onClose} title="Request Leave / Fatigue Rest" icon={<Plus size={20} />}>
      <form onSubmit={handleSubmit} className="space-y-3 text-xs">
        {error && (
          <div className="bg-rose-500/10 border border-rose-500/20 p-3 rounded-xl text-xs text-rose-600 dark:text-rose-400">
            {error}
          </div>
        )}

        <div>
          <label className="font-medium text-xs text-muted block mb-1">Filing for Employee</label>
          <select
            required
            value={form.employee_id}
            onChange={(e) => setForm({ ...form, employee_id: e.target.value })}
            className={fieldClass}
          >
            <option value="" disabled className="text-ink bg-white dark:bg-paper">-- Select an Employee --</option>
            {employees.map((emp: any) => (
              <option key={emp.id} value={emp.id} className="text-ink bg-white dark:bg-paper">
                {emp.full_name || 'Unnamed'} ({emp.role || 'Staff'})
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="font-medium text-xs text-muted block mb-1">Leave Type</label>
          <select
            value={form.leave_type}
            onChange={(e) => setForm({ ...form, leave_type: e.target.value })}
            className={fieldClass}
          >
            {LEAVE_TYPES.map((t) => (
              <option key={t} value={t} className="text-ink bg-white dark:bg-paper">{t} Leave</option>
            ))}
          </select>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="font-medium text-xs text-muted block mb-1">Start Date</label>
            <input
              type="date"
              required
              value={form.start_date}
              onChange={(e) => setForm({ ...form, start_date: e.target.value })}
              className={fieldClass}
            />
          </div>
          <div>
            <label className="font-medium text-xs text-muted block mb-1">End Date</label>
            <input
              type="date"
              required
              min={form.start_date}
              value={form.end_date}
              onChange={(e) => setForm({ ...form, end_date: e.target.value })}
              className={fieldClass}
            />
          </div>
        </div>
        <p className={`text-[11px] ${days === null ? 'text-rose-500' : 'text-muted'}`}>
          {days === null ? 'End date is before the start date.' : `${days} day${days !== 1 ? 's' : ''} of leave`}
        </p>

        <div>
          <label className="font-medium text-xs text-muted block mb-1">
            Supporting Document {docRequired ? <span className="text-rose-500">*</span> : <span>(optional)</span>}
          </label>
          <p className="text-[11px] text-muted mb-1.5">{docRule.label}. PDF, JPG or PNG, up to 5 MB.</p>
          {document ? (
            <div className="flex items-center gap-2 bg-ink/[0.03] dark:bg-paper/[0.05] border border-line rounded-xl p-2.5">
              <Paperclip size={14} className="text-accent shrink-0" />
              <span className="flex-1 truncate text-ink">{document.name}</span>
              <span className="text-muted shrink-0">
                {document.size < 1024 * 1024
                  ? `${Math.max(1, Math.round(document.size / 1024))} KB`
                  : `${(document.size / 1024 / 1024).toFixed(2)} MB`}
              </span>
              <button
                type="button"
                onClick={clearDocument}
                className="p-1 rounded-full text-muted hover:text-ink hover:bg-line/50"
                aria-label="Remove document"
              >
                <X size={12} />
              </button>
            </div>
          ) : (
            <label
              className={`flex items-center justify-center gap-2 border border-dashed rounded-xl p-3 cursor-pointer text-muted hover:border-accent hover:text-ink transition-colors ${
                docRequired ? 'border-rose-500/40' : 'border-line'
              }`}
            >
              <Paperclip size={14} />
              Attach document
              <input
                ref={fileInput}
                type="file"
                accept={LEAVE_DOCUMENT_ACCEPT}
                className="hidden"
                onChange={(e) => handleFile(e.target.files?.[0])}
              />
            </label>
          )}
        </div>

        <div>
          <label className="font-medium text-xs text-muted block mb-1">Reason (optional)</label>
          <textarea
            rows={3}
            placeholder="Optional details for the HR Admin..."
            value={form.reason}
            onChange={(e) => setForm({ ...form, reason: e.target.value })}
            className={`${fieldClass} resize-none`}
          />
        </div>

        <div className="pt-2 flex justify-end gap-2 border-t border-line/50 mt-4">
          <Button variant="ghost" type="button" onClick={onClose} disabled={loading}>
            Cancel
          </Button>
          <Button variant="primary" type="submit" disabled={loading}>
            {loading ? 'Submitting...' : 'Submit'}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
