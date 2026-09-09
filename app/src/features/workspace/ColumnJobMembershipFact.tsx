import { StatusDisplay } from "../../ui/StatusDisplay";

export function ColumnJobMembershipFact({
  selected, editing, disabled, saving, unconfirmed, label, noun, onChange, disabledReason
}: Readonly<{
  selected: boolean | null;
  disabledReason?: string | undefined;
  editing: boolean;
  disabled: boolean;
  saving: boolean;
  unconfirmed: boolean;
  label: string;
  noun: string;
  onChange: (selected: boolean) => void;
}>) {
  return <>
    <dt>For this Job</dt>
    <dd>
      {editing ? (
        <label className="column-job-selection-editor" title={disabledReason}>
          <input type="checkbox" aria-label={label}
            checked={selected === true} disabled={disabled}
            onChange={(event) => onChange(event.currentTarget.checked)} />
          <span>Use this {noun}</span>
        </label>
      ) : selected === null ? (
        <StatusDisplay mark="unknown" label="Unknown" />
      ) : unconfirmed ? (
        <StatusDisplay mark="unknown" label="Selection unconfirmed" />
      ) : saving ? (
        <StatusDisplay mark="progress" label={`${selected ? "Selected" : "Not selected"} (saving)`} />
      ) : selected ? (
        <StatusDisplay mark="success" label="Selected" />
      ) : (
        <StatusDisplay label="Not selected" />
      )}
    </dd>
  </>;
}
