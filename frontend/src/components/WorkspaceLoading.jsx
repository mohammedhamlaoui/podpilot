export default function WorkspaceLoading() {
  return (
    <main className="pp-loading pp-session-launch" role="status" aria-label="Loading workspace">
      <div className="pp-session-launch-mark" aria-hidden="true">
        <img src="/brand/podpilot-logo.svg" alt="" width="56" height="56" />
      </div>
      <div className="pp-session-launch-track" aria-hidden="true"><span /></div>
    </main>
  );
}
