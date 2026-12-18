const pad = (value: number) => String(value).padStart(2, "0");

/** Local calendar day, as "dd/mm". */
export function shortDate(iso: string): string {
  const date = new Date(iso);
  return `${pad(date.getDate())}/${pad(date.getMonth() + 1)}`;
}

/** Local clock time, as "HH:MM". */
export function clockTime(iso: string): string {
  const date = new Date(iso);
  return `${pad(date.getHours())}:${pad(date.getMinutes())}`;
}
