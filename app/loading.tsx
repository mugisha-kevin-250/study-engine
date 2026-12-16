export default function Loading() {
  return (
    <main className="mx-auto min-h-[55vh] max-w-6xl p-4 sm:p-8" aria-busy="true" aria-live="polite">
      <div className="mb-6 h-8 w-56 animate-pulse rounded-lg bg-white/10" />
      <div className="mb-8 h-4 w-80 max-w-full animate-pulse rounded bg-white/10" />
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {Array.from({ length: 6 }, (_, index) => <div key={index} className="h-44 animate-pulse rounded-2xl border border-white/10 bg-white/[0.04]" />)}
      </div>
      <p className="sr-only">Loading page content</p>
    </main>
  );
}
