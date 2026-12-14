import test from 'node:test';
import assert from 'node:assert/strict';
import {buildBusinessTimelineLayout} from '../src/businessTimelineLayout.mjs';

const at = seconds => new Date(Date.UTC(2026, 9, 2) + seconds * 1000).toISOString();
const segment = (id, status, start, end, extra = {}) => ({id, status, startAt: at(start), endAt: at(end), ...extra});

test('four main stages stay on fixed rows; legacy states use their canonical row', () => {
  const layout = buildBusinessTimelineLayout([segment('a', '待审批', 0, 10), segment('b', '已成交', 10, 20)]);
  assert.deepEqual(layout.rows, ['草稿', '报价中', '履约中', '已完成']);
  assert.deepEqual(layout.intervals.map(interval => interval.row), [0, 2]);
});

test('a restored stage gets a second interval on its original row with connected boundaries', () => {
  const layout = buildBusinessTimelineLayout([segment('a', '草稿', 0, 10), segment('b', '报价中', 10, 20), segment('c', '草稿', 20, 30), segment('d', '报价中', 30, 40)]);
  assert.deepEqual(layout.intervals.map(interval => [interval.row, interval.visit]), [[0, 1], [1, 1], [0, 2], [1, 2]]);
  for (let index = 0; index < layout.intervals.length - 1; index++) assert.equal(layout.intervals[index].right, layout.intervals[index + 1].left);
  assert.deepEqual(layout.connectors.map(connector => [connector.x, connector.fromRow, connector.toRow]), [[25, 0, 1], [50, 1, 0], [75, 0, 1]]);
});

test('readable segmented mode gives a short real interval a full band without changing its duration', () => {
  const layout = buildBusinessTimelineLayout([segment('a', '草稿', 0, 1), segment('b', '报价中', 1, 60 * 60 * 24 * 17)]);
  assert.equal(layout.mode, 'segmented');
  assert.equal(layout.intervals[0].width, 50);
  assert.equal(layout.intervals[0].durationMs, 1000);
  assert.equal(layout.boundaries[1].at, at(1));
  assert.ok(layout.plotWidth / layout.intervals.length >= 134);
  const sixIntervals = buildBusinessTimelineLayout(Array.from({length: 6}, (_, index) => segment(`fit-${index}`, index % 2 ? '报价中' : '草稿', index, index + 1)));
  assert.ok(sixIntervals.plotWidth + 128 <= 992 - 50, 'six intervals fit a 992px main area after panel padding and border');
});

test('true scale preserves the exact ratio; focus enlarges the selected time range instead of its bar', () => {
  const segments = [segment('a', '草稿', 0, 1), segment('b', '报价中', 1, 10000)];
  const whole = buildBusinessTimelineLayout(segments, {mode: 'proportional'});
  assert.equal(whole.intervals[0].width, 0.01);
  const focused = buildBusinessTimelineLayout(segments, {mode: 'proportional', focus: segments[0]});
  assert.equal(focused.rangeStart, Date.parse(at(0)));
  assert.equal(focused.rangeEnd, Date.parse(at(1)));
  assert.equal(focused.intervals[0].width, 100);
  assert.equal(focused.intervals[1].visible, false);
});

test('same-millisecond changes preserve their source order and still render full intervals in readable mode', () => {
  const source = [segment('a', '草稿', 0, 0), segment('b', '报价中', 0, 0), segment('c', '履约中', 0, 0), segment('d', '已完成', 0, 0, {terminal: true})];
  const layout = buildBusinessTimelineLayout(source, {mode: 'proportional'});
  assert.equal(layout.mode, 'segmented');
  assert.equal(layout.zeroRange, true);
  assert.deepEqual(layout.intervals.map(interval => interval.id), ['a', 'b', 'c', 'd']);
  assert.deepEqual(layout.intervals.map(interval => interval.width), [25, 25, 25, 25]);
  assert.deepEqual(layout.intervals.map(interval => interval.durationMs), [0, 0, 0, 0]);
});

test('completed, voided and cancelled intervals keep their real continuous time until the next stage', () => {
  const layout = buildBusinessTimelineLayout([segment('a', '已完成', 0, 50, {terminal: true}), segment('b', '已取消', 50, 100, {terminal: true}), segment('c', '草稿', 100, 200), segment('d', '已作废', 200, 300, {terminal: true, current: true})]);
  assert.deepEqual(layout.rows, ['草稿', '报价中', '履约中', '已完成', '已作废', '已取消']);
  assert.equal(layout.intervals[0].durationMs, 50000);
  assert.equal(layout.intervals[1].width, 25);
  assert.equal(layout.intervals[3].durationMs, 100000);
  assert.equal(layout.connectors.length, 3);
});

test('malformed or empty time data does not invent timestamps or produce NaN positions', () => {
  const empty = buildBusinessTimelineLayout([]);
  assert.equal(empty.intervals.length, 0);
  assert.deepEqual(empty.rows, ['草稿', '报价中', '履约中', '已完成']);
  const malformed = buildBusinessTimelineLayout([{id: 'a', status: '草稿', startAt: null, endAt: null}], {mode: 'proportional'});
  assert.equal(malformed.intervals[0].validTime, false);
  assert.equal(malformed.intervals[0].durationMs, null);
  assert.equal(malformed.intervals[0].width, 100);
  assert.equal(malformed.boundaries[0].at, null);
});

test('current archived time is excluded from workflow elapsed time, while past archive time after reopening belongs to the lifecycle', () => {
  const archived = buildBusinessTimelineLayout([segment('a', '草稿', 0, 10), segment('b', '已完成', 10, 100, {terminal: true, current: true})]);
  assert.equal(archived.elapsedMs, 10000);
  assert.equal(archived.archiveDurationMs, 90000);
  const reopened = buildBusinessTimelineLayout([segment('a', '草稿', 0, 10), segment('b', '已完成', 10, 100, {terminal: true}), segment('c', '履约中', 100, 200, {current: true})]);
  assert.equal(reopened.elapsedMs, 200000);
  assert.equal(reopened.archiveDurationMs, 0);
});
