import { useState, useCallback, useMemo } from 'react';

// ─── CONSTANTS ───────────────────────────────────────────────────────────────
const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'];
const WFH_TARGET_PER_MONTH = 4; // configurable target WFH days per month

// ─── PARSER ──────────────────────────────────────────────────────────────────
function parseAttendanceData(text) {
  const lines = text
    .trim()
    .split('\n')
    .filter((l) => l.trim());
  if (lines.length < 2) return null;
  let dayRow = -1,
    dataStart = -1;
  for (let i = 0; i < Math.min(5, lines.length); i++) {
    const l = lines[i].toLowerCase();
    if (/monday|tuesday|\bmon\b|\btue\b/.test(l)) {
      dayRow = i;
      dataStart = i + 1;
      break;
    }
  }
  if (dataStart === -1) {
    dataStart = 0;
  }
  let dates =
    dayRow > 0
      ? lines[dayRow - 1].split('\t').map((d) => d.replace(/\n/g, ' ').trim())
      : [];
  let dayNames =
    dayRow >= 0
      ? lines[dayRow].split('\t').map((d) => d.replace(/\n/g, ' ').trim())
      : [];
  const numCols = Math.max(
    dayNames.length,
    lines[dataStart]?.split('\t').length || 0,
    20
  );
  const numWeeks = Math.floor(numCols / 5);
  const colMeta = [];
  for (let w = 0; w < numWeeks; w++)
    for (let d = 0; d < 5; d++)
      colMeta.push({
        idx: w * 5 + d,
        week: w,
        dayOfWeek: d,
        dayName: DAYS[d],
        date: dates[w * 5 + d] || '',
      });
  const dataRows = [];
  for (let i = dataStart; i < lines.length; i++) {
    const joined = lines[i].toLowerCase();
    if (joined.includes('total:') || joined.includes('wed-fri')) continue;
    const cells = lines[i].split('\t').map((c) => c.trim());
    while (cells.length < numCols) cells.push('');
    dataRows.push(cells.slice(0, numCols));
  }
  return { colMeta, numWeeks, dataRows, numCols };
}

// ─── STATS ───────────────────────────────────────────────────────────────────
function computeStats(row, colMeta, numWeeks) {
  let wfhMonTue = 0,
    leaveBoth = 0,
    leaveMon = 0,
    leaveTue = 0,
    yesWedFri = 0,
    totalDays = 0,
    presentDays = 0;
  for (let w = 0; w < numWeeks; w++) {
    const mon = (row[w * 5] || '').trim().toUpperCase();
    const tue = (row[w * 5 + 1] || '').trim().toUpperCase();
    if (mon === 'WFH') wfhMonTue++;
    if (tue === 'WFH') wfhMonTue++;
    const ml = mon === 'LEAVE',
      tl = tue === 'LEAVE';
    if (ml && tl) leaveBoth++;
    else if (ml) leaveMon++;
    else if (tl) leaveTue++;
    [mon, tue].forEach((v) => {
      if (v && v !== '') totalDays++;
      if (v === 'YES' || v === 'WFH') presentDays++;
    });
    for (let d = 2; d < 5; d++) {
      const v = (row[w * 5 + d] || '').trim().toUpperCase();
      if (v === 'YES') yesWedFri++;
      if (v && v !== '') totalDays++;
      if (v === 'YES') presentDays++;
    }
  }
  return {
    wfhMonTue,
    leaveBoth,
    leaveMon,
    leaveTue,
    yesWedFri,
    totalDays,
    presentDays,
  };
}

