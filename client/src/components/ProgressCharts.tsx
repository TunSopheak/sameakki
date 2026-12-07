import React, { useEffect, useRef, useState } from 'react';
import type { TaskStatus } from '../../../shared/types';
import { useApp } from '../context/AppContext';
import { axisTicks, burnup, memberLoads, statusBreakdown, type BurnupPoint } from '../lib/charts';
import { monthShortNames, parseLocalDate, todayLocal } from '../lib/dates';
import type { PagePreset } from '../lib/pagePreset';
import { statusLabels } from '../lib/taskStatus';
import { Avatar } from './Avatar';
import { Icons } from './icons';

type OpenTasks = (preset?: Omit<PagePreset, 'page'>) => void;

/** Finished work first, so the coloured part grows from the left (and from the top of the ring). */
const DRAW_ORDER: TaskStatus[] = ['approved', 'ready_for_review', 'in_progress', 'todo'];

// Full class names, so Tailwind keeps them. The colours are theme tokens, so dark mode follows.
const STROKE: Record<TaskStatus, string> = {
  approved: 'stroke-brand',
  ready_for_review: 'stroke-brand-ink/50',
  in_progress: 'stroke-neutral-500',
  todo: 'stroke-neutral-300',
};
const SWATCH: Record<TaskStatus, string> = {
  approved: 'bg-brand',
  ready_for_review: 'bg-brand-ink/50',
  in_progress: 'bg-neutral-500',
  todo: 'bg-neutral-300',
};

const BURNUP_DAYS = 30;

const cardClass = 'min-w-0 rounded-xl border border-neutral-200 bg-white p-4 shadow-xs sm:p-5';

const CardTitle: React.FC<{ icon: React.ComponentType<{ className?: string }>; title: string; hint?: string }> = ({ icon: Icon, title, hint }) => (
  <div className="mb-4">
    <h3 className="flex items-center gap-2 text-base font-bold tracking-tight text-black">
      <Icon className="size-4 shrink-0 text-black" />
      <span>{title}</span>
    </h3>
    {hint && <p className="mt-0.5 text-xs text-neutral-500">{hint}</p>}
  </div>
);

/** The three progress charts on the Overview. Nothing is shown until the group has a task. */
export const ProgressCharts: React.FC<{ onOpenTasks: OpenTasks }> = ({ onOpenTasks }) => {
  const { activeGroupTasks, activeGroupMembers } = useApp();
  if (activeGroupTasks.length === 0) return null;
  return (
    <div className="grid grid-cols-1 gap-4 sm:gap-6 lg:grid-cols-3">
      <StatusDonut onOpenTasks={onOpenTasks} />
      <div className="min-w-0 lg:col-span-2">
        <BurnupChart />
      </div>
      {activeGroupMembers.length > 0 && (
        <div className="min-w-0 lg:col-span-3">
          <MemberProgress />
        </div>
      )}
    </div>
  );
};

// ---------------------------------------------------------------- 1. Tasks by status

