// Inclusive start and exclusive end, explicitly in Vietnam time.
export const TET_START = "2026-12-29T00:00:00+07:00";
export const TET_END = "2027-02-16T00:00:00+07:00";

export function isTetSeason(now: Date = new Date()): boolean {
  const time = now.getTime();
  return time >= Date.parse(TET_START) && time < Date.parse(TET_END);
}
