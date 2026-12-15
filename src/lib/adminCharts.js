// Pure helpers for the admin overview charts and CSV exports.
// All inputs are real database rows (created_at timestamps); tests in
// adminCharts.test.js pin the bucketing rules.

export const RANGE_OPTIONS = [
  { days: 7, label: '7 days', bucket: 'day' },
  { days: 30, label: '30 days', bucket: 'day' },
  { days: 90, label: '90 days', bucket: 'week' },
];

function startOfDay(date) {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

function addDays(date, days) {
  const d = new Date(date);
  d.setDate(d.getDate() + days);
  return d;
}

/**
 * Buckets timestamps into calendar days (7/30d ranges) or 7-day weeks
 * (90d range) ending today. Returns [{label, count}] oldest → newest.
 * future timestamps are ignored; unparseable ones are skipped.
 */
export function bucketSeries(dates, days, bucket, now = new Date()) {
  const today = startOfDay(now);
  const start = addDays(today, -(days - 1));
  const buckets = [];

  if (bucket === 'week') {
    const weekCount = Math.ceil(days / 7);
    const firstWeekStart = addDays(today, -(weekCount * 7 - 1));
    for (let i = 0; i < weekCount; i += 1) {
      const bucketStart = addDays(firstWeekStart, i * 7);
      buckets.push({
        start: bucketStart,
        end: addDays(bucketStart, 7),
        label: bucketStart.toLocaleDateString([], { month: 'short', day: 'numeric' }),
        count: 0,
      });
    }
    for (const value of dates) {
      const d = new Date(value);
      if (Number.isNaN(d.getTime())) continue;
      const day = startOfDay(d);
      if (day < firstWeekStart || day > today) continue;
      const index = Math.floor((day - firstWeekStart) / (7 * 86400000));
      if (buckets[index]) buckets[index].count += 1;
    }
    return buckets.map(({ start: s, label, count }) => ({ label, count, start: s }));
  }

  for (let i = 0; i < days; i += 1) {
    const day = addDays(start, i);
    buckets.push({
      start: day,
      label: day.toLocaleDateString([], { month: 'short', day: 'numeric' }),
      count: 0,
    });
  }
  for (const value of dates) {
    const d = new Date(value);
    if (Number.isNaN(d.getTime())) continue;
    const day = startOfDay(d);
    if (day < start || day > today) continue;
    const index = Math.floor((day - start) / 86400000);
    if (buckets[index]) buckets[index].count += 1;
  }
  return buckets.map(({ start: s, label, count }) => ({ label, count, start: s }));
}

/**
 * Same bucketing as bucketSeries, but the input is pre-aggregated daily
 * counts from the admin_daily_stats RPC: rows are [{ day, count }] where
 * day is a YYYY-MM-DD date string. Rows outside the window are ignored;
 * missing days count as zero. Returns [{label, count}] oldest → newest.
 */
export function bucketDailyCounts(rows, days, bucket, now = new Date()) {
  const byDay = new Map();
  for (const row of rows || []) {
    const count = Number(row?.count) || 0;
    if (!row?.day || count <= 0) continue;
    const d = new Date(`${row.day}T00:00:00`);
    if (Number.isNaN(d.getTime())) continue;
    const key = startOfDay(d).getTime();
    byDay.set(key, (byDay.get(key) || 0) + count);
  }
  const countFor = (dayDate) => byDay.get(startOfDay(dayDate).getTime()) || 0;
  const today = startOfDay(now);

  if (bucket === 'week') {
    const weekCount = Math.ceil(days / 7);
    const firstWeekStart = addDays(today, -(weekCount * 7 - 1));
    const buckets = [];
    for (let i = 0; i < weekCount; i += 1) {
      const bucketStart = addDays(firstWeekStart, i * 7);
      buckets.push({
        start: bucketStart,
        label: bucketStart.toLocaleDateString([], { month: 'short', day: 'numeric' }),
        count: 0,
      });
    }
    for (const [time, count] of byDay) {
      const day = new Date(time);
      if (day < firstWeekStart || day > today) continue;
      const index = Math.floor((day - firstWeekStart) / (7 * 86400000));
      if (buckets[index]) buckets[index].count += count;
    }
    return buckets;
  }

  const start = addDays(today, -(days - 1));
  const buckets = [];
  for (let i = 0; i < days; i += 1) {
    const day = addDays(start, i);
    buckets.push({
      start: day,
      label: day.toLocaleDateString([], { month: 'short', day: 'numeric' }),
      count: countFor(day),
    });
  }
  return buckets;
}

export function csvCell(value) {
  const text = value === null || value === undefined ? '' : String(value);
  return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

/** rows: arrays of values; first row should be the header array. */
export function buildCsv(rows) {
  return rows.map(row => row.map(csvCell).join(',')).join('\n');
}

export function downloadCsv(filename, rows) {
  const blob = new Blob([buildCsv(rows)], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
}
