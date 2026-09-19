import { forwardRef } from "react";
import "./description-editor.css";

export type DescriptionFieldProps = Readonly<{
  label: string;
  value: string;
  onChange: (value: string) => void;
  readOnly?: boolean;
  invalid?: boolean;
  describedBy?: string | undefined;
  placeholder?: string;
}>;

export const DescriptionField = forwardRef<HTMLTextAreaElement, DescriptionFieldProps>(
  function DescriptionField({ label, value, onChange, readOnly = false, invalid = false, describedBy, placeholder }, ref) {
    return <textarea ref={ref} className="description-field" rows={1}
      aria-label={label} aria-invalid={invalid || undefined} aria-describedby={describedBy}
      value={value} readOnly={readOnly} placeholder={placeholder}
      onChange={event => onChange(event.currentTarget.value)} />;
  }
);
