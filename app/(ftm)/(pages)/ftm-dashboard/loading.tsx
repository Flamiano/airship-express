export default function DashboardLoading() {
  return (
    <div role="status" aria-live="polite" className="flex min-h-screen flex-col items-center justify-center gap-3 px-6 text-center text-slate-700">
      <span aria-hidden="true" className="h-8 w-8 animate-spin rounded-full border-4 border-pink-100 border-t-pink-600" />
      <p className="text-sm font-semibold">Loading dashboard…</p>
    </div>
  );
}
