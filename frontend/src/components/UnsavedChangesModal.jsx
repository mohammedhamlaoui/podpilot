import { useEffect, useRef, useState } from "react";

export default function UnsavedChangesModal({ open, onStay, onLeave, onSave }) {
  const dialog = useRef(null);
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const node = dialog.current;
    if (open) {
      setFailed(false);
      node.showModal();
    }
    return () => node.close();
  }, [open]);

  async function saveAndLeave() {
    if (saving) return;
    setSaving(true);
    setFailed(false);
    let complete = false;
    try {
      complete = await onSave();
    } catch {
      complete = false;
    } finally {
      setSaving(false);
    }
    if (complete) onLeave();
    else setFailed(true);
  }

  return (
    <dialog ref={dialog} className="pp-unsaved-modal" role="alertdialog"
      aria-labelledby="leave-title" aria-describedby="leave-description"
      onCancel={(event) => {
        event.preventDefault();
        if (!saving) onStay();
      }}>
      <header>
        <svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
          <path d="M10.3 4a2 2 0 0 1 3.4 0l8 14a2 2 0 0 1-1.7 3H4a2 2 0 0 1-1.7-3Z M12 9v4 M12 17h.01" />
        </svg>
        <h2 id="leave-title">Unsaved changes</h2>
        <button type="button" aria-label="Close" disabled={saving} onClick={onStay}>×</button>
      </header>
      <p id="leave-description">Would you like to save your changes before leaving?</p>
      {failed && <p role="alert">Couldn’t confirm the save. Choose Cancel to review your changes.</p>}
      <div className="pp-unsaved-modal-actions">
        <button type="button" className="discard" disabled={saving} onClick={onLeave}>Discard changes</button>
        <button type="button" disabled={saving} onClick={onStay}>Cancel</button>
        <button type="button" className="save" disabled={saving} onClick={saveAndLeave}>
          {saving ? "Saving…" : "Save & Leave"}
        </button>
      </div>
    </dialog>
  );
}
