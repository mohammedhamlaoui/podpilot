import { SavingOverlay } from "./LoadingComponents";
import { createPortal } from "react-dom";

export default function ImportProgressModal({ progress, onClose, onCancel }) {
  if (!progress?.open) return null;

  const hasFailures = Array.isArray(progress.failures) && progress.failures.length > 0;

  if (!progress.done) {
    const total = progress.createTotal || 0;
    const completed = progress.createDone || 0;
    return (
      <SavingOverlay
        show
        onCancel={progress.step === "finalizing" ? undefined : onCancel}
        progress={{
          current: Math.min(completed + 1, total),
          total,
          percent: total ? Math.round(completed / total * 100) : 0,
          stopping: progress.stopping,
          status: progress.retryWaitSeconds ? `Upload limit reached. Retrying in ${progress.retryWaitSeconds}s…` : undefined,
        }}
      />
    );
  }

  return createPortal(
    <div className="pp-loading-card-overlay">
      <div className="pp-loading-card" onClick={(event) => event.stopPropagation()} role="dialog" aria-modal="true">
        <h3 className="pp-loading-card-title">
          {progress.stopped ? "Upload stopped" : progress.status === "Failed" ? "Import failed" : "Import completed"}
        </h3>
            <p className="pp-loading-card-subtitle">
              {progress.message || "Bulk import has finished."}
            </p>

            {hasFailures && (
              <div className="pp-loading-card-failures">
                <div style={{ fontSize: "12px", fontWeight: "700", marginBottom: "6px", color: "var(--text-primary)" }}>
                  {progress.failures.length} item{progress.failures.length === 1 ? "" : "s"} need attention:
                </div>
                {progress.failures.map((failure, idx) => (
                  <div key={idx} className="pp-loading-card-failure-row">
                    <span className="pp-loading-card-failure-name">{failure.filename}</span>
                    <span className="pp-loading-card-failure-reason">{failure.reason || "Failed"}</span>
                  </div>
                ))}
              </div>
            )}

            <button
              type="button"
              className="pp-loading-card-btn"
              onClick={onClose}
            >
              Close
            </button>
      </div>
    </div>,
    document.body
  );
}