// ─── CSV DOWNLOAD ─────────────────────────────────────────────────────────────
function downloadCSV(filename, rows) {
  const csv = rows
    .map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(','))
    .join('\n');
  const blob = new Blob([csv], { type: 'text/csv' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  a.click();
}

function exportMonthly(monthData) {
  const { month, colMeta, numWeeks, dataRows } = monthData;
  const headers = [
    'Employee #',
    ...colMeta.map((c) => `${c.date || c.dayName} (${c.dayName})`),
    'WFH Mon+Tue',
    'Leave Both Mon&Tue',
    'Leave Mon Only',
    'Leave Tue Only',
    'Yes Wed-Fri',
    'WFH Target',
    'WFH Pending',
  ];
  const rows = [headers];
  dataRows.forEach((row, i) => {
    const s = computeStats(row, colMeta, numWeeks);
    const pending = Math.max(0, WFH_TARGET_PER_MONTH - s.wfhMonTue);
    rows.push([
      `Emp ${i + 1}`,
      ...row.slice(0, numWeeks * 5),
      s.wfhMonTue,
      s.leaveBoth,
      s.leaveMon,
      s.leaveTue,
      s.yesWedFri,
      WFH_TARGET_PER_MONTH,
      pending,
    ]);
  });
  downloadCSV(`${month}_Attendance.csv`, rows);
}

function exportCombined(months, wfhTarget) {
  const headers = [
    'Employee #',
    ...months.map((m) => m.month + ' WFH'),
    ...months.map((m) => m.month + ' LeaveBoth'),
    ...months.map((m) => m.month + ' LeaveMon'),
    ...months.map((m) => m.month + ' LeaveTue'),
    ...months.map((m) => m.month + ' YesWedFri'),
    'Total WFH',
    'Total LeaveBoth',
    'Total LeaveMon',
    'Total LeaveTue',
    'Total YesWedFri',
    `WFH Target (${months.length} months)`,
    'WFH Pending',
    'Coverage %',
  ];
  const maxRows = Math.max(...months.map((m) => m.dataRows.length));
  const rows = [headers];
  for (let ri = 0; ri < maxRows; ri++) {
    let totWfh = 0,
      totBoth = 0,
      totMon = 0,
      totTue = 0,
      totYes = 0;
    const monthStats = months.map((m) => {
      const row = m.dataRows[ri];
      if (!row)
        return {
          wfhMonTue: 0,
          leaveBoth: 0,
          leaveMon: 0,
          leaveTue: 0,
          yesWedFri: 0,
        };
      const s = computeStats(row, m.colMeta, m.numWeeks);
      totWfh += s.wfhMonTue;
      totBoth += s.leaveBoth;
      totMon += s.leaveMon;
      totTue += s.leaveTue;
      totYes += s.yesWedFri;
      return s;
    });
    const target = wfhTarget * months.length;
    const pending = Math.max(0, target - totWfh);
    const pct = target > 0 ? Math.round((totWfh / target) * 100) : 100;
    rows.push([
      `Emp ${ri + 1}`,
      ...monthStats.map((s) => s.wfhMonTue),
      ...monthStats.map((s) => s.leaveBoth),
      ...monthStats.map((s) => s.leaveMon),
      ...monthStats.map((s) => s.leaveTue),
      ...monthStats.map((s) => s.yesWedFri),
      totWfh,
      totBoth,
      totMon,
      totTue,
      totYes,
      target,
      pending,
      pct + '%',
    ]);
  }
  downloadCSV(
    `Combined_Attendance_${months.map((m) => m.month).join('_')}.csv`,
    rows
  );
}

// ─── STYLES ──────────────────────────────────────────────────────────────────
const VAL_STYLE = {
  YES: { bg: '#e8f8ef', color: '#166534', short: '✓' },
  WFH: { bg: '#dbeafe', color: '#1d4ed8', short: 'W' },
  LEAVE: { bg: '#fee2e2', color: '#b91c1c', short: 'L' },
  'WEEK-OFF': { bg: '#f1f5f9', color: '#64748b', short: '—' },
  'REPUBLIC DAY': { bg: '#fef3c7', color: '#92400e', short: 'H' },
  '': { bg: '#fafafa', color: '#cbd5e1', short: '·' },
};
const getVS = (v) =>
  VAL_STYLE[(v || '').trim().toUpperCase()] || {
    bg: '#f8fafc',
    color: '#94a3b8',
    short: v,
  };

const S = {
  btn: (bg = '#1d4ed8', color = '#fff') => ({
    padding: '7px 16px',
    background: bg,
    color,
    border: 'none',
    borderRadius: 8,
    fontWeight: 700,
    fontSize: 12,
    cursor: 'pointer',
    fontFamily: 'inherit',
    display: 'flex',
    alignItems: 'center',
    gap: 6,
    whiteSpace: 'nowrap',
  }),
  card: (bg, border) => ({
    background: bg,
    border: `1.5px solid ${border}`,
    borderRadius: 12,
    padding: '16px 20px',
    flex: 1,
    minWidth: 130,
  }),
  th: {
    padding: '5px 8px',
    border: '1px solid #e2e8f0',
    textAlign: 'center',
    fontWeight: 700,
    fontSize: 11,
    whiteSpace: 'nowrap',
  },
  td: {
    padding: '3px 7px',
    border: '1px solid #f1f5f9',
    textAlign: 'center',
    fontSize: 11,
    whiteSpace: 'nowrap',
  },
};

// ─── COMPONENTS ──────────────────────────────────────────────────────────────
function StatCard({ icon, label, value, sub, bg, border, valueColor }) {
  return (
    <div style={S.card(bg, border)}>
      <div style={{ fontSize: 20, marginBottom: 4 }}>{icon}</div>
      <div
        style={{
          fontSize: 24,
          fontWeight: 900,
          color: valueColor,
          letterSpacing: -1,
        }}
      >
        {value}
      </div>
      {sub && (
        <div
          style={{
            fontSize: 11,
            color: sub.color,
            fontWeight: 700,
            background: sub.bg,
            borderRadius: 6,
            padding: '1px 8px',
            display: 'inline-block',
            marginTop: 3,
          }}
        >
          {sub.text}
        </div>
      )}
      <div
        style={{
          fontSize: 11,
          color: '#64748b',
          fontWeight: 600,
          marginTop: 4,
        }}
      >
        {label}
      </div>
    </div>
  );
}

function PendingBadge({ pending, target }) {
  if (pending === 0)
    return (
      <span
        style={{
          background: '#dcfce7',
          color: '#166534',
          fontWeight: 800,
          fontSize: 11,
          padding: '2px 8px',
          borderRadius: 20,
        }}
      >
        ✓ Done
      </span>
    );
  const pct = Math.round(((target - pending) / target) * 100);
  return (
    <span
      style={{
        background: '#fee2e2',
        color: '#b91c1c',
        fontWeight: 800,
        fontSize: 11,
        padding: '2px 8px',
        borderRadius: 20,
      }}
    >
      ⚠ {pending} pending ({pct}%)
    </span>
  );
}

function ProgressBar({ value, max, color }) {
  const pct = max > 0 ? Math.min(100, Math.round((value / max) * 100)) : 0;
  return (
    <div
      style={{
        background: '#e2e8f0',
        borderRadius: 99,
        height: 6,
        width: '100%',
        overflow: 'hidden',
      }}
    >
      <div
        style={{
          width: `${pct}%`,
          height: '100%',
          background: color,
          borderRadius: 99,
          transition: 'width 0.4s',
        }}
      />
    </div>
  );
}

function MonthInput({ onAdd }) {
  const [month, setMonth] = useState('');
  const [text, setText] = useState('');
  const [err, setErr] = useState('');
  const handle = () => {
    if (!month.trim()) {
      setErr('Enter month name (e.g. Feb 2026)');
      return;
    }
    if (!text.trim()) {
      setErr('Paste attendance data');
      return;
    }
    const p = parseAttendanceData(text);
    if (!p || p.dataRows.length === 0) {
      setErr(
        'Could not parse data — paste including header rows (dates + day names)'
      );
      return;
    }
    onAdd({ month: month.trim(), ...p });
    setMonth('');
    setText('');
    setErr('');
  };
  return (
    <div
      style={{
        background: '#fff',
        border: '1.5px solid #e2e8f0',
        borderRadius: 14,
        padding: '20px 24px',
        marginBottom: 24,
        boxShadow: '0 1px 6px #0001',
      }}
    >
      <div
        style={{
          fontWeight: 800,
          fontSize: 14,
          color: '#0f172a',
          marginBottom: 14,
          display: 'flex',
          alignItems: 'center',
          gap: 8,
        }}
      >
        <span
          style={{
            background: 'linear-gradient(135deg,#1d4ed8,#0891b2)',
            borderRadius: 8,
            width: 28,
            height: 28,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            color: '#fff',
            fontSize: 16,
          }}
        >
          +
        </span>
        Add Month Data
      </div>
      <div
        style={{ display: 'flex', gap: 10, marginBottom: 10, flexWrap: 'wrap' }}
      >
        <input
          placeholder="Month (e.g. Feb 2026)"
          value={month}
          onChange={(e) => {
            setMonth(e.target.value);
            setErr('');
          }}
          style={{
            flex: '0 0 180px',
            padding: '8px 12px',
            border: '1.5px solid #cbd5e1',
            borderRadius: 8,
            fontSize: 13,
            fontFamily: 'inherit',
            outline: 'none',
          }}
        />
        <button onClick={handle} style={S.btn()}>
          Add Month ▶
        </button>
      </div>
      <textarea
        placeholder={
          'Paste tab-separated data including 2 header rows:\nRow 1: dates (05-Jan, 06-Jan…)\nRow 2: day names (Monday, Tuesday…)\nRow 3+: employee data (Yes / WFH / Leave…)'
        }
        value={text}
        onChange={(e) => {
          setText(e.target.value);
          setErr('');
        }}
        style={{
          width: '100%',
          height: 100,
          padding: '10px 12px',
          border: '1.5px solid #cbd5e1',
          borderRadius: 8,
          fontSize: 11,
          fontFamily: 'monospace',
          resize: 'vertical',
          outline: 'none',
          boxSizing: 'border-box',
          color: '#334155',
        }}
      />
      {err && (
        <div style={{ color: '#dc2626', fontSize: 12, marginTop: 6 }}>
          ⚠ {err}
        </div>
      )}
      <div style={{ fontSize: 11, color: '#94a3b8', marginTop: 6 }}>
        Copy from Excel including header rows → paste here
      </div>
    </div>
  );
}

function MonthTable({ monthData, wfhTarget }) {
  const { colMeta, numWeeks, dataRows } = monthData;
  const wkColors = [
    '#1d4ed8',
    '#0891b2',
    '#7c3aed',
    '#b45309',
    '#065f46',
    '#9f1239',
  ];
  return (
    <div style={{ overflowX: 'auto' }}>
      <table
        style={{ borderCollapse: 'collapse', fontSize: 11, minWidth: '100%' }}
      >
        <thead>
          <tr>
            <th
              style={{
                ...S.th,
                background: '#1e293b',
                color: '#fff',
                width: 30,
              }}
              rowSpan={2}
            >
              #
            </th>
            {Array.from({ length: numWeeks }, (_, w) => (
              <th
                key={w}
                colSpan={5}
                style={{ ...S.th, background: wkColors[w % 6], color: '#fff' }}
              >
                Week {w + 1}
              </th>
            ))}
            {[
              'WFH\nMon+Tue',
              'Leave\nBoth',
              'Leave\nMon',
              'Leave\nTue',
              'Yes\nWed-Fri',
              `Target\n(${wfhTarget})`,
              `Pending\nWFH`,
              'Coverage\n%',
            ].map((h, i) => (
              <th
                key={i}
                style={{
                  ...S.th,
                  background: [
                    '#1e40af',
                    '#991b1b',
                    '#7f1d1d',
                    '#581c87',
                    '#14532d',
                    '#374151',
                    '#7c2d12',
                    '#064e3b',
                  ][i],
                  color: '#fff',
                  whiteSpace: 'pre',
                }}
              >
                {h}
              </th>
            ))}
          </tr>
          <tr>
            {colMeta.map((cm, i) => {
              const mt = cm.dayOfWeek < 2;
              return (
                <th
                  key={i}
                  style={{
                    ...S.th,
                    background: mt ? '#fee2e2' : '#e8f8ef',
                    color: mt ? '#b91c1c' : '#166534',
                    borderBottom: `2px solid ${mt ? '#fca5a5' : '#86efac'}`,
                  }}
                >
                  {cm.date && (
                    <div
                      style={{ fontSize: 9, color: '#94a3b8', fontWeight: 400 }}
                    >
                      {cm.date}
                    </div>
                  )}
                  {cm.dayName}
                </th>
              );
            })}
            {Array(8)
              .fill(0)
              .map((_, i) => (
                <th key={'s' + i} style={{ ...S.th, background: '#f8fafc' }} />
              ))}
          </tr>
        </thead>
        <tbody>
          {dataRows.map((row, ri) => {
            const s = computeStats(row, colMeta, numWeeks);
            const pending = Math.max(0, wfhTarget - s.wfhMonTue);
            const pct =
              wfhTarget > 0
                ? Math.min(100, Math.round((s.wfhMonTue / wfhTarget) * 100))
                : 100;
            return (
              <tr
                key={ri}
                style={{ background: ri % 2 === 0 ? '#fff' : '#f8fafc' }}
              >
                <td
                  style={{
                    ...S.td,
                    color: '#94a3b8',
                    background: '#f1f5f9',
                    fontWeight: 700,
                  }}
                >
                  {ri + 1}
                </td>
                {row.slice(0, numWeeks * 5).map((val, ci) => {
                  const vs = getVS(val);
                  const mt = colMeta[ci]?.dayOfWeek < 2;
                  return (
                    <td
                      key={ci}
                      style={{
                        ...S.td,
                        background: vs.bg,
                        color: vs.color,
                        fontWeight:
                          val.toUpperCase() === 'WFH' ||
                          val.toUpperCase() === 'LEAVE'
                            ? 700
                            : 400,
                        borderLeft:
                          mt && colMeta[ci]?.dayOfWeek === 0
                            ? '2px solid #e2e8f0'
                            : undefined,
                      }}
                    >
                      {vs.short || val || '·'}
                    </td>
                  );
                })}
                <td
                  style={{
                    ...S.td,
                    background: '#dbeafe',
                    color: '#1d4ed8',
                    fontWeight: 800,
                  }}
                >
                  {s.wfhMonTue}
                </td>
                <td
                  style={{
                    ...S.td,
                    background: '#fee2e2',
                    color: '#b91c1c',
                    fontWeight: 700,
                  }}
                >
                  {s.leaveBoth}
                </td>
                <td
                  style={{
                    ...S.td,
                    background: '#fef2f2',
                    color: '#dc2626',
                    fontWeight: 700,
                  }}
                >
                  {s.leaveMon}
                </td>
                <td
                  style={{
                    ...S.td,
                    background: '#f5f3ff',
                    color: '#7c3aed',
                    fontWeight: 700,
                  }}
                >
                  {s.leaveTue}
                </td>
                <td
                  style={{
                    ...S.td,
                    background: '#ecfdf5',
                    color: '#059669',
                    fontWeight: 700,
                  }}
                >
                  {s.yesWedFri}
                </td>
                <td style={{ ...S.td, color: '#374151', fontWeight: 600 }}>
                  {wfhTarget}
                </td>
                <td
                  style={{
                    ...S.td,
                    background: pending === 0 ? '#dcfce7' : '#fee2e2',
                    color: pending === 0 ? '#166534' : '#b91c1c',
                    fontWeight: 800,
                  }}
                >
                  {pending === 0 ? '✓' : pending}
                </td>
                <td style={{ ...S.td, minWidth: 80 }}>
                  <div
                    style={{ display: 'flex', alignItems: 'center', gap: 4 }}
                  >
                    <ProgressBar
                      value={s.wfhMonTue}
                      max={wfhTarget}
                      color={
                        pct >= 100
                          ? '#16a34a'
                          : pct >= 50
                          ? '#f59e0b'
                          : '#dc2626'
                      }
                    />
                    <span
                      style={{
                        fontSize: 10,
                        fontWeight: 700,
                        color:
                          pct >= 100
                            ? '#16a34a'
                            : pct >= 50
                            ? '#d97706'
                            : '#dc2626',
                        minWidth: 28,
                      }}
                    >
                      {pct}%
                    </span>
                  </div>
                </td>
              </tr>
            );
          })}
          {/* Totals row */}
          <tr style={{ background: '#1e293b' }}>
            <td style={{ ...S.td, color: '#fff', fontWeight: 800 }}>∑</td>
            {Array.from({ length: numWeeks * 5 }, (_, ci) => {
              const wfh = dataRows.filter(
                (r) => (r[ci] || '').toUpperCase() === 'WFH'
              ).length;
              const leave = dataRows.filter(
                (r) => (r[ci] || '').toUpperCase() === 'LEAVE'
              ).length;
              const yes = dataRows.filter(
                (r) => (r[ci] || '').toUpperCase() === 'YES'
              ).length;
              return (
                <td
                  key={ci}
                  style={{ ...S.td, background: 'transparent', fontSize: 9 }}
                >
                  {wfh > 0 && <div style={{ color: '#93c5fd' }}>W:{wfh}</div>}
                  {leave > 0 && (
                    <div style={{ color: '#fca5a5' }}>L:{leave}</div>
                  )}
                  {yes > 0 && <div style={{ color: '#86efac' }}>Y:{yes}</div>}
                </td>
              );
            })}
            {[
              {
                fn: (r) => computeStats(r, colMeta, numWeeks).wfhMonTue,
                c: '#93c5fd',
              },
              {
                fn: (r) => computeStats(r, colMeta, numWeeks).leaveBoth,
                c: '#fca5a5',
              },
              {
                fn: (r) => computeStats(r, colMeta, numWeeks).leaveMon,
                c: '#f87171',
              },
              {
                fn: (r) => computeStats(r, colMeta, numWeeks).leaveTue,
                c: '#c4b5fd',
              },
              {
                fn: (r) => computeStats(r, colMeta, numWeeks).yesWedFri,
                c: '#6ee7b7',
              },
              { fn: () => wfhTarget, c: '#94a3b8' },
              {
                fn: (r) => {
                  const s = computeStats(r, colMeta, numWeeks);
                  return Math.max(0, wfhTarget - s.wfhMonTue);
                },
                c: '#fda4af',
              },
              { fn: () => '', c: '#fff' },
            ].map(({ fn, c }, i) => (
              <td
                key={'st' + i}
                style={{
                  ...S.td,
                  color: c,
                  fontWeight: 800,
                  fontSize: 12,
                  background: 'transparent',
                }}
              >
                {i < 5
                  ? dataRows.reduce((a, r) => a + fn(r), 0)
                  : i === 5
                  ? wfhTarget * dataRows.length
                  : i === 6
                  ? dataRows.reduce((a, r) => a + fn(r), 0)
                  : ''}
              </td>
            ))}
          </tr>
        </tbody>
      </table>
    </div>
  );
}

function CombinedView({ months, wfhTarget }) {
  const [empFilter, setEmpFilter] = useState('');
  const maxRows = Math.max(...months.map((m) => m.dataRows.length), 0);

  const combined = useMemo(
    () =>
      Array.from({ length: maxRows }, (_, ri) => {
        let totWfh = 0,
          totBoth = 0,
          totMon = 0,
          totTue = 0,
          totYes = 0;
        const byMonth = months.map((m) => {
          const row = m.dataRows[ri];
          if (!row) return null;
          const s = computeStats(row, m.colMeta, m.numWeeks);
          totWfh += s.wfhMonTue;
          totBoth += s.leaveBoth;
          totMon += s.leaveMon;
          totTue += s.leaveTue;
          totYes += s.yesWedFri;
          return s;
        });
        const target = wfhTarget * months.length;
        const pending = Math.max(0, target - totWfh);
        const pct =
          target > 0 ? Math.min(100, Math.round((totWfh / target) * 100)) : 100;
        return {
          ri,
          totWfh,
          totBoth,
          totMon,
          totTue,
          totYes,
          target,
          pending,
          pct,
          byMonth,
        };
      }),
    [months, maxRows, wfhTarget]
  );

  const grandTotals = useMemo(
    () =>
      combined.reduce(
        (a, c) => ({
          wfh: a.wfh + c.totWfh,
          both: a.both + c.totBoth,
          mon: a.mon + c.totMon,
          tue: a.tue + c.totTue,
          yes: a.yes + c.totYes,
          pending: a.pending + c.pending,
        }),
        { wfh: 0, both: 0, mon: 0, tue: 0, yes: 0, pending: 0 }
      ),
    [combined]
  );

  const pendingCount = combined.filter((c) => c.pending > 0).length;
  const doneCount = combined.filter((c) => c.pending === 0).length;
  const totalTarget = wfhTarget * months.length * maxRows;
  const overallPct =
    totalTarget > 0
      ? Math.min(100, Math.round((grandTotals.wfh / totalTarget) * 100))
      : 0;

  const filtered = empFilter
    ? combined.filter((c) => `${c.ri + 1}`.includes(empFilter))
    : combined;

  return (
    <div>
      {/* Grand stat cards */}
      <div
        style={{ display: 'flex', gap: 12, marginBottom: 20, flexWrap: 'wrap' }}
      >
        <StatCard
          icon="🏠"
          label="Total WFH (Mon+Tue)"
          value={grandTotals.wfh}
          valueColor="#1d4ed8"
          bg="#eff6ff"
          border="#bfdbfe"
        />
        <StatCard
          icon="📅"
          label="Leave Both Mon & Tue"
          value={grandTotals.both}
          valueColor="#b91c1c"
          bg="#fef2f2"
          border="#fecaca"
        />
        <StatCard
          icon="📌"
          label="Leave Mon Only"
          value={grandTotals.mon}
          valueColor="#dc2626"
          bg="#fef2f2"
          border="#fecaca"
        />
        <StatCard
          icon="📎"
          label="Leave Tue Only"
          value={grandTotals.tue}
          valueColor="#7c3aed"
          bg="#f5f3ff"
          border="#ddd6fe"
        />
        <StatCard
          icon="🏢"
          label="Office Days (Wed–Fri)"
          value={grandTotals.yes}
          valueColor="#059669"
          bg="#ecfdf5"
          border="#a7f3d0"
        />
        <StatCard
          icon="⚠️"
          label="WFH Pending (employees)"
          value={grandTotals.pending}
          valueColor="#b45309"
          bg="#fffbeb"
          border="#fde68a"
          sub={{
            text: `${pendingCount} not met • ${doneCount} complete`,
            color: '#92400e',
            bg: '#fef3c7',
          }}
        />
        <StatCard
          icon="📊"
          label="Overall Coverage"
          value={`${overallPct}%`}
          valueColor={
            overallPct >= 100
              ? '#059669'
              : overallPct >= 70
              ? '#d97706'
              : '#dc2626'
          }
          bg="#f8fafc"
          border="#e2e8f0"
          sub={{
            text: `${grandTotals.wfh} of ${totalTarget} target days`,
            color: '#475569',
            bg: '#f1f5f9',
          }}
        />
      </div>

      {/* Month breakdown */}
      <div
        style={{
          background: '#fff',
          border: '1px solid #e2e8f0',
          borderRadius: 12,
          padding: '16px 20px',
          marginBottom: 20,
        }}
      >
        <div
          style={{
            fontWeight: 700,
            fontSize: 13,
            color: '#374151',
            marginBottom: 12,
          }}
        >
          Month-by-Month Breakdown
        </div>
        <div style={{ overflowX: 'auto' }}>
          <table
            style={{ borderCollapse: 'collapse', width: '100%', fontSize: 12 }}
          >
            <thead>
              <tr style={{ background: '#1e293b' }}>
                {[
                  'Month',
                  'Employees',
                  'WFH Mon+Tue',
                  'Leave Both',
                  'Leave Mon',
                  'Leave Tue',
                  'Yes Wed-Fri',
                  'Target',
                  'Pending',
                  'Coverage',
                ].map((h, i) => (
                  <th
                    key={i}
                    style={{
                      ...S.th,
                      color: '#f1f5f9',
                      background: 'transparent',
                      padding: '8px 12px',
                    }}
                  >
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {months.map((m, i) => {
                let wfh = 0,
                  both = 0,
                  mon = 0,
                  tue = 0,
                  yes = 0;
                m.dataRows.forEach((r) => {
                  const s = computeStats(r, m.colMeta, m.numWeeks);
                  wfh += s.wfhMonTue;
                  both += s.leaveBoth;
                  mon += s.leaveMon;
                  tue += s.leaveTue;
                  yes += s.yesWedFri;
                });
                const target = wfhTarget * m.dataRows.length;
                const pending = Math.max(0, target - wfh);
                const pct =
                  target > 0
                    ? Math.min(100, Math.round((wfh / target) * 100))
                    : 100;
                return (
                  <tr
                    key={i}
                    style={{ background: i % 2 === 0 ? '#fff' : '#f8fafc' }}
                  >
                    <td
                      style={{
                        ...S.td,
                        fontWeight: 700,
                        color: '#1d4ed8',
                        padding: '8px 12px',
                      }}
                    >
                      {m.month}
                    </td>
                    <td style={{ ...S.td, padding: '8px 12px' }}>
                      {m.dataRows.length}
                    </td>
                    <td style={{ ...S.td, color: '#1d4ed8', fontWeight: 700 }}>
                      {wfh}
                    </td>
                    <td style={{ ...S.td, color: '#b91c1c', fontWeight: 700 }}>
                      {both}
                    </td>
                    <td style={{ ...S.td, color: '#dc2626', fontWeight: 700 }}>
                      {mon}
                    </td>
                    <td style={{ ...S.td, color: '#7c3aed', fontWeight: 700 }}>
                      {tue}
                    </td>
                    <td style={{ ...S.td, color: '#059669', fontWeight: 700 }}>
                      {yes}
                    </td>
                    <td style={{ ...S.td, color: '#374151' }}>{target}</td>
                    <td
                      style={{
                        ...S.td,
                        background: pending === 0 ? '#dcfce7' : '#fee2e2',
                        color: pending === 0 ? '#166534' : '#b91c1c',
                        fontWeight: 800,
                      }}
                    >
                      {pending === 0 ? '✓ Met' : pending}
                    </td>
                    <td style={{ ...S.td, minWidth: 100 }}>
                      <div
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: 6,
                        }}
                      >
                        <ProgressBar
                          value={wfh}
                          max={target}
                          color={
                            pct >= 100
                              ? '#16a34a'
                              : pct >= 50
                              ? '#f59e0b'
                              : '#dc2626'
                          }
                        />
                        <span
                          style={{
                            fontSize: 11,
                            fontWeight: 700,
                            minWidth: 32,
                            color:
                              pct >= 100
                                ? '#16a34a'
                                : pct >= 50
                                ? '#d97706'
                                : '#dc2626',
                          }}
                        >
                          {pct}%
                        </span>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Per-employee combined */}
      <div
        style={{
          background: '#fff',
          border: '1px solid #e2e8f0',
          borderRadius: 12,
          padding: '16px 20px',
        }}
      >
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            marginBottom: 12,
            flexWrap: 'wrap',
            gap: 8,
          }}
        >
          <div style={{ fontWeight: 700, fontSize: 13, color: '#374151' }}>
            Per-Employee Combined ({maxRows} employees)
          </div>
          <input
            placeholder="🔍 Filter by row #"
            value={empFilter}
            onChange={(e) => setEmpFilter(e.target.value)}
            style={{
              padding: '5px 10px',
              border: '1.5px solid #cbd5e1',
              borderRadius: 8,
              fontSize: 12,
              fontFamily: 'inherit',
              outline: 'none',
              width: 150,
            }}
          />
        </div>
        <div style={{ overflowX: 'auto', maxHeight: 380, overflowY: 'auto' }}>
          <table
            style={{ borderCollapse: 'collapse', fontSize: 11, width: '100%' }}
          >
            <thead style={{ position: 'sticky', top: 0, zIndex: 1 }}>
              <tr style={{ background: '#1e293b' }}>
                <th
                  style={{
                    ...S.th,
                    color: '#f1f5f9',
                    background: '#1e293b',
                    padding: '6px 10px',
                  }}
                >
                  #
                </th>
                {months.map((m) => (
                  <th
                    key={m.month}
                    style={{ ...S.th, color: '#93c5fd', background: '#1e293b' }}
                  >
                    {m.month}
                    <br />
                    WFH
                  </th>
                ))}
                <th
                  style={{ ...S.th, color: '#6ee7b7', background: '#1e293b' }}
                >
                  Total
                  <br />
                  WFH
                </th>
                <th
                  style={{ ...S.th, color: '#fca5a5', background: '#1e293b' }}
                >
                  Leave
                  <br />
                  Both
                </th>
                <th
                  style={{ ...S.th, color: '#fda4af', background: '#1e293b' }}
                >
                  Leave
                  <br />
                  Mon
                </th>
                <th
                  style={{ ...S.th, color: '#c4b5fd', background: '#1e293b' }}
                >
                  Leave
                  <br />
                  Tue
                </th>
                <th
                  style={{ ...S.th, color: '#86efac', background: '#1e293b' }}
                >
                  Yes
                  <br />
                  W-F
                </th>
                <th
                  style={{ ...S.th, color: '#fde68a', background: '#1e293b' }}
                >
                  Target
                </th>
                <th
                  style={{ ...S.th, color: '#fda4af', background: '#1e293b' }}
                >
                  Pending
                </th>
                <th
                  style={{
                    ...S.th,
                    color: '#a5f3fc',
                    background: '#1e293b',
                    minWidth: 90,
                  }}
                >
                  Coverage
                </th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((c) => (
                <tr
                  key={c.ri}
                  style={{ background: c.ri % 2 === 0 ? '#fff' : '#f8fafc' }}
                >
                  <td
                    style={{
                      ...S.td,
                      fontWeight: 700,
                      color: '#64748b',
                      background: '#f1f5f9',
                    }}
                  >
                    {c.ri + 1}
                  </td>
                  {c.byMonth.map((s, mi) => (
                    <td
                      key={mi}
                      style={{
                        ...S.td,
                        color: '#1d4ed8',
                        fontWeight: 700,
                        background: '#eff6ff',
                      }}
                    >
                      {s ? s.wfhMonTue : '—'}
                    </td>
                  ))}
                  <td
                    style={{
                      ...S.td,
                      color: '#1d4ed8',
                      fontWeight: 800,
                      background: '#dbeafe',
                    }}
                  >
                    {c.totWfh}
                  </td>
                  <td style={{ ...S.td, color: '#b91c1c', fontWeight: 700 }}>
                    {c.totBoth}
                  </td>
                  <td style={{ ...S.td, color: '#dc2626', fontWeight: 700 }}>
                    {c.totMon}
                  </td>
                  <td style={{ ...S.td, color: '#7c3aed', fontWeight: 700 }}>
                    {c.totTue}
                  </td>
                  <td style={{ ...S.td, color: '#059669', fontWeight: 700 }}>
                    {c.totYes}
                  </td>
                  <td style={{ ...S.td, color: '#374151' }}>{c.target}</td>
                  <td
                    style={{
                      ...S.td,
                      background: c.pending === 0 ? '#dcfce7' : '#fee2e2',
                      color: c.pending === 0 ? '#166534' : '#b91c1c',
                      fontWeight: 800,
                    }}
                  >
                    {c.pending === 0 ? '✓' : c.pending}
                  </td>
                  <td style={{ ...S.td }}>
                    <div
                      style={{ display: 'flex', alignItems: 'center', gap: 5 }}
                    >
                      <ProgressBar
                        value={c.totWfh}
                        max={c.target}
                        color={
                          c.pct >= 100
                            ? '#16a34a'
                            : c.pct >= 50
                            ? '#f59e0b'
                            : '#dc2626'
                        }
                      />
                      <span
                        style={{
                          fontSize: 10,
                          fontWeight: 700,
                          minWidth: 28,
                          color:
                            c.pct >= 100
                              ? '#16a34a'
                              : c.pct >= 50
                              ? '#d97706'
                              : '#dc2626',
                        }}
                      >
                        {c.pct}%
                      </span>
                    </div>
                  </td>
                </tr>
              ))}
              <tr style={{ background: '#1e293b' }}>
                <td
                  style={{
                    ...S.td,
                    color: '#fff',
                    fontWeight: 800,
                    background: 'transparent',
                  }}
                >
                  ∑
                </td>
                {months.map((_, mi) => {
                  const tot = combined.reduce(
                    (a, c) => a + (c.byMonth[mi] ? c.byMonth[mi].wfhMonTue : 0),
                    0
                  );
                  return (
                    <td
                      key={mi}
                      style={{
                        ...S.td,
                        color: '#93c5fd',
                        fontWeight: 800,
                        background: 'transparent',
                      }}
                    >
                      {tot}
                    </td>
                  );
                })}
                <td
                  style={{
                    ...S.td,
                    color: '#6ee7b7',
                    fontWeight: 800,
                    background: 'transparent',
                  }}
                >
                  {grandTotals.wfh}
                </td>
                <td
                  style={{
                    ...S.td,
                    color: '#fca5a5',
                    fontWeight: 800,
                    background: 'transparent',
                  }}
                >
                  {grandTotals.both}
                </td>
                <td
                  style={{
                    ...S.td,
                    color: '#fda4af',
                    fontWeight: 800,
                    background: 'transparent',
                  }}
                >
                  {grandTotals.mon}
                </td>
                <td
                  style={{
                    ...S.td,
                    color: '#c4b5fd',
                    fontWeight: 800,
                    background: 'transparent',
                  }}
                >
                  {grandTotals.tue}
                </td>
                <td
                  style={{
                    ...S.td,
                    color: '#86efac',
                    fontWeight: 800,
                    background: 'transparent',
                  }}
                >
                  {grandTotals.yes}
                </td>
                <td
                  style={{
                    ...S.td,
                    color: '#fde68a',
                    fontWeight: 800,
                    background: 'transparent',
                  }}
                >
                  {wfhTarget * months.length * maxRows}
                </td>
                <td
                  style={{
                    ...S.td,
                    color: '#fda4af',
                    fontWeight: 800,
                    background: 'transparent',
                  }}
                >
                  {grandTotals.pending}
                </td>
                <td
                  style={{
                    ...S.td,
                    color: '#a5f3fc',
                    fontWeight: 800,
                    background: 'transparent',
                  }}
                >
                  {overallPct}%
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

// ─── PRELOADED JAN DATA ───────────────────────────────────────────────────────
const JAN_RAW = `05-Jan\t06-Jan\t07-Jan\t08-Jan\t09-Jan\t12-Jan\t13-Jan\t14-Jan\t15-Jan\t16-Jan\t19-Jan\t20-Jan\t21-Jan\t22-Jan\t23-Jan\t26-Jan\t27-Jan\t28-Jan\t29-Jan\t30-Jan
Monday\tTuesday\tWednesday\tThursday\tFriday\tMonday\tTuesday\tWednesday\tThursday\tFriday\tMonday\tTuesday\tWednesday\tThursday\tFriday\tMonday\tTuesday\tWednesday\tThursday\tFriday
Yes\tYes\t\t\t\tYes\tYes\t\t\t\tYes\tYes\t\t\t\tRepublic Day\tYes\t\t\t
Yes\tYes\t\t\t\tYes\tYes\t\t\t\tYes\tYes\t\t\t\tRepublic Day\tWFH\t\t\t
Yes\tYes\t\t\t\tYes\tYes\t\t\t\tYes\tYes\t\t\t\tRepublic Day\tYes\t\t\t
Yes\tLeave\t\t\tYes\tYes\tLeave\t\t\t\tYes\tYes\t\t\t\tRepublic Day\tYes\t\t\t
Yes\tLeave\t\t\t\tWFH\tWFH\t\t\t\tYes\tYes\t\t\t\tRepublic Day\tYes\tYes\t\t
Yes\tLeave\t\t\t\tWFH\tWFH\t\t\t\tWFH\tWFH\t\t\t\tRepublic Day\tYes\t\t\t
Yes\tYes\t\t\t\tYes\tYes\t\t\t\tYes\tLeave\t\t\t\tRepublic Day\tYes\t\t\t
Leave\tYes\t\t\t\tYes\tYes\t\t\t\tLeave\tLeave\t\t\t\tRepublic Day\tYes\t\t\t
Yes\tYes\t\t\t\tWFH\tWFH\t\t\t\tYes\tYes\tYes\t\t\tRepublic Day\tYes\t\t\t
Yes\tYes\t\t\t\tYes\tYes\t\t\t\tYes\tYes\t\t\t\tRepublic Day\tWFH\t\t\t
Yes\tYes\t\t\t\tYes\tLeave\t\t\t\tYes\tYes\t\t\t\tRepublic Day\tYes\t\t\t
Yes\tYes\t\t\t\tYes\tYes\t\t\t\tYes\tYes\t\t\t\tRepublic Day\tYes\t\t\t
Yes\tYes\t\t\t\tYes\tYes\t\t\t\tYes\tYes\t\t\t\tRepublic Day\tYes\t\t\t
Yes\tYes\t\t\t\tYes\tYes\t\t\t\tYes\tYes\t\t\t\tRepublic Day\tYes\t\t\t
Leave\tLeave\t\t\t\tYes\tYes\t\t\tYes\tYes\tYes\t\t\t\tRepublic Day\tYes\t\t\t
Yes\tYes\t\t\t\tLeave\tYes\tYes\t\tYes\tYes\tYes\t\t\t\tRepublic Day\tYes\t\t\t
Yes\tYes\t\t\t\tYes\tYes\t\t\t\tYes\tYes\t\t\t\tRepublic Day\tYes\t\t\t
Leave\tLeave\t\t\t\tYes\tYes\t\t\t\tYes\tYes\t\t\t\tRepublic Day\tYes\t\t\t
Yes\tYes\t\t\t\tYes\tYes\t\t\t\tYes\tYes\t\t\t\tRepublic Day\tYes\t\t\t
Week-off\tYes\t\t\t\tWeek-off\tYes\t\t\t\tWeek-off\tYes\t\t\t\tRepublic Day\tYes\t\t\t
Yes\tYes\t\t\t\tYes\tYes\t\t\t\tYes\tYes\t\t\t\tRepublic Day\tLeave\t\t\t
Yes\tYes\t\t\t\tYes\tYes\t\t\t\tLeave\tWFH\t\t\t\tRepublic Day\tYes\t\t\t
Yes\tYes\t\t\t\tYes\tYes\t\t\t\tYes\tYes\t\t\t\tRepublic Day\tYes\t\t\t
Yes\tYes\t\t\t\tYes\tYes\t\t\t\tYes\tYes\t\t\t\tRepublic Day\tYes\t\t\t
Yes\tYes\t\t\t\tYes\tYes\t\t\t\tYes\tYes\t\t\t\tRepublic Day\tYes\t\t\t
Week-off\tYes\t\t\t\tWeek-off\tYes\t\t\t\tWeek-off\tYes\t\t\t\tRepublic Day\tYes\t\t\t
WFH\tWFH\t\t\t\tYes\tYes\tYes\t\tYes\tYes\tYes\t\t\t\tRepublic Day\tWFH\t\t\t
Yes\tYes\t\t\t\tYes\tWFH\t\t\t\tWFH\tWFH\t\t\t\tRepublic Day\tYes\t\t\t
Yes\tYes\t\t\t\tYes\tYes\t\t\t\tYes\tYes\t\t\t\tRepublic Day\tLeave\t\t\t
Yes\tYes\t\t\t\tYes\tYes\t\t\t\tYes\tYes\t\t\t\tRepublic Day\tYes\t\t\t
Yes\tYes\t\t\t\tYes\tYes\t\t\t\tYes\tYes\t\t\t\tRepublic Day\tYes\t\t\t
Yes\tYes\t\t\t\tYes\tYes\t\t\t\tLeave\tYes\t\t\t\tRepublic Day\tYes\t\t\t
Leave\tYes\t\t\t\tWFH\tWFH\t\t\t\tWFH\tWFH\t\t\t\tRepublic Day\tYes\t\t\t
Yes\tYes\t\t\t\tLeave\tLeave\t\t\t\tYes\tYes\t\t\t\tRepublic Day\tYes\t\t\t
Yes\tYes\tYes\tYes\t\tYes\tYes\t\t\t\tLeave\tLeave\t\t\t\tRepublic Day\tYes\t\t\t
Yes\tYes\t\t\t\tYes\tYes\tYes\t\tYes\tYes\tYes\t\t\t\tRepublic Day\tYes\t\t\t
Leave\tLeave\t\t\t\tYes\tYes\t\t\tYes\tYes\tYes\t\t\t\tRepublic Day\tYes\t\t\t
Week-off\tYes\t\t\t\tWeek-off\tYes\t\t\t\tWeek-off\tYes\t\t\t\tRepublic Day\tYes\t\t\t
Yes\tYes\t\t\t\tYes\tYes\t\t\t\tYes\t\t\t\t\tRepublic Day\t\t\t\t
Yes\tYes\t\t\t\tYes\tYes\t\t\t\t\t\t\t\t\tRepublic Day\t\t\t\t
Yes\tYes\t\t\t\tYes\tYes\t\t\t\tYes\t\t\t\t\tRepublic Day\t\t\t\t
Leave\tLeave\t\t\t\tYes\tYes\t\t\t\tYes\t\t\t\t\tRepublic Day\t\t\t\t
Yes\tYes\t\t\t\tYes\tYes\t\t\t\t\t\t\t\t\tRepublic Day\t\t\t\t
Yes\tYes\t\t\t\tYes\tYes\t\t\t\tYes\t\t\t\t\tRepublic Day\t\t\t\t
Yes\tYes\t\t\t\tLeave\tLeave\t\t\t\tYes\t\t\t\t\tRepublic Day\t\t\t\t
Yes\tYes\t\t\t\tYes\tYes\t\t\t\t\t\t\t\t\tRepublic Day\t\t\t\t
Yes\tYes\t\t\t\tYes\tYes\t\t\t\t\t\t\t\t\tRepublic Day\t\t\t\t
Yes\tYes\t\t\t\tYes\tYes\t\t\t\tYes\t\t\t\t\tRepublic Day\t\t\t\t
Yes\tYes\t\t\t\tYes\tYes\t\t\t\tYes\t\t\t\t\tRepublic Day\t\t\t\t
Yes\tYes\t\t\t\tYes\tYes\t\t\t\tYes\t\t\t\t\tRepublic Day\t\t\t\t
Yes\tYes\t\t\t\tYes\tYes\t\t\t\t\t\t\t\t\tRepublic Day\t\t\t\t
Yes\tYes\t\t\t\tYes\tYes\t\t\t\tYes\t\t\t\t\tRepublic Day\t\t\t\t
Leave\tLeave\t\t\t\tYes\tYes\t\t\t\tYes\t\t\t\t\tRepublic Day\t\t\t\t
Yes\tYes\t\t\t\tLeave\tLeave\t\t\t\t\t\t\t\t\tRepublic Day\t\t\t\t
Yes\tYes\t\t\t\tYes\tLeave\t\t\t\tYes\t\t\t\t\tRepublic Day\t\t\t\t`;

// ─── MAIN APP ─────────────────────────────────────────────────────────────────
export default function App() {
  const [months, setMonths] = useState(() => {
    const p = parseAttendanceData(JAN_RAW);
    return p ? [{ month: 'Jan 2026', ...p }] : [];
  });
  const [activeTab, setActiveTab] = useState('combined');
  const [wfhTarget, setWfhTarget] = useState(4);

  const addMonth = useCallback((md) => {
    setMonths((prev) => {
      const exists = prev.find((m) => m.month === md.month);
      const updated = exists
        ? prev.map((m) => (m.month === md.month ? md : m))
        : [...prev, md];
      return updated;
    });
    setActiveTab(md.month);
  }, []);

  const removeMonth = useCallback((month) => {
    setMonths((prev) => prev.filter((m) => m.month !== month));
    setActiveTab('combined');
  }, []);

  const tabs = ['combined', ...months.map((m) => m.month)];

  return (
    <div
      style={{
        fontFamily: "'Sora','DM Sans','Segoe UI',sans-serif",
        background: '#f1f5f9',
        minHeight: '100vh',
        paddingBottom: 48,
      }}
    >
      {/* Header */}
      <div
        style={{
          background:
            'linear-gradient(120deg,#0f172a 0%,#1e3a8a 55%,#0369a1 100%)',
          paddingBottom: 0,
        }}
      >
        <div
          style={{
            padding: '20px 28px 0',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: 12,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
            <div style={{ fontSize: 32 }}>📊</div>
            <div>
              <div
                style={{
                  fontWeight: 900,
                  fontSize: 22,
                  color: '#fff',
                  letterSpacing: -0.5,
                }}
              >
                Attendance Tracker
              </div>
              <div style={{ fontSize: 12, color: '#7dd3fc', fontWeight: 600 }}>
                Multi-month · WFH Analytics · Coverage Pending
              </div>
            </div>
          </div>
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 10,
              flexWrap: 'wrap',
            }}
          >
            {/* WFH Target setter */}
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 8,
                background: '#ffffff18',
                borderRadius: 10,
                padding: '6px 14px',
              }}
            >
              <span style={{ color: '#bae6fd', fontSize: 12, fontWeight: 700 }}>
                WFH Target/month:
              </span>
              <input
                type="number"
                value={wfhTarget}
                min={1}
                max={20}
                onChange={(e) => setWfhTarget(Number(e.target.value))}
                style={{
                  width: 44,
                  padding: '3px 6px',
                  borderRadius: 6,
                  border: '1.5px solid #38bdf8',
                  background: '#0f172a',
                  color: '#fff',
                  fontWeight: 800,
                  fontSize: 14,
                  textAlign: 'center',
                  fontFamily: 'inherit',
                }}
              />
            </div>
            {/* Download buttons */}
            {activeTab === 'combined' && months.length > 0 && (
              <button
                onClick={() => exportCombined(months, wfhTarget)}
                style={S.btn('#0ea5e9')}
              >
                ⬇ Download Combined CSV
              </button>
            )}
            {activeTab !== 'combined' &&
              months.find((m) => m.month === activeTab) && (
                <button
                  onClick={() =>
                    exportMonthly(months.find((m) => m.month === activeTab))
                  }
                  style={S.btn('#10b981')}
                >
                  ⬇ Download {activeTab} CSV
                </button>
              )}
          </div>
        </div>
        {/* Tabs */}
        <div
          style={{
            display: 'flex',
            gap: 3,
            padding: '14px 28px 0',
            overflowX: 'auto',
          }}
        >
          {tabs.map((tab) => (
            <button
              key={tab}
              onClick={() => setActiveTab(tab)}
              style={{
                padding: '8px 18px',
                border: 'none',
                borderRadius: '8px 8px 0 0',
                background: activeTab === tab ? '#f1f5f9' : 'transparent',
                color: activeTab === tab ? '#1e3a8a' : '#bae6fd',
                fontWeight: activeTab === tab ? 800 : 600,
                fontSize: 13,
                cursor: 'pointer',
                fontFamily: 'inherit',
                borderBottom:
                  activeTab === tab ? 'none' : '2px solid transparent',
                transition: 'all 0.15s',
                whiteSpace: 'nowrap',
                display: 'flex',
                alignItems: 'center',
                gap: 6,
              }}
            >
              {tab === 'combined' ? '🔗 Combined' : `📅 ${tab}`}
              {tab !== 'combined' && (
                <span
                  onClick={(e) => {
                    e.stopPropagation();
                    removeMonth(tab);
                  }}
                  style={{
                    marginLeft: 4,
                    color: '#f87171',
                    fontWeight: 900,
                    fontSize: 15,
                    opacity: 0.8,
                  }}
                >
                  ×
                </span>
              )}
            </button>
          ))}
        </div>
      </div>

      {/* Body */}
      <div style={{ padding: '24px 28px' }}>
        <MonthInput onAdd={addMonth} />

        {activeTab === 'combined' && months.length > 0 && (
          <CombinedView months={months} wfhTarget={wfhTarget} />
        )}

        {months.map(
          (m) =>
            activeTab === m.month && (
              <div key={m.month}>
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    marginBottom: 16,
                    flexWrap: 'wrap',
                    gap: 10,
                  }}
                >
                  <div
                    style={{ display: 'flex', alignItems: 'center', gap: 10 }}
                  >
                    <span
                      style={{
                        background: 'linear-gradient(135deg,#1d4ed8,#0891b2)',
                        borderRadius: 8,
                        padding: '4px 14px',
                        color: '#fff',
                        fontWeight: 800,
                        fontSize: 14,
                      }}
                    >
                      {m.month}
                    </span>
                    <span style={{ color: '#64748b', fontSize: 12 }}>
                      {m.dataRows.length} employees · {m.numWeeks} weeks
                    </span>
                  </div>
                </div>
                {/* Quick stats */}
                <div
                  style={{
                    display: 'flex',
                    gap: 10,
                    marginBottom: 16,
                    flexWrap: 'wrap',
                  }}
                >
                  {(() => {
                    let wfh = 0,
                      both = 0,
                      monO = 0,
                      tueO = 0,
                      yes = 0,
                      pending = 0;
                    m.dataRows.forEach((r) => {
                      const s = computeStats(r, m.colMeta, m.numWeeks);
                      wfh += s.wfhMonTue;
                      both += s.leaveBoth;
                      monO += s.leaveMon;
                      tueO += s.leaveTue;
                      yes += s.yesWedFri;
                      pending += Math.max(0, wfhTarget - s.wfhMonTue);
                    });
                    const target = wfhTarget * m.dataRows.length;
                    const pct =
                      target > 0
                        ? Math.min(100, Math.round((wfh / target) * 100))
                        : 100;
                    return (
                      <>
                        <StatCard
                          icon="🏠"
                          label="WFH (Mon+Tue)"
                          value={wfh}
                          valueColor="#1d4ed8"
                          bg="#eff6ff"
                          border="#bfdbfe"
                        />
                        <StatCard
                          icon="📅"
                          label="Leave Both Mon&Tue"
                          value={both}
                          valueColor="#b91c1c"
                          bg="#fef2f2"
                          border="#fecaca"
                        />
                        <StatCard
                          icon="📌"
                          label="Leave Mon Only"
                          value={monO}
                          valueColor="#dc2626"
                          bg="#fef2f2"
                          border="#fecaca"
                        />
                        <StatCard
                          icon="📎"
                          label="Leave Tue Only"
                          value={tueO}
                          valueColor="#7c3aed"
                          bg="#f5f3ff"
                          border="#ddd6fe"
                        />
                        <StatCard
                          icon="🏢"
                          label="Yes (Wed–Fri)"
                          value={yes}
                          valueColor="#059669"
                          bg="#ecfdf5"
                          border="#a7f3d0"
                        />
                        <StatCard
                          icon="⚠️"
                          label="WFH Pending"
                          value={pending}
                          valueColor="#b45309"
                          bg="#fffbeb"
                          border="#fde68a"
                          sub={{
                            text: `${pct}% coverage`,
                            color: pct >= 100 ? '#166534' : '#92400e',
                            bg: pct >= 100 ? '#dcfce7' : '#fef3c7',
                          }}
                        />
                      </>
                    );
                  })()}
                </div>
                <div
                  style={{
                    background: '#fff',
                    borderRadius: 12,
                    border: '1px solid #e2e8f0',
                    padding: 16,
                    overflow: 'hidden',
                  }}
                >
                  <MonthTable monthData={m} wfhTarget={wfhTarget} />
                </div>
              </div>
            )
        )}

        {months.length === 0 && (
          <div
            style={{
              textAlign: 'center',
              padding: '80px 20px',
              color: '#94a3b8',
            }}
          >
            <div style={{ fontSize: 56, marginBottom: 16 }}>📂</div>
            <div style={{ fontSize: 18, fontWeight: 800, color: '#334155' }}>
              No data loaded
            </div>
            <div style={{ fontSize: 13, marginTop: 6 }}>
              Paste your monthly attendance data above to get started
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
