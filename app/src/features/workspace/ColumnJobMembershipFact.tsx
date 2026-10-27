import { StatusDisplay, StatusMark } from "../../ui/StatusDisplay";
import { LOCAL_STATE_LABELS } from "../../ui/state-display";

/** A lost save response can leave membership absent while the attempted update is still known to be unconfirmed. */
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
      {unconfirmed ? (
        <StatusDisplay mark="unknown" label="Selection unconfirmed" />
      ) : selected === null ? (
        <StatusDisplay mark="unknown" label={LOCAL_STATE_LABELS.unknown} />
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
