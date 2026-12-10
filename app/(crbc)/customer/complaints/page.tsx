"use client";

import { useState, useEffect, useCallback, useMemo } from "react";
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  LifeBuoy,
  ListChecks,
  Loader2,
  Package,
  Plus,
  RefreshCw,
  Send,
  X,
} from "lucide-react";
import {
  PageHeader,
  Panel,
  EmptyState,
  PrimaryButton,
  SecondaryButton,
  Input,
  Textarea,
  Select,
  SelectOption,
  StatusPill,
  Avatar,
} from "../../components/customer/PortalUI";
import { createConcern, getCustomerConcerns, getConcernDetail } from "../../actions/concern";
import type { Concern, ConcernCategory, ConcernStatus } from "../../types/concern";

const CATEGORIES: { value: ConcernCategory; label: string; requiresRef: boolean }[] = [
  { value: "delivery", label: "Delivery Issue", requiresRef: true },
  { value: "wrong_item", label: "Wrong Item", requiresRef: true },
  { value: "damaged", label: "Damaged Item", requiresRef: true },
  { value: "billing", label: "Billing Inquiry", requiresRef: false },
  { value: "other", label: "Other", requiresRef: false },
];

const STATUS_LABELS: Record<ConcernStatus, string> = {
  open: "Open",
  in_progress: "In Progress",
  resolved: "Resolved",
  closed: "Closed",
};

function formatDateTime(iso: string) {
  return new Date(iso).toLocaleString("en-PH", {
    month: "short", day: "numeric", year: "numeric",
    hour: "2-digit", minute: "2-digit", hour12: true
  });
}

function formatDate(iso: string) {
  return new Date(iso).toLocaleDateString("en-PH", {
    month: "short", day: "numeric", year: "numeric",
  });
}

interface ActivityItem {
  id: string;
  text: string;
  author: string;
  time: string;
  kind: "update" | "timeline";
}

function buildActivity(concern: Concern): ActivityItem[] {
  const updates: ActivityItem[] = (concern.customerUpdates ?? []).map((u) => ({
    id: `u-${u.id}`,
    text: u.text,
    author: u.author,
    time: u.time,
    kind: "update" as const,
  }));

  const timeline: ActivityItem[] = (concern.timeline ?? [])
    .filter((t) => t.type !== "customer_update")
    .map((t) => ({
      id: `t-${t.id}`,
      text: t.text,
      author: t.author,
      time: t.time,
      kind: "timeline" as const,
    }));

  return [...updates, ...timeline].sort((a, b) => b.time.localeCompare(a.time));
}

