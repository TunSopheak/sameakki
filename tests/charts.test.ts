import assert from 'node:assert/strict';
import { test } from 'node:test';
import { axisTicks, burnup, memberLoads, statusBreakdown } from '../client/src/lib/charts';

// Noon in Cambodia (UTC+7) is 05:00 UTC, so the local date is the same day
const at = (date: string) => `${date}T05:00:00.000Z`;
const task = (status: string, created: string, extra: Record<string, unknown> = {}) =>
  ({ id: Math.random().toString(36), status, createdAt: at(created), assignedTo: 'a', ...extra }) as any;

test('the status percentages always add up to 100', () => {
  const tasks = [task('todo', '2026-12-01'), task('in_progress', '2026-12-01'), task('approved', '2026-12-01')];
  const slices = statusBreakdown(tasks);
  assert.deepEqual(
    slices.map(s => [s.status, s.count]),
    [['todo', 1], ['in_progress', 1], ['ready_for_review', 0], ['approved', 1]]
  );
  assert.equal(slices.reduce((sum, s) => sum + s.percent, 0), 100, 'thirds are 34 + 33 + 33, not 99');
  assert.ok(statusBreakdown([]).every(s => s.percent === 0), 'no tasks is 0%, not a division by zero');
});

test('the line chart counts the plan, the work sent for review and the approved work per day', () => {
  const tasks = [
    task('approved', '2026-12-01', { completedAt: at('2026-12-03'), approvedAt: at('2026-12-04') }),
    task('ready_for_review', '2026-12-02', { completedAt: at('2026-12-05') }),
    task('todo', '2026-12-06'),
  ];
  const points = burnup(tasks, '2026-12-07');
  assert.equal(points[0].date, '2026-12-01', 'starts at the first task');
  assert.equal(points.length, 7, 'and shows at least a week');
  const on = (date: string) => points.find(p => p.date === date)!;
  assert.deepEqual(on('2026-12-02'), { date: '2026-12-02', total: 2, done: 0, approved: 0 });
  assert.deepEqual(on('2026-12-04'), { date: '2026-12-04', total: 2, done: 1, approved: 1 });
  assert.deepEqual(on('2026-12-07'), { date: '2026-12-07', total: 3, done: 2, approved: 1 });
});

test('the line chart shows at most the last 30 days, and a reopened task is not approved', () => {
  const tasks = [task('in_progress', '2026-09-01', { approvedAt: at('2026-09-10') })];
  const points = burnup(tasks, '2026-12-07');
  assert.equal(points.length, 30);
  assert.equal(points[0].date, '2026-11-08');
  assert.equal(points[0].total, 1, 'older tasks are still part of the plan');
  assert.equal(points[29].approved, 0);
  assert.deepEqual(burnup([], '2026-12-07'), []);
});

test('members with the most open work come first, and people without tasks are left out', () => {
  const members = [{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }, { id: 'c', name: 'C' }] as any[];
  const tasks = [
    task('approved', '2026-12-01', { assignedTo: 'a' }),
    task('todo', '2026-12-01', { assignedTo: 'b' }),
    task('in_progress', '2026-12-01', { assignedTo: 'b' }),
    task('approved', '2026-12-01', { assignedTo: 'b' }),
    task('todo', '2026-12-01', { assignedTo: 'gone' }),
  ];
  const loads = memberLoads(tasks, members);
  assert.deepEqual(loads.map(l => l.member.id), ['b', 'a']);
  assert.equal(loads[0].total, 3);
  assert.equal(loads[0].percent, 33);
  assert.equal(loads[1].percent, 100);
});

test('the y axis uses whole, round steps', () => {
  assert.deepEqual(axisTicks(0), [0, 1]);
  assert.deepEqual(axisTicks(3), [0, 1, 2, 3]);
  assert.deepEqual(axisTicks(7), [0, 2, 4, 6, 8]);
  assert.deepEqual(axisTicks(13), [0, 5, 10, 15]);
  assert.deepEqual(axisTicks(42), [0, 20, 40, 60]);
});
