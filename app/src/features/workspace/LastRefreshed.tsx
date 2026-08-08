import { RelativeTime } from "../RelativeTime";

export function LastRefreshed({
  timestamp,
  subject
}: Readonly<{
  timestamp: string | null;
  subject?: string;
}>) {
  if (timestamp === null) return null;
  return (
    <p className="refresh-recency">
      {subject === undefined ? "Last refreshed" : `${subject} last refreshed`}{" "}
      <RelativeTime timestamp={timestamp} />
    </p>
  );
}
