import { forwardRef, type ChangeEventHandler } from "react";

import "./file-picker.css";

export const FilePicker = forwardRef<HTMLInputElement, Readonly<{
  label: string;
  prompt: string;
  fileName?: string | undefined;
  accept?: string;
  describedBy?: string;
  disabled: boolean;
  onChange: ChangeEventHandler<HTMLInputElement>;
}>>(function FilePicker({ label, prompt, fileName, accept, describedBy, disabled, onChange }, ref) {
  return <label className="file-picker" aria-disabled={disabled}>
    <input ref={ref} type="file" aria-label={label} aria-describedby={describedBy} accept={accept}
      disabled={disabled} onChange={onChange} title={fileName ?? prompt} />
    <span aria-hidden="true">{fileName ?? prompt}</span>
  </label>;
});
