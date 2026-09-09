import { StatusDisplay, StatusMark } from "../../ui/StatusDisplay";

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
      {selected === null ? (
        <StatusDisplay mark="unknown" label="Unknown" />
      ) : unconfirmed ? (
        <StatusDisplay mark="unknown" label="Selection unconfirmed" />
      ) : (
        <label className="column-job-selection-editor" title={disabledReason}>
          <input type="checkbox" aria-label={label}
            checked={selected} disabled={!editing || disabled || saving} aria-busy={saving}
            onChange={(event) => onChange(event.currentTarget.checked)} />
          <span>Use this {noun}</span>
          {saving ? <StatusMark kind="progress" /> : null}
        </label>
      )}
    </dd>
  </>;
}
