import { useEffect, useState } from "react";

export function columnFilterMatches(value: string, content: readonly string[]): boolean {
  const query = value.trim().toLowerCase();
  return query === "" || content.some(text => text.toLowerCase().includes(query));
}

/** Each column keeps its own query; changing its resource scope clears it. */
export function useColumnFilter(scope: string) {
  const [filter, setFilter] = useState({ scope, value: "" });
  const value = filter.scope === scope ? filter.value : "";
  useEffect(() => { setFilter({ scope, value: "" }); }, [scope]);
  return {
    value,
    onChange: (value: string) => setFilter({ scope, value }),
    matches: (content: readonly string[]) => columnFilterMatches(value, content)
  };
}
