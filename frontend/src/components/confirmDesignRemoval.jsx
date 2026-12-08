import { createRoot } from "react-dom/client";
import { Trash2, FileX2 } from "lucide-react";

export function confirmDesignRemoval({ draft, name }) {
  const dialog = document.createElement("dialog");
  dialog.className = "design-removal-dialog";
  dialog.setAttribute("aria-labelledby", "design-removal-title");
  dialog.setAttribute("aria-describedby", "design-removal-description");
  document.body.appendChild(dialog);
  const root = createRoot(dialog);
  const Mark = draft ? FileX2 : Trash2;
  return new Promise((resolve) => {
    dialog.addEventListener("close", () => {
      const confirmed = dialog.returnValue === "confirm";
      root.unmount();
      dialog.remove();
      resolve(confirmed);
    }, { once: true });
    root.render(
      <form method="dialog" ref={(form) => {
        if (form && !dialog.open) {
          dialog.showModal();
          form.querySelector("button").focus();
        }
      }}>
        <span className="removal-mark"><Mark size={23} aria-hidden="true" /></span>
        <h2 id="design-removal-title">{draft ? "Discard draft?" : "Delete design?"}</h2>
        <div id="design-removal-description">
          {name && <strong>{name}</strong>}
          <p>{draft ? "You’ll lose the unsaved changes in this draft." : "This will permanently delete the design from your PodPilot workspace. You can’t undo this action."}</p>
        </div>
        <footer>
          <button type="submit" value="cancel">Cancel</button>
          <button type="submit" value="confirm">{draft ? "Discard draft" : "Delete design"}</button>
        </footer>
      </form>
    );
  });
}
