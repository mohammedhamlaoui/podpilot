import { useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import { AI_CREDITS_REQUIRED_MESSAGE } from "../utils/aiCredits";
import AiCreditsRequiredToast from "./AiCreditsRequiredToast";

export default function ListingBatchDialog({ running, index, total, retrySeconds, items, error, onStop, onClose }) {
  const dialog = useRef(null);
  const failed = items.filter(item => item.status === "failed");
  const out = failed.some(item => item.error === AI_CREDITS_REQUIRED_MESSAGE);
  const completed = items.filter(item => item.status === "success").length;

  useEffect(() => {
    const node = dialog.current;
    node.showModal();
    return () => node.close();
  }, []);

  return createPortal(
    <dialog ref={dialog} className="pp-listing-result" aria-label="Listing generation"
      onCancel={event => {
        event.preventDefault();
        if (!running) onClose();
      }}>
      <div className="pp-loading-card">
        {running ? <>
          <div className="pp-loading-card-spinner" />
          <h3 className="pp-loading-card-title" role="status">
            {retrySeconds > 0
              ? `Rate limited. Retrying listing ${index} of ${total} in ${retrySeconds}s…`
              : `Generating listing ${index} of ${total}`}
          </h3>
          <p className="pp-loading-card-subtitle">Please wait while PodPilot prepares your designs.</p>
          <button type="button" className="pp-loading-card-btn secondary" onClick={onStop}>Stop</button>
        </> : <>
          <h3 className="pp-loading-card-title">{out ? `Generated ${completed} of ${total} listings` : "Batch generation finished"}</h3>
          {out ? <AiCreditsRequiredToast /> : error && <p className="pp-loading-card-subtitle">{error}</p>}
          {out && <p className="pp-loading-card-subtitle">Add credits, then select only the unfinished designs to try again.</p>}
          {failed.length > 0 && <div className="pp-loading-card-failures">
            {failed.map(item =>
              <div key={item.id} className="pp-loading-card-failure-row">
                <span className="pp-loading-card-failure-name">{item.name}</span>
                <span className="pp-loading-card-failure-reason">{item.error === AI_CREDITS_REQUIRED_MESSAGE ? "Needs credits" : item.error || "Failed"}</span>
              </div>)}
          </div>}
          <button type="button" className="pp-loading-card-btn" onClick={onClose}>Close</button>
        </>}
      </div>
    </dialog>, document.body,
  );
}