const StatusDonut: React.FC<{ onOpenTasks: OpenTasks }> = ({ onOpenTasks }) => {
  const { activeGroupTasks, t } = useApp();
  const slices = statusBreakdown(activeGroupTasks);
  const bySlice = new Map(slices.map(slice => [slice.status, slice]));
  const labels = statusLabels(t);
  const total = activeGroupTasks.length;
  const approved = bySlice.get('approved')!;

  const radius = 42;
  const circle = 2 * Math.PI * radius;
  const drawn = DRAW_ORDER.map(status => bySlice.get(status)!).filter(slice => slice.count > 0);
  const gap = drawn.length > 1 ? 1.5 : 0;
  let offset = 0;

  return (
    <div className={cardClass}>
      <CardTitle icon={Icons.chartStatus} title={t.chartStatusTitle} hint={`${total} ${t.chartTasksUnit}`} />
      <div className="flex flex-col items-center gap-4 sm:flex-row lg:flex-col">
        <div className="relative size-36 shrink-0">
          <svg
            viewBox="0 0 100 100"
            className="size-full -rotate-90"
            role="img"
            aria-label={DRAW_ORDER.map(status => `${labels[status]} ${bySlice.get(status)!.percent}%`).join(', ')}
          >
            <circle cx="50" cy="50" r={radius} fill="none" strokeWidth="12" className="stroke-neutral-100" />
            {drawn.map(slice => {
              const length = (slice.count / total) * circle;
              const dash = Math.max(length - gap, 0.5);
              const segment = (
                <circle
                  key={slice.status}
                  cx="50"
                  cy="50"
                  r={radius}
                  fill="none"
                  strokeWidth="12"
                  strokeDasharray={`${dash} ${circle - dash}`}
                  strokeDashoffset={-offset}
                  className={`${STROKE[slice.status]} transition-[stroke-dasharray] duration-700`}
                >
                  <title>{`${labels[slice.status]}: ${slice.count} (${slice.percent}%)`}</title>
                </circle>
              );
              offset += length;
              return segment;
            })}
          </svg>
          <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
            <span className="font-mono-numbers text-2xl font-bold text-black">{approved.percent}%</span>
            <span className="text-[11px] font-semibold text-neutral-500">{t.chartStatusCenter}</span>
          </div>
        </div>

        <ul className="w-full min-w-0 space-y-1">
          {DRAW_ORDER.map(status => {
            const slice = bySlice.get(status)!;
            return (
              <li key={status}>
                <button
                  type="button"
                  onClick={() => onOpenTasks({ status })}
                  className="flex w-full cursor-pointer items-center gap-2.5 rounded-lg px-2 py-1.5 text-left text-xs transition-colors hover:bg-neutral-50"
                >
                  <span className={`size-2.5 shrink-0 rounded-full ${SWATCH[status]}`} />
                  <span className="min-w-0 flex-1 truncate font-semibold text-neutral-700">{labels[status]}</span>
                  <span className="font-mono-numbers font-bold text-black">{slice.count}</span>
                  <span className="w-10 text-right font-mono-numbers text-neutral-500">{slice.percent}%</span>
                </button>
              </li>
            );
          })}
        </ul>
      </div>
    </div>
  );
};

// ---------------------------------------------------------------- 2. Progress over time

/** The width of an element, kept up to date, so the chart draws in real pixels and its text stays readable on a phone. */
function useWidth<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    setWidth(element.clientWidth);
    const observer = new ResizeObserver(([entry]) => setWidth(entry.contentRect.width));
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  return [ref, width] as const;
}

const dayMonth = (date: string, language: string) => {
  const d = parseLocalDate(date);
  return `${d.getDate()} ${monthShortNames(language)[d.getMonth()]}`;
};

const LINES: { key: keyof Omit<BurnupPoint, 'date'>; label: 'chartLineTotal' | 'chartLineDone' | 'chartLineApproved'; stroke: string; swatch: string; dashed?: boolean }[] = [
  { key: 'total', label: 'chartLineTotal', stroke: 'stroke-neutral-400', swatch: 'border-neutral-400', dashed: true },
  { key: 'done', label: 'chartLineDone', stroke: 'stroke-brand-ink/50', swatch: 'border-brand-ink/50' },
  { key: 'approved', label: 'chartLineApproved', stroke: 'stroke-brand', swatch: 'border-brand' },
];

