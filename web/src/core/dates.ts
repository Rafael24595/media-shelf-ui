// Dates as the data writes them (ADR-0063): a year (YYYY), a month (YYYY-MM) or a day
// (YYYY-MM-DD).

// isFuture tells whether a date begins after today (YYYY-MM-DD), to its own precision: this
// year or this month is not future, the next one is (ADR-0077). Empty is not.
export const isFuture = (date: string, today: string): boolean => date !== '' && date > today.slice(0, date.length);

// FUTURE_NOTE is what a date in the future is told.
export const FUTURE_NOTE = 'Not a day yet: it cannot be consumed in the future';