export default function CustomerComplaintsPage() {
  const [concerns, setConcerns] = useState<Concern[]>([]);
  const [selected, setSelected] = useState<Concern | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [form, setForm] = useState({
    subject: "",
    category: "delivery" as ConcernCategory,
    shipmentId: "",
    description: "",
  });
  const [formError, setFormError] = useState("");

  const selectedCategory = CATEGORIES.find(c => c.value === form.category)!;
  const refRequired = selectedCategory.requiresRef;

  const counts = useMemo(() => {
    const open = concerns.filter((c) => c.status === "open").length;
    const inProgress = concerns.filter((c) => c.status === "in_progress").length;
    const resolved = concerns.filter((c) => c.status === "resolved" || c.status === "closed").length;
    return { open, inProgress, resolved, total: concerns.length };
  }, [concerns]);

  const activity = useMemo(
    () => (selected ? buildActivity(selected) : []),
    [selected]
  );

  // Used by Retry / Refresh (event handlers), so setState here is fine.
  const loadConcerns = useCallback(async () => {
    try {
      const result = await getCustomerConcerns();
      if (result.error) throw new Error(result.error);
      setError(null);
      setConcerns(result.concerns);
      setSelected(prev => prev ?? result.concerns[0] ?? null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to load concerns");
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  async function loadConcernDetail(concernId: string) {
    const result = await getConcernDetail(concernId);
    if (!result.error && result.concern) {
      setSelected(result.concern);
    }
  }

  // Initial load: every setState happens after an await, not synchronously in the effect body.
  useEffect(() => {
    let cancelled = false;

    (async () => {
      try {
        const result = await getCustomerConcerns();
        if (cancelled) return;
        if (result.error) {
          setError(result.error);
        } else {
          setConcerns(result.concerns);
          setSelected(prev => prev ?? result.concerns[0] ?? null);
        }
      } catch (e) {
        if (cancelled) return;
        setError(e instanceof Error ? e.message : "Failed to load concerns");
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, []);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setFormError("");
    setSubmitting(true);

    if (!form.subject.trim() || !form.description.trim()) {
      setFormError("Subject and description are required.");
      setSubmitting(false);
      return;
    }
    if (refRequired && !form.shipmentId.trim()) {
      setFormError("A Shipment Reference ID is required for this category.");
      setSubmitting(false);
      return;
    }

    const result = await createConcern({
      subject: form.subject.trim(),
      category: form.category,
      shipmentId: form.shipmentId.trim() || undefined,
      description: form.description.trim(),
    });

    if (result.error) {
      setFormError(result.error);
      setSubmitting(false);
      return;
    }

    setConcerns(prev => [result.concern!, ...prev]);
    setSelected(result.concern!);
    setForm({ subject: "", category: "delivery", shipmentId: "", description: "" });
    setShowForm(false);
    setSubmitting(false);
  }

  async function handleRefresh() {
    setRefreshing(true);
    await loadConcerns();
  }

  if (loading) {
    return (
      <div className="mx-auto max-w-4xl space-y-5 py-6">
        <PageHeader
          title="Complaints & Concerns"
          description="Tell us if something went wrong — we'll look into it and keep you updated here."
        />
        <Panel>
          <div className="flex items-center justify-center py-12">
            <Loader2 size={24} className="animate-spin text-accent" />
            <span className="ml-3 text-sm text-muted">Loading your concerns…</span>
          </div>
        </Panel>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-4xl space-y-5 py-6">
      <PageHeader
        title="Complaints & Concerns"
        action={
          <PrimaryButton
            onClick={() => setShowForm(v => !v)}
            disabled={submitting}
          >
            {showForm ? <X size={14} /> : <Plus size={14} />}
            {showForm ? "Cancel" : "File a concern"}
          </PrimaryButton>
        }
      />

      {error && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 dark:border-red-900 dark:bg-red-950/40" role="alert">
          <div className="flex items-center gap-2">
            <AlertCircle size={16} className="text-red-600 dark:text-red-400 shrink-0" />
            <p className="text-sm text-red-600 dark:text-red-400">{error}</p>
            <button onClick={handleRefresh} className="ml-auto shrink-0 text-sm font-medium text-red-600 hover:underline dark:text-red-400">
              Retry
            </button>
          </div>
        </div>
      )}

      {/* Summary strip — only when there is something to summarize */}
      {counts.total > 0 && (
        <div className="grid grid-cols-3 gap-3">
          {[
            { label: "Waiting for review", value: counts.open, icon: AlertCircle },
            { label: "In progress", value: counts.inProgress, icon: Clock },
            { label: "Resolved / closed", value: counts.resolved, icon: CheckCircle2 },
          ].map(({ label, value, icon: Icon }) => (
            <div
              key={label}
              className="flex items-center gap-3 rounded-lg border border-line bg-background px-4 py-3"
            >
              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-foreground/5">
                <Icon size={15} className="text-muted" />
              </div>
              <div className="min-w-0">
                <p className="truncate text-xs text-muted">{label}</p>
                <p className="text-xl font-semibold text-foreground">{value}</p>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Submit form */}
      {showForm && (
        <Panel title="File a new concern" className="space-y-4">
          <form onSubmit={handleSubmit} className="px-5 py-4 space-y-4">
            {formError && (
              <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2.5 text-sm text-red-700 dark:border-red-900 dark:bg-red-950/40 dark:text-red-300" role="alert">
                {formError}
              </div>
            )}

            <div>
              <label htmlFor="subject" className="mb-1.5 block text-xs font-medium text-muted">Subject <span className="text-accent">*</span></label>
              <Input
                id="subject"
                value={form.subject}
                onChange={e => setForm({ ...form, subject: e.target.value })}
                placeholder="Brief summary of your concern"
                disabled={submitting}
                required
              />
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label htmlFor="category" className="mb-1.5 block text-xs font-medium text-muted">Category</label>
                <Select
                  id="category"
                  value={form.category}
                  onChange={e => setForm({ ...form, category: e.target.value as ConcernCategory })}
                  disabled={submitting}
                >
                  {CATEGORIES.map(c => (
                    <SelectOption key={c.value} value={c.value}>{c.label}</SelectOption>
                  ))}
                </Select>
              </div>

              <div>
                <label htmlFor="shipmentId" className="mb-1.5 block text-xs font-medium text-muted">
                  Shipment Reference ID {refRequired && <span className="text-accent">*</span>}
                </label>
                <Input
                  id="shipmentId"
                  value={form.shipmentId}
                  onChange={e => setForm({ ...form, shipmentId: e.target.value })}
                  placeholder={refRequired ? "e.g. REQ-0123" : "Optional — e.g. REQ-0123"}
                  disabled={submitting}
                />
                <p className="mt-1.5 text-[11px] text-muted">
                  {refRequired
                    ? "Required for Delivery, Wrong Item, and Damaged categories."
                    : "Leave blank if this isn't about a specific shipment."}
                </p>
              </div>
            </div>

            <div>
              <label htmlFor="description" className="mb-1.5 block text-xs font-medium text-muted">Description <span className="text-accent">*</span></label>
              <Textarea
                id="description"
                value={form.description}
                onChange={e => setForm({ ...form, description: e.target.value })}
                placeholder="Tell us what happened. Include dates, tracking numbers, and anything else that will help us look into it."
                rows={5}
                disabled={submitting}
                required
              />
            </div>

            <div className="flex flex-col gap-2 border-t border-line pt-4 sm:flex-row sm:justify-end">
              <SecondaryButton
                type="button"
                onClick={() => setShowForm(false)}
                disabled={submitting}
              >
                Cancel
              </SecondaryButton>
              <PrimaryButton type="submit" disabled={submitting}>
                {submitting ? (
                  <>
                    <Loader2 size={14} className="mr-1 animate-spin" /> Submitting…
                  </>
                ) : (
                  <>
                    <Send size={14} className="mr-1" /> Submit concern
                  </>
                )}
              </PrimaryButton>
            </div>
          </form>
        </Panel>
      )}

      {/* List + detail: stacked on mobile (detail opens right below the list),
          side-by-side on desktop with the detail taking the wider share. */}
      <div className="grid gap-5 lg:grid-cols-5">
        {/* Concern list */}
        <div className="lg:col-span-2">
          <Panel
            title="Your concerns"
            description={counts.total === 0 ? undefined : `${counts.total} total`}
            action={
              <button
                onClick={handleRefresh}
                disabled={refreshing}
                className="inline-flex shrink-0 items-center gap-1 text-xs text-muted transition-colors hover:text-foreground disabled:opacity-50"
                title="Refresh"
              >
                <RefreshCw size={12} className={refreshing ? "animate-spin" : ""} />
                Refresh
              </button>
            }
          >
            {concerns.length === 0 ? (
              <EmptyState
                icon={<LifeBuoy size={18} />}
                title="No concerns yet"
                description="If something goes wrong with a shipment, file a concern here and we'll get back to you within 24–48 hours."
                action={
                  <PrimaryButton onClick={() => setShowForm(true)} disabled={submitting}>
                    <Plus size={14} /> File a concern
                  </PrimaryButton>
                }
              />
            ) : (
              <div className="divide-y divide-line">
                {concerns.map(c => {
                  const isSelected = selected?.id === c.id;
                  const catLabel = CATEGORIES.find(cat => cat.value === c.category)?.label ?? c.category;
                  return (
                    <button
                      key={c.id}
                      onClick={() => loadConcernDetail(c.id)}
                      aria-pressed={isSelected}
                      className={`block w-full px-4 py-3.5 text-left transition-colors hover:bg-line/30 ${
                        isSelected ? "border-l-2 border-l-accent bg-line/30" : "border-l-2 border-l-transparent"
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <p className="flex-1 text-sm font-medium leading-snug text-foreground">{c.subject}</p>
                        <StatusPill status={c.status} label={STATUS_LABELS[c.status]} />
                      </div>
                      <p className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted">
                        <span className="font-mono">{c.concern_number}</span>
                        <span aria-hidden="true">·</span>
                        <span>{catLabel}</span>
                        <span aria-hidden="true">·</span>
                        <span>{formatDate(c.created_at)}</span>
                      </p>
                      {c.shipment && (
                        <p className="mt-1.5 flex items-center gap-1.5 text-xs text-muted">
                          <Package size={11} className="shrink-0" />
                          <span className="font-mono">{c.shipment.request_id}</span>
                          <span>· {c.shipment.status}</span>
                        </p>
                      )}
                    </button>
                  );
                })}
              </div>
            )}
          </Panel>
        </div>

        {/* Concern detail */}
        <div className="lg:col-span-3">
          {selected ? (
            <Panel title={selected.subject} className="overflow-hidden">
              <div className="px-5 py-4">
                {/* Status row — shown once */}
                <div className="flex flex-wrap items-center gap-2">
                  <StatusPill status={selected.status} label={STATUS_LABELS[selected.status]} />
                  <span className="text-xs text-muted">
                    {CATEGORIES.find(ct => ct.value === selected.category)?.label ?? selected.category}
                    {" · "}
                    <span className="font-mono">{selected.concern_number}</span>
                  </span>
                </div>

                {/* Plain-English status line */}
                <p className="mt-3 max-w-2xl text-sm leading-relaxed text-muted">
                  {selected.status === "open" && "We've received your concern and it's waiting to be reviewed. We'll update you here as soon as our team picks it up."}
                  {selected.status === "in_progress" && "Our team is looking into this now. We'll post updates here as we make progress."}
                  {selected.status === "resolved" && "This concern has been resolved. Details are below — if you need anything else, feel free to file a new concern."}
                  {selected.status === "closed" && "This concern has been closed."}
                </p>

                {/* What you reported */}
                <div className="mt-5">
                  <h3 className="text-xs font-medium text-muted">What you reported</h3>
                  <div className="mt-2 rounded-lg bg-foreground/5 px-4 py-3">
                    <p className="whitespace-pre-wrap text-sm leading-relaxed text-foreground">{selected.description}</p>
                  </div>
                </div>

                {/* Resolution */}
                {selected.resolution_notes && (
                  <div className="mt-5 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 dark:border-emerald-900 dark:bg-emerald-950/40">
                    <p className="flex items-center gap-1.5 text-xs font-medium text-emerald-700 dark:text-emerald-300">
                      <CheckCircle2 size={13} /> Resolution
                    </p>
                    <p className="mt-1.5 whitespace-pre-wrap text-sm leading-relaxed text-emerald-900 dark:text-emerald-100">{selected.resolution_notes}</p>
                    {selected.resolved_at && (
                      <p className="mt-1 text-[11px] text-emerald-700 dark:text-emerald-300">
                        Resolved {formatDateTime(selected.resolved_at)}
                      </p>
                    )}
                  </div>
                )}

                {/* Meta grid */}
                <dl className="mt-5 grid grid-cols-2 gap-x-4 gap-y-4 border-t border-line pt-4 sm:grid-cols-3">
                  <div className="min-w-0">
                    <dt className="text-xs text-muted">Submitted</dt>
                    <dd className="mt-0.5 text-sm text-foreground">{formatDateTime(selected.created_at)}</dd>
                  </div>
                  <div className="min-w-0">
                    <dt className="text-xs text-muted">Last updated</dt>
                    <dd className="mt-0.5 text-sm text-foreground">{formatDateTime(selected.updated_at)}</dd>
                  </div>
                  {selected.assigned_to_profile && (
                    <div className="min-w-0">
                      <dt className="text-xs text-muted">Handled by</dt>
                      <dd className="mt-0.5 flex items-center gap-2 text-sm text-foreground">
                        <Avatar name={selected.assigned_to_profile.full_name || "Staff"} size={20} />
                        <span className="truncate">{selected.assigned_to_profile.full_name}</span>
                      </dd>
                    </div>
                  )}
                  {selected.shipment && (
                    <>
                      <div className="min-w-0">
                        <dt className="text-xs text-muted">Related shipment</dt>
                        <dd className="mt-0.5 font-mono text-sm text-foreground">{selected.shipment.request_id}</dd>
                      </div>
                      <div className="min-w-0">
                        <dt className="text-xs text-muted">Shipment status</dt>
                        <dd className="mt-0.5 text-sm text-foreground">{selected.shipment.status}</dd>
                      </div>
                    </>
                  )}
                </dl>

                {/* Activity — one merged, newest-first thread */}
                {activity.length > 0 && (
                  <div className="mt-5 border-t border-line pt-4">
                    <h3 className="flex items-center gap-1.5 text-xs font-medium text-muted">
                      <ListChecks size={13} /> Activity
                    </h3>
                    <ol className="mt-3 space-y-3">
                      {activity.map((item, index) => {
                        const isLatest = index === 0;
                        return (
                          <li key={item.id} className="flex gap-3">
                            <span
                              className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${isLatest ? "bg-accent" : "bg-foreground/20"}`}
                              aria-hidden="true"
                            />
                            <div className="min-w-0 flex-1">
                              <p className={`text-sm leading-relaxed ${isLatest ? "font-medium text-foreground" : "text-muted"}`}>
                                {item.text}
                              </p>
                              <p className="mt-0.5 text-[11px] text-muted">
                                {item.author} · {formatDateTime(item.time)}
                              </p>
                            </div>
                          </li>
                        );
                      })}
                    </ol>
                  </div>
                )}
              </div>
            </Panel>
          ) : (
            <Panel>
              <EmptyState
                icon={<LifeBuoy size={18} />}
                title="Select a concern"
                description="Choose a concern from the list to see what you reported, our updates, and the resolution."
              />
            </Panel>
          )}
        </div>
      </div>
    </div>
  );
}
