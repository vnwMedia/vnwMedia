import { fail } from './security.mjs';

export function parseRankings(csv) {
  if (typeof csv !== 'string') fail(400, 'invalid_rankings_csv');
  const lines = csv.replace(/^\uFEFF/, '').trimEnd().split(/\r?\n/);
  if (lines.shift() !== 'Month,Snapshot date,Keyword,Position' || lines.length > 20000) {
    fail(400, 'invalid_rankings_csv');
  }

  const months = new Map();
  for (const line of lines) {
    if (!line.trim()) continue;
    const cells = [...(',' + line).matchAll(/,(?:"((?:[^"]|"")*)"|([^,"]*))(?=,|$)/g)];
    if (cells.length !== 4 || cells.map(cell => cell[0]).join('') !== ',' + line) {
      fail(400, 'invalid_rankings_csv');
    }
    const [month, date, keyword, position] = cells.map(cell =>
      (cell[1]?.replaceAll('""', '"') ?? cell[2]).trim()
    );
    if (!/^\d{4}-(?:0[1-9]|1[0-2])$/.test(month) ||
        !/^\d{4}-\d{2}-\d{2}$/.test(date) || date.slice(0, 7) !== month ||
        !Number.isFinite(Date.parse(date)) || new Date(date).toISOString().slice(0, 10) !== date ||
        !keyword || keyword.length > 240 || /[\x00-\x1f]/.test(keyword) ||
        (position && !/^[1-9]\d{0,3}(?: & [1-9]\d{0,3})*$/.test(position))) {
      fail(400, 'invalid_rankings_csv');
    }
    if (!months.has(month)) months.set(month, { month, date, rows: [], keys: new Set() });
    const snapshot = months.get(month);
    const key = keyword.toLowerCase().replace(/\s+/g, ' ');
    if (snapshot.date !== date || snapshot.keys.has(key) || snapshot.rows.length >= 250) {
      fail(400, 'invalid_rankings_csv');
    }
    snapshot.keys.add(key);
    snapshot.rows.push([keyword, position || null]);
  }
  if (!months.size || months.size > 240) fail(400, 'invalid_rankings_csv');
  return [...months.values()].map(({ month, date, rows }) => ({ month, date, rows }));
}
