export const BUSINESS_TIMELINE_STAGES = ['草稿', '报价中', '履约中', '已完成'];

export function canonicalTimelineStage(status) {
  return ({待审批: '草稿', 已成交: '履约中'})[status] || status;
}

const timestamp = value => Date.parse(value);
const clamp = value => Math.max(0, Math.min(100, value));

/**
 * Segmented mode deliberately allocates equal readable space to each interval.
 * Proportional mode uses timestamps only; it never enlarges individual bars.
 * Input order is preserved because same-millisecond transitions have an order
 * that cannot be recovered by sorting timestamps.
 */
export function buildBusinessTimelineLayout(segments, {mode = 'segmented', focus = null} = {}) {
  const source = Array.isArray(segments) ? segments : [];
  const rows = [...BUSINESS_TIMELINE_STAGES];
  for (const status of ['已作废', '已取消']) if (source.some(segment => canonicalTimelineStage(segment.status) === status)) rows.push(status);
  for (const segment of source) {
    const status = canonicalTimelineStage(segment.status);
    if (status && !rows.includes(status)) rows.push(status);
  }
  const endpoints = source.flatMap(segment => [timestamp(segment.startAt), timestamp(segment.endAt)]).filter(Number.isFinite);
  const start = endpoints.length ? Math.min(...endpoints) : 0;
  const end = endpoints.length ? Math.max(...endpoints) : 0;
  const currentTerminal = source.find(segment => segment.current && (segment.terminal || ['已完成', '已作废', '已取消'].includes(canonicalTimelineStage(segment.status))));
  const terminalStart = timestamp(currentTerminal?.startAt);
  const elapsedEnd = Number.isFinite(terminalStart) ? Math.max(start, terminalStart) : end;
  const zeroRange = start === end;
  const effectiveMode = mode === 'proportional' && !zeroRange ? 'proportional' : 'segmented';
  const focusStart = timestamp(focus?.startAt), focusEnd = timestamp(focus?.endAt);
  const hasFocus = effectiveMode === 'proportional' && Number.isFinite(focusStart) && Number.isFinite(focusEnd) && focusEnd > focusStart;
  const rangeStart = hasFocus ? focusStart : start;
  const rangeEnd = hasFocus ? focusEnd : end;
  const span = rangeEnd - rangeStart;
  const visits = new Map();
  const intervals = source.map((segment, index) => {
    const status = canonicalTimelineStage(segment.status);
    const visit = (visits.get(status) || 0) + 1;
    visits.set(status, visit);
    const a = timestamp(segment.startAt), b = timestamp(segment.endAt);
    const validTime = Number.isFinite(a) && Number.isFinite(b) && b >= a;
    const left = effectiveMode === 'segmented' ? index / Math.max(1, source.length) * 100 : validTime ? clamp((a - rangeStart) / span * 100) : 0;
    const right = effectiveMode === 'segmented' ? (index + 1) / Math.max(1, source.length) * 100 : validTime ? clamp((b - rangeStart) / span * 100) : 0;
    return {...segment, status, index, visit, row: rows.indexOf(status), left, right, width: Math.max(0, right - left), validTime,
      durationMs: validTime ? b - a : null,
      visible: effectiveMode === 'segmented' || validTime && (a === b ? a >= rangeStart && a <= rangeEnd : b > rangeStart && a < rangeEnd)};
  });
  const connectors = intervals.slice(0, -1).flatMap((interval, index) => {
    const next = intervals[index + 1];
    if (interval.row === next.row || !interval.visible || !next.visible) return [];
    if (effectiveMode === 'proportional' && timestamp(interval.endAt) !== timestamp(next.startAt)) return [];
    return [{id: `${interval.id}-${next.id}`, fromId: interval.id, toId: next.id, at: next.startAt,
      x: interval.right, fromRow: interval.row, toRow: next.row}];
  });
  const boundaries = effectiveMode === 'segmented' ? source.map((segment, index) => ({id: `${segment.id}-start`, at: segment.startAt, x: index / Math.max(1, source.length) * 100, index})).concat(source.length ? [{id: 'timeline-end', at: source.at(-1).endAt, x: 100, index: source.length}] : []) : Array.from({length: 5}, (_, index) => ({id: `tick-${index}`, at: new Date(rangeStart + span * index / 4).toISOString(), x: index * 25, index}));
  return {mode: effectiveMode, zeroRange, focused: hasFocus, start, end, elapsedMs: Math.max(0, elapsedEnd - start), archiveDurationMs: currentTerminal && Number.isFinite(terminalStart) ? Math.max(0, end - terminalStart) : 0, rangeStart, rangeEnd, span, rows, intervals, connectors, boundaries,
    plotWidth: effectiveMode === 'segmented' ? Math.max(620, source.length * 134) : 680};
}
