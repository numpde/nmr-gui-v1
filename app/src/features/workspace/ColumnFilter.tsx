import { Autocomplete } from "@base-ui/react/autocomplete";
import { useEffect, useRef, useState } from "react";
import { columnFilterMatches } from "./use-column-filter";
import "./column-filter.css";

export function ColumnFilter({ value, suggestions, label, onChange }: Readonly<{
  value: string;
  suggestions?: readonly string[];
  label: string;
  onChange: (value: string) => void;
}>) {
  const [acceptedSuggestion, setAcceptedSuggestion] = useState<string>();
  const matchingSuggestions = (suggestions ?? []).filter(suggestion => columnFilterMatches(value, [suggestion]));
  const hasSuggestions = matchingSuggestions.length > 0 && acceptedSuggestion !== value;
  const [open, setOpen] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => { if (!hasSuggestions) setOpen(false); }, [hasSuggestions]);
  return <Autocomplete.Root items={suggestions ?? []} filteredItems={matchingSuggestions} mode="list" value={value}
    onValueChange={(next, details) => {
      setAcceptedSuggestion(details.reason === "item-press" ? next : undefined);
      onChange(next);
    }}
    open={hasSuggestions && open} onOpenChange={setOpen}>
    <Autocomplete.InputGroup className="column-filter">
      <Autocomplete.Input ref={input} className="column-filter__input" aria-label={`Filter loaded ${label}`}
        placeholder={`Filter loaded ${label}`} autoComplete="off" spellCheck={false}
        onKeyDown={event => {
          if (event.key !== "Escape" || (hasSuggestions && open)) return;
          // Escape dismisses the list first, then exits the field without
          // invoking the library's closed-list action of clearing its value.
          event.preventBaseUIHandler();
          event.preventDefault();
          event.stopPropagation();
          event.currentTarget.blur();
        }} />
      <Autocomplete.Clear className="column-filter__clear" aria-label={`Clear ${label} filter`}
        onClick={event => {
          if (document.activeElement === input.current) return;
          // Clearing a compact filter must not activate the field. Base UI's
          // usual clear action returns focus to the input unconditionally.
          event.preventBaseUIHandler();
          setAcceptedSuggestion(undefined);
          onChange("");
          setOpen(false);
        }}>
        <svg aria-hidden="true" width="16" height="16" viewBox="0 0 16 16" fill="none">
          <path d="m4 4 8 8M12 4l-8 8" stroke="currentColor" strokeWidth="1.5" />
        </svg>
      </Autocomplete.Clear>
      {!hasSuggestions ? null : <Autocomplete.Trigger className="column-filter__trigger" aria-label={`Choose ${label} filter`}>
        <svg aria-hidden="true" width="16" height="16" viewBox="0 0 16 16" fill="none">
          <path d="m3 6 5 5 5-5" stroke="currentColor" strokeWidth="1.5" />
        </svg>
      </Autocomplete.Trigger>}
    </Autocomplete.InputGroup>
    <Autocomplete.Portal>
      <Autocomplete.Positioner className="column-filter__positioner" sideOffset={4} collisionPadding={8}>
        <Autocomplete.Popup className="column-filter__popup">
          <Autocomplete.List className="column-filter__list">
            {(suggestion: string) => <Autocomplete.Item key={suggestion} value={suggestion} className="column-filter__option">{suggestion}</Autocomplete.Item>}
          </Autocomplete.List>
        </Autocomplete.Popup>
      </Autocomplete.Positioner>
    </Autocomplete.Portal>
  </Autocomplete.Root>;
}
