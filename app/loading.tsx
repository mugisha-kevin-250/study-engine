export default function Loading() {
  return (
    <main
      className="st-opening-loader"
      role="status"
      aria-live="polite"
      aria-label="Opening Study Engine"
      aria-busy="true"
    >
      <div className="st-loader-orbit st-loader-orbit-one" aria-hidden="true" />
      <div className="st-loader-orbit st-loader-orbit-two" aria-hidden="true" />
      <div className="st-loader-content">
        <div className="st-loader-mark" aria-hidden="true">
          <span>SE</span>
          <i />
        </div>
        <p className="st-loader-kicker">WORK · COURAGE · SOLIDARITY</p>
        <h1>Study Engine</h1>
        <p className="st-loader-message">Preparing your learning workspace</p>
        <div className="st-loader-track" aria-hidden="true"><span /></div>
        <span className="sr-only">Loading page content…</span>
      </div>
    </main>
  );
}
