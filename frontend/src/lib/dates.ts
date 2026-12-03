const fmt = new Intl.DateTimeFormat('he-IL', { month: 'short', day: 'numeric', timeZone: 'America/New_York' });

/** ET calendar date, in Hebrew, e.g. "29 באוק׳". */
export const etDate = (iso: string) => fmt.format(new Date(iso));