const BurnupChart: React.FC = () => {
  const { activeGroupTasks, t, language } = useApp();
  const [boxRef, width] = useWidth<HTMLDivElement>();
  const [hover, setHover] = useState<number | null>(null);
  const points = burnup(activeGroupTasks, todayLocal(), BURNUP_DAYS);

  const height = 200;
  const pad = { left: 30, right: 10, top: 10, bottom: 24 };
  const ticks = axisTicks(Math.max(...points.map(p => p.total)));
  const top = ticks[ticks.length - 1];
  const plotWidth = Math.max(width - pad.left - pad.right, 1);
  const plotHeight = height - pad.top - pad.bottom;
  const x = (i: number) => pad.left + (points.length > 1 ? (i / (points.length - 1)) * plotWidth : plotWidth / 2);
  const y = (value: number) => pad.top + plotHeight - (value / top) * plotHeight;
  const path = (key: keyof Omit<BurnupPoint, 'date'>) => points.map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(p[key]).toFixed(1)}`).join(' ');
  const area = `${path('approved')} L${x(points.length - 1).toFixed(1)},${y(0)} L${x(0).toFixed(1)},${y(0)} Z`;

  const last = points[points.length - 1];
  const shown = hover !== null ? points[hover] : null;
  const labelIndexes = [...new Set([0, Math.floor((points.length - 1) / 2), points.length - 1])];

  const onMove = (e: React.PointerEvent<SVGSVGElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    const step = points.length > 1 ? plotWidth / (points.length - 1) : plotWidth;
    setHover(Math.min(points.length - 1, Math.max(0, Math.round((e.clientX - box.left - pad.left) / step))));
  };

  return (
    <div className={cardClass}>
      <CardTitle icon={Icons.chartTrend} title={t.chartBurnupTitle} hint={t.chartBurnupHint.replace('{n}', String(points.length))} />

      <ul className="mb-3 flex flex-wrap gap-x-4 gap-y-1.5 text-xs">
        {LINES.map(line => (
          <li key={line.key} className="flex items-center gap-1.5">
            <span className={`w-4 border-t-2 ${line.dashed ? 'border-dashed' : ''} ${line.swatch}`} />
            <span className="font-semibold text-neutral-700">{t[line.label]}</span>
            <span className="font-mono-numbers font-bold text-black">{last[line.key]}</span>
          </li>
        ))}
      </ul>

      <div ref={boxRef} className="relative h-[200px] w-full select-none">
        {width > 0 && (
          <svg
            width={width}
            height={height}
            className="block touch-pan-y overflow-visible"
            role="img"
            aria-label={`${t.chartBurnupTitle}: ${LINES.map(line => `${t[line.label]} ${last[line.key]}`).join(', ')}`}
            onPointerMove={onMove}
            onPointerDown={onMove}
            onPointerLeave={() => setHover(null)}
          >
            {ticks.map(tick => (
              <g key={tick}>
                <line x1={pad.left} x2={width - pad.right} y1={y(tick)} y2={y(tick)} className="stroke-neutral-100" strokeWidth="1" />
                <text x={pad.left - 6} y={y(tick)} dy="0.32em" textAnchor="end" className="fill-neutral-500 font-mono-numbers text-[10px]">
                  {tick}
                </text>
              </g>
            ))}
            {labelIndexes.map((index, n) => (
              <text
                key={index}
                x={x(index)}
                y={height - 6}
                textAnchor={labelIndexes.length === 1 ? 'middle' : n === 0 ? 'start' : n === labelIndexes.length - 1 ? 'end' : 'middle'}
                className="fill-neutral-500 text-[10px]"
              >
                {dayMonth(points[index].date, language)}
              </text>
            ))}

            <path d={area} className="fill-brand/10" />
            {LINES.map(line => (
              <path
                key={line.key}
                d={path(line.key)}
                fill="none"
                strokeWidth={line.key === 'approved' ? 2.5 : 2}
                strokeDasharray={line.dashed ? '5 4' : undefined}
                strokeLinejoin="round"
                strokeLinecap="round"
                className={line.stroke}
              />
            ))}

            {hover !== null && (
              <g>
                <line x1={x(hover)} x2={x(hover)} y1={pad.top} y2={pad.top + plotHeight} className="stroke-neutral-300" strokeWidth="1" />
                {LINES.map(line => (
                  <circle key={line.key} cx={x(hover)} cy={y(points[hover][line.key])} r="3.5" strokeWidth="2" className={`fill-white ${line.stroke}`} />
                ))}
              </g>
            )}
          </svg>
        )}

        {shown && hover !== null && (
          <div
            className="pointer-events-none absolute top-0 z-10 rounded-lg border border-neutral-200 bg-white px-3 py-2 text-xs shadow-xs"
            style={{ left: x(hover), transform: `translateX(${x(hover) > width / 2 ? 'calc(-100% - 10px)' : '10px'})` }}
          >
            <p className="mb-1 font-bold text-black">{dayMonth(shown.date, language)}</p>
            {LINES.map(line => (
              <p key={line.key} className="flex items-center gap-1.5 whitespace-nowrap">
                <span className={`w-3 border-t-2 ${line.dashed ? 'border-dashed' : ''} ${line.swatch}`} />
                <span className="text-neutral-600">{t[line.label]}</span>
                <span className="ml-auto pl-3 font-mono-numbers font-bold text-black">{shown[line.key]}</span>
              </p>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};

// ---------------------------------------------------------------- 3. Progress by member

const MEMBERS_SHOWN = 6;

const MemberProgress: React.FC = () => {
  const { activeGroupTasks, activeGroupMembers, currentUser, t } = useApp();
  const [all, setAll] = useState(false);
  const loads = memberLoads(activeGroupTasks, activeGroupMembers);
  const labels = statusLabels(t);
  if (loads.length === 0) return null;
  const shown = all ? loads : loads.slice(0, MEMBERS_SHOWN);

  return (
    <div className={cardClass}>
      <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
        <CardTitle icon={Icons.chartMembers} title={t.chartMembersTitle} hint={t.chartMembersHint} />
        <ul className="mb-4 flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-neutral-600">
          {DRAW_ORDER.map(status => (
            <li key={status} className="flex items-center gap-1.5">
              <span className={`size-2 rounded-full ${SWATCH[status]}`} />
              {labels[status]}
            </li>
          ))}
        </ul>
      </div>

      <ul className="grid grid-cols-1 gap-x-8 gap-y-3.5 md:grid-cols-2">
        {shown.map(({ member, counts, total, percent }) => {
          const open = total - counts.approved;
          return (
            <li key={member.id} className="min-w-0">
              <div className="mb-1.5 flex items-center gap-2">
                <Avatar name={member.name} avatar={member.avatar} className="size-6 shrink-0" />
                <span className="min-w-0 flex-1 truncate text-xs font-semibold text-black">
                  {member.name}
                  {member.id === currentUser.id && <span className="font-normal text-neutral-500"> ({t.youLabel})</span>}
                </span>
                {open > 0 && <span className="shrink-0 text-[11px] text-neutral-500">{t.chartOpenTasks.replace('{n}', String(open))}</span>}
                <span className="shrink-0 font-mono-numbers text-xs font-bold text-black">
                  {counts.approved}/{total} · {percent}%
                </span>
              </div>
              <div
                className="flex h-2.5 w-full gap-px overflow-hidden rounded-full bg-neutral-100"
                role="img"
                aria-label={`${member.name}: ${DRAW_ORDER.map(status => `${labels[status]} ${counts[status]}`).join(', ')}`}
              >
                {DRAW_ORDER.filter(status => counts[status] > 0).map(status => (
                  <div
                    key={status}
                    className={`${SWATCH[status]} h-full transition-[width] duration-700`}
                    style={{ width: `${(counts[status] / total) * 100}%` }}
                    title={`${labels[status]}: ${counts[status]}`}
                  />
                ))}
              </div>
            </li>
          );
        })}
      </ul>

      {loads.length > MEMBERS_SHOWN && (
        <button type="button" onClick={() => setAll(value => !value)} className="mt-4 cursor-pointer text-xs font-semibold text-black hover:underline">
          {all ? t.showLess : `${t.showMore} (${loads.length - MEMBERS_SHOWN})`}
        </button>
      )}
    </div>
  );
};
