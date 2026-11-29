export const IST_TIMEZONE = "Asia/Kolkata";

/**
 * Returns the current hour (0-23) in Asia/Kolkata (IST) timezone.
 */
export function getIstHour(date: Date = new Date()): number {
  const formatter = new Intl.DateTimeFormat("en-US", {
    timeZone: IST_TIMEZONE,
    hour: "numeric",
    hour12: false,
  });
  const hourStr = formatter.formatToParts(date).find((p) => p.type === "hour")?.value ?? "0";
  const hour = Number(hourStr);
  // Some Intl implementations format midnight as 24 in hour12: false mode
  return hour === 24 ? 0 : hour;
}

/**
 * Maps an IST hour (0-23) to the appropriate greeting prefix:
 * - 05:00–11:59 -> Good morning
 * - 12:00–16:59 -> Good afternoon
 * - 17:00–20:59 -> Good evening
 * - 21:00–04:59 -> Good night
 */
export function getGreetingForIstHour(hour: number): string {
  if (hour >= 5 && hour < 12) return "Good morning";
  if (hour >= 12 && hour < 17) return "Good afternoon";
  if (hour >= 17 && hour < 21) return "Good evening";
  return "Good night";
}

/**
 * Builds the dynamic dashboard greeting using Asia/Kolkata time.
 */
export function getDashboardGreeting(facultyName?: string | null, date: Date = new Date()): string {
  const istHour = getIstHour(date);
  const greeting = getGreetingForIstHour(istHour);
  const name = facultyName?.trim() || "Faculty";
  return `${greeting}, ${name}`;
}
