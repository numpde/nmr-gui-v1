import { CapAlignedSymbol } from "../../ui/CapAlignedSymbol";
import { StatusDisplay, StatusMark } from "../../ui/StatusDisplay";
import { ColumnStateSymbol } from "./ColumnStateIndicator";
import { LOCAL_STATE_LABELS } from "../../ui/state-display";
import { useId, type Ref } from "react";

export type JobMembershipChoice = Readonly<{
  selected: boolean | null;
  loading: boolean;
  disabledReason?: string | undefined;
  editing: boolean;
  disabled: boolean;
  saving: boolean;
  unconfirmed: boolean;
  label: string;
  onChange: (selected: boolean) => void;
}>;

export function jobMembershipChoiceDisabled(choice: JobMembershipChoice): boolean {
  return !choice.editing || choice.disabled || choice.saving || choice.unconfirmed || choice.selected === null;
}

/** A lost save response can leave membership absent while the attempted update is still known to be unconfirmed. */
export function ColumnJobMembershipFact({
  inputRef, ...choice
}: JobMembershipChoice & Readonly<{ inputRef?: Ref<HTMLInputElement> }>) {
  const { selected, loading, saving, unconfirmed, label, onChange, disabledReason } = choice;
  const checkboxId = useId();
  if (selected === false && !choice.editing && !saving && !unconfirmed) return null;
  return <>
    <dt>{unconfirmed || selected === null ? "Attached" : <label htmlFor={checkboxId}>Attached</label>}</dt>
    <dd>
      {unconfirmed ? (
        <StatusDisplay mark="unknown" label="Selection unconfirmed" />
      ) : selected === null ? (
        <CapAlignedSymbol><ColumnStateSymbol kind={loading ? "loading" : "unknown"}
          label={loading ? "Loading" : LOCAL_STATE_LABELS.unknown} /></CapAlignedSymbol>
      ) : (
        <label className="column-job-selection-editor" title={disabledReason}>
          <CapAlignedSymbol><input id={checkboxId} ref={inputRef} type="checkbox" aria-label={label}
            data-card-selection-control={inputRef === undefined ? undefined : "true"}
            checked={selected} disabled={jobMembershipChoiceDisabled(choice)} aria-busy={saving}
            onChange={(event) => onChange(event.currentTarget.checked)} /></CapAlignedSymbol>
          {saving ? <StatusMark kind="progress" /> : null}
        </label>
      )}
    </dd>
  </>;
}
