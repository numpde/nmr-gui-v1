/** Converts Retry-After to a delay without shortening a server-requested wait. */
export function retryAfterMilliseconds(value: string | null, now = Date.now()): number | undefined {
  if (value === null) return undefined;
  const text = value.trim();
  if (/^\d+$/.test(text)) {
    return Math.min(Number(text) * 1000, Number.MAX_SAFE_INTEGER);
  }
  const imf = /^[A-Z][a-z]{2}, \d{2} [A-Z][a-z]{2} \d{4} \d{2}:\d{2}:\d{2} GMT$/;
  const obsolete = /^[A-Z][a-z]+, \d{2}-[A-Z][a-z]{2}-\d{2} \d{2}:\d{2}:\d{2} GMT$/;
  const asctime = /^[A-Z][a-z]{2} [A-Z][a-z]{2} ( \d|\d{2}) \d{2}:\d{2}:\d{2} \d{4}$/;
  if (!imf.test(text) && !obsolete.test(text) && !asctime.test(text)) return undefined;
  const timestamp = Date.parse(asctime.test(text) ? text + " GMT" : text);
  if (!Number.isFinite(timestamp)) return undefined;
  const date = new Date(timestamp);
  if (obsolete.test(text)) {
    const currentYear = new Date(now).getUTCFullYear();
    let year = Math.floor(currentYear / 100) * 100 + date.getUTCFullYear() % 100;
    if (year > currentYear + 50) year -= 100;
    date.setUTCFullYear(year);
  }
  return Math.max(0, date.getTime() - now);
}
