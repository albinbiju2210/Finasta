export function isValidDateOnly(value: string): boolean {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);

  if (!match) {
    return false;
  }

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);

  const date = new Date(Date.UTC(year, month - 1, day));

  return (
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
  );
}

export function advanceDueDate(
  dueDate: string,
  frequency: string
): string | null {
  if (!isValidDateOnly(dueDate)) {
    throw new Error('Invalid commitment due date.');
  }

  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dueDate);
  if (!match) return null;

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);

  const date = new Date(Date.UTC(year, month - 1, day));

  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  ) {
    throw new Error('Invalid commitment due date.');
  }

  if (frequency === 'one_time') {
    return null;
  }

  if (frequency === 'weekly') {
    date.setUTCDate(date.getUTCDate() + 7);
    return date.toISOString().slice(0, 10);
  }

  const monthsToAdd: Record<string, number> = {
    monthly: 1,
    quarterly: 3,
    yearly: 12,
  };

  const months = monthsToAdd[frequency];

  if (!months) {
    throw new Error(`Unsupported commitment frequency: ${frequency}`);
  }

  const targetMonth = month - 1 + months;
  const targetYear = year + Math.floor(targetMonth / 12);
  const normalizedMonth = targetMonth % 12;

  const lastDay = new Date(
    Date.UTC(targetYear, normalizedMonth + 1, 0)
  ).getUTCDate();

  const nextDay = Math.min(day, lastDay);

  return [
    targetYear,
    String(normalizedMonth + 1).padStart(2, '0'),
    String(nextDay).padStart(2, '0'),
  ].join('-');
}

// Calendar days, not UTC instants, determine the loan and reporting period.
export function validateEmiDates(start: string, payment: string, currentDue: string | null, next?: string) {
  if (!isValidDateOnly(payment)) throw new Error('Enter a valid payment date.');
  if (payment < start) throw new Error('Payment date cannot be before the loan start date.');
  if (next && (!isValidDateOnly(next) || next < start || (currentDue && next <= currentDue))) {
    throw new Error('Next due date must follow the current due date and cannot precede the loan.');
  }
}
