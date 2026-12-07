import type { Task, TaskStatus, User } from '../../../shared/types';
import { localDateOf, shiftDate } from './dates';

/** The order the states are drawn in, from not started to finished. */
export const CHART_STATUSES: TaskStatus[] = ['todo', 'in_progress', 'ready_for_review', 'approved'];

export interface StatusSlice {
  status: TaskStatus;
  count: number;
  /** Whole numbers that always add up to 100 (or 0 when there are no tasks) */
  percent: number;
}

/**
 * How many tasks are in each state. Each person's task counts once, like the Progress card,
 * so a team task for five people is five tasks.
 */
export function statusBreakdown(tasks: Task[]): StatusSlice[] {
  const counts = CHART_STATUSES.map(status => tasks.filter(task => task.status === status).length);
  const total = tasks.length;
  if (total === 0) return CHART_STATUSES.map(status => ({ status, count: 0, percent: 0 }));

  // Largest remainder: round down, then give the missing points to the biggest fractions, so the legend adds up to 100%
  const exact = counts.map(count => (count / total) * 100);
  const percents = exact.map(Math.floor);
  const order = exact.map((value, i) => ({ i, rest: value - Math.floor(value) })).sort((a, b) => b.rest - a.rest);
  for (let k = 0; k < 100 - percents.reduce((a, b) => a + b, 0); k++) percents[order[k].i]++;

  return CHART_STATUSES.map((status, i) => ({ status, count: counts[i], percent: percents[i] }));
}

export interface BurnupPoint {
  date: string;
  /** Tasks that existed on that day (the plan) */
  total: number;
  /** Tasks sent for review by then (approved ones included) */
  done: number;
  /** Tasks approved by then */
  approved: number;
}

/**
 * One point per day, up to today: how big the plan was and how much of it was finished.
 * It starts at the first task, shows at least a week and at most `days` days.
 * The dates are the ones a task has now, so a reopened task is counted from its new dates.
 */
export function burnup(tasks: Task[], today: string, days = 30): BurnupPoint[] {
  if (tasks.length === 0) return [];
  const created = tasks.map(task => localDateOf(task.createdAt));
  const done = tasks.map(task => (task.completedAt ? localDateOf(task.completedAt) : null));
  const approved = tasks.map(task => (task.status === 'approved' && task.approvedAt ? localDateOf(task.approvedAt) : null));

  const earliest = created.reduce((a, b) => (b < a ? b : a));
  const oldest = shiftDate(today, -(days - 1));
  const newest = shiftDate(today, -6);
  const start = earliest < oldest ? oldest : earliest > newest ? newest : earliest;

  const points: BurnupPoint[] = [];
  for (let date = start; date <= today; date = shiftDate(date, 1)) {
    const by = (list: (string | null)[]) => list.filter(day => day !== null && day <= date).length;
    points.push({ date, total: by(created), done: by(done), approved: by(approved) });
  }
  return points;
}

export interface MemberLoad {
  member: User;
  counts: Record<TaskStatus, number>;
  total: number;
  /** Approved, out of all their tasks */
  percent: number;
}

/** Each member's tasks by state. People with the most unfinished work come first. */
export function memberLoads(tasks: Task[], members: User[]): MemberLoad[] {
  return members
    .map(member => {
      const own = tasks.filter(task => task.assignedTo === member.id);
      const counts = Object.fromEntries(CHART_STATUSES.map(status => [status, own.filter(task => task.status === status).length])) as Record<TaskStatus, number>;
      return { member, counts, total: own.length, percent: own.length ? Math.round((counts.approved / own.length) * 100) : 0 };
    })
    .filter(load => load.total > 0)
    .sort((a, b) => b.total - b.counts.approved - (a.total - a.counts.approved) || b.total - a.total || a.member.name.localeCompare(b.member.name));
}

/** Whole, round numbers for the y axis, from 0 to at least `value`, about four steps: 7 → 0 2 4 6 8 */
export function axisTicks(value: number): number[] {
  const rough = Math.max(1, value) / 4;
  const power = 10 ** Math.floor(Math.log10(rough));
  const step = Math.max(1, ([1, 2, 5, 10].find(m => m * power >= rough) ?? 10) * power);
  const top = Math.max(step, Math.ceil(value / step) * step);
  return Array.from({ length: top / step + 1 }, (_, i) => i * step);
}
