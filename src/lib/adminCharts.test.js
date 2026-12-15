import { describe, expect, it } from 'vitest';
import { bucketDailyCounts, bucketSeries, buildCsv, csvCell } from './adminCharts';

const NOW = new Date(2026, 5, 15, 12); // Jun 15 2026 local

describe('bucketSeries daily', () => {
  it('produces one bucket per day for 7 days ending today', () => {
    const series = bucketSeries([
      '2026-06-15T08:00:00',
      '2026-06-15T10:00:00',
      '2026-06-09T23:00:00',
      '2026-06-08T08:00:00', // outside window
      'not-a-date',
    ], 7, 'day', NOW);
    expect(series).toHaveLength(7);
    expect(series[6].count).toBe(2); // today
    expect(series[0].count).toBe(1); // Jun 9
    expect(series.reduce((a, b) => a + b.count, 0)).toBe(3);
  });
});

describe('bucketSeries weekly', () => {
  it('groups 90 days into 13 weekly buckets', () => {
    const series = bucketSeries([
      '2026-06-15T08:00:00',
      '2026-05-20T08:00:00',
      '2026-03-01T08:00:00', // before window start (Mar 18ish)
    ], 90, 'week', NOW);
    expect(series).toHaveLength(13);
    expect(series[12].count).toBe(1);
    expect(series.reduce((a, b) => a + b.count, 0)).toBe(2);
  });
});

describe('bucketDailyCounts', () => {
  it('buckets pre-aggregated daily counts into the requested range', () => {
    const rows = [
      { day: '2026-06-15', count: 3 },
      { day: '2026-06-09', count: 2 },
      { day: '2026-06-08', count: 9 }, // outside the 7-day window
      { day: '2026-06-15', count: 1 }, // duplicate day sums
      { day: 'bad', count: 5 },
      { day: '2026-06-10', count: 0 },
    ];
    const daily = bucketDailyCounts(rows, 7, 'day', NOW);
    expect(daily).toHaveLength(7);
    expect(daily[6].count).toBe(4); // today
    expect(daily[0].count).toBe(2); // Jun 9
    expect(daily.reduce((a, b) => a + b.count, 0)).toBe(6);
    const weekly = bucketDailyCounts(rows, 90, 'week', NOW);
    expect(weekly).toHaveLength(13);
    expect(weekly.reduce((a, b) => a + b.count, 0)).toBe(15);
  });
});

describe('csv', () => {
  it('escapes commas quotes and newlines', () => {
    expect(csvCell('a,b')).toBe('"a,b"');
    expect(csvCell('say "hi"')).toBe('"say ""hi"""');
    expect(csvCell(null)).toBe('');
    expect(buildCsv([['a', 'b'], [1, 2]])).toBe('a,b\n1,2');
  });
});
