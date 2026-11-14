import { Autocomplete } from "@base-ui/react/autocomplete";
import type { JobListItem } from "../../api/job-list";
import { jobStateDisplay } from "../job-details/job-state-display";
import "./job-filter.css";

export type JobFilterValue = { kind: "text" | "analysis"; text: string };

export function jobMatchesFilter(job: JobListItem, filter: JobFilterValue): boolean {
  if (filter.kind === "analysis") return job.analysisKindRef === filter.text;
  const query = filter.text.trim().toLowerCase();
  return query === "" || [job.description, job.analysisKindRef, job.jobRef, jobStateDisplay(job.state).label]
    .some((text) => text.toLowerCase().includes(query));
}

export function JobFilter({ value, kinds, onChange }: Readonly<{
  value: JobFilterValue;
  kinds: readonly string[];
  onChange: (value: JobFilterValue) => void;
}>) {
  return <><Autocomplete.Root items={kinds} mode="none" value={value.text}
    onValueChange={(text, details) => onChange({ kind: details.reason === "item-press" ? "analysis" : "text", text })}>
    <Autocomplete.InputGroup className="job-filter">
      <Autocomplete.Input className="job-filter__input" aria-label="Filter loaded jobs"
        placeholder="Filter jobs" autoComplete="off" spellCheck={false} />
      <Autocomplete.Clear className="job-filter__clear" aria-label="Clear job filter">
        <svg aria-hidden="true" width="16" height="16" viewBox="0 0 16 16" fill="none">
          <path d="m4 4 8 8M12 4l-8 8" stroke="currentColor" strokeWidth="1.5" />
        </svg>
      </Autocomplete.Clear>
      <Autocomplete.Trigger className="job-filter__trigger" aria-label="Choose an analysis kind"
        disabled={kinds.length === 0}>
        <svg aria-hidden="true" width="16" height="16" viewBox="0 0 16 16" fill="none">
          <path d="m3 6 5 5 5-5" stroke="currentColor" strokeWidth="1.5" />
        </svg>
      </Autocomplete.Trigger>
    </Autocomplete.InputGroup>
    <Autocomplete.Portal>
      <Autocomplete.Positioner className="job-filter__positioner" sideOffset={4} collisionPadding={8}>
        <Autocomplete.Popup className="job-filter__popup">
          <Autocomplete.List className="job-filter__list">
            {(kind: string) => <Autocomplete.Item key={kind} value={kind} className="job-filter__option"
              onClick={() => onChange({ kind: "analysis", text: kind })}>{kind}</Autocomplete.Item>}
          </Autocomplete.List>
        </Autocomplete.Popup>
      </Autocomplete.Positioner>
    </Autocomplete.Portal>
  </Autocomplete.Root>{value.kind === "analysis" ? <small>Exact analysis kind</small> : null}</>;
}
