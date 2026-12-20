const MONTHS = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
] as const;

const relativeTimeFormat = new Intl.RelativeTimeFormat("en", { numeric: "auto" });

export function formatDay(iso: string, now: Date = new Date()): string {
  const date = new Date(iso);
  const day = date.getDate();
  const month = MONTHS[date.getMonth()]!;
  const year = date.getFullYear();

  if (year === now.getFullYear()) {
    return `${day} ${month}`;
  }
  return `${day} ${month} ${year}`;
}

export function formatLastUsed(iso: string | null, now: Date = new Date()): string {
  if (iso === null) {
    return "Never";
  }

  const date = new Date(iso);
  const diffSeconds = Math.round((date.getTime() - now.getTime()) / 1000);
  const absSeconds = Math.abs(diffSeconds);

  if (absSeconds < 60) {
    return relativeTimeFormat.format(diffSeconds, "second");
  }

  const diffMinutes = Math.round(diffSeconds / 60);
  if (Math.abs(diffMinutes) < 60) {
    return relativeTimeFormat.format(diffMinutes, "minute");
  }

  const diffHours = Math.round(diffSeconds / 3600);
  if (Math.abs(diffHours) < 24) {
    return relativeTimeFormat.format(diffHours, "hour");
  }

  const diffDays = Math.round(diffSeconds / 86400);
  if (Math.abs(diffDays) < 30) {
    return relativeTimeFormat.format(diffDays, "day");
  }

  const diffMonths = Math.round(diffSeconds / (30 * 86400));
  if (Math.abs(diffMonths) < 12) {
    return relativeTimeFormat.format(diffMonths, "month");
  }

  const diffYears = Math.round(diffSeconds / (365 * 86400));
  return relativeTimeFormat.format(diffYears, "year");
}
