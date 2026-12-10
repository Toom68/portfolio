// Whole calendar days from today in Brisbane until an ISO date (YYYY-MM-DD), never below 0.
export function daysUntil(isoDate: string, now = new Date()): number {
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Australia/Brisbane', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
  const diff = (Date.parse(`${isoDate}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86400000;
  return Math.max(0, Math.round(diff));
}
