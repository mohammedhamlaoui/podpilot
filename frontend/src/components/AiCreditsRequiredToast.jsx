import { useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import {
  getAiCreditsCheckoutUrl,
} from "../utils/aiCredits";
import { Sparkles } from "lucide-react";
import Icon from "./Icon";

export default function AiCreditsRequiredToast({ onDismiss }) {
  return (
    <div className="ai-credits-toast-content" role="status">
      <span className="credit-mark"><Sparkles size={21} aria-hidden="true" /></span>
      <div className="ai-credits-toast-copy">
        <strong>You’re out of AI credits</strong>
        <span>Add credits to continue generating listings and running AI checks.</span>
      </div>
      <a className="ai-credits-toast-cta" href={getAiCreditsCheckoutUrl()} target="_blank" rel="noopener noreferrer">
        Get 1,000 AI credits
      </a>
      {onDismiss && (
        <button type="button" className="ai-credits-toast-close" onClick={onDismiss} aria-label="Dismiss">
          <Icon name="x" />
        </button>
      )}
    </div>
  );
}

export function AiCreditsDialog({ onDismiss }) {
  const ref = useRef(null);
  useEffect(() => {
    const node = ref.current;
    node.showModal();
    return () => node.close();
  }, []);
  return createPortal(
    <dialog className="ai-credits-dialog" ref={ref} aria-label="Out of AI credits"
      onCancel={event => { event.preventDefault(); event.stopPropagation(); onDismiss(); }}>
      <AiCreditsRequiredToast onDismiss={onDismiss} />
    </dialog>, document.body
  );
}
