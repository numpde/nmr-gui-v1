import { forwardRef } from "react";

import { CREDENTIAL_JSON_IMPORT_HINT } from "./credential-input-hints";
import { credentialImportDraftShape } from "./credential-import-workflow";
import "./credential-text-input.css";

export const CredentialTextInput = forwardRef<HTMLTextAreaElement, Readonly<{
  id?: string;
  className?: string;
  draft: string;
  disabled: boolean;
  onDraftChanged: (value: string) => void;
  onPasted: (value: string) => boolean;
}>>(function CredentialTextInput({ id, className, draft, disabled, onDraftChanged, onPasted }, ref) {
  const shape = credentialImportDraftShape(draft);
  return <textarea
    id={id}
    className={className}
    data-credential-shape={shape}
    aria-invalid={shape === "invalid" || undefined}
    placeholder={CREDENTIAL_JSON_IMPORT_HINT}
    ref={ref}
    autoComplete="off"
    value={draft}
    disabled={disabled}
    onChange={(event) => onDraftChanged(event.currentTarget.value)}
    onPaste={(event) => {
      const pasted = event.clipboardData.getData("text/plain");
      if (pasted === "") return;
      const input = event.currentTarget;
      const next = input.value.slice(0, input.selectionStart) + pasted +
        input.value.slice(input.selectionEnd);
      if (onPasted(next)) event.preventDefault();
    }}
  />;
});
