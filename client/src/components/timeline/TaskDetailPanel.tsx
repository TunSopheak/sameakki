import { ExpandableText } from '../ExpandableText';
import { taskDescription } from '../../lib/defaults';
import { useEscape } from '../../lib/useEscape';
import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import type { Task, User } from '@shared/types';
import { useApp } from '../../context/AppContext';
import { Avatar } from '../Avatar';
import { fromDay, spanDays, toDay } from './ganttModel';
import { Icons } from '../icons';
import { DatePicker } from '../pickers/DatePicker';

const dateField =
  'w-full rounded-lg border border-neutral-200 bg-white px-3 py-2 text-sm text-black focus:border-brand focus:outline-none focus:ring-1 focus:ring-brand/40 disabled:opacity-60';

interface TaskDetailPanelProps {
  task: Task;
  /** Every copy of a team task */
  team?: Task[];
  assignee?: User;
  canEdit: boolean;
  onReschedule: (task: Task, startDate: string, dueDate: string, wholeTeam: boolean) => Promise<void>;
  onClose: () => void;
}

export const TaskDetailPanel: React.FC<TaskDetailPanelProps> = ({ task, team, assignee, canEdit, onReschedule, onClose }) => {
  const { t, language, users } = useApp();
  useEscape(true, onClose);

  const copies = team ?? [task];
  const firstDay = copies.map(copy => copy.startDate || copy.dueDate).sort()[0];
  const lastDay = copies.map(copy => copy.dueDate).sort().at(-1)!;
  const [start, setStart] = useState(firstDay);
  const [due, setDue] = useState(lastDay);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setStart(firstDay);
    setDue(lastDay);
  }, [task.id, firstDay, lastDay]);

  const statusText = { todo: t.taskStatusTodo, in_progress: t.taskStatusInProgress, ready_for_review: t.taskStatusReview, approved: t.taskStatusApproved };
  const priority = { low: t.taskPriorityLow, medium: t.taskPriorityMedium, high: t.taskPriorityHigh, urgent: t.taskPriorityUrgent }[task.priority];
  const changed = start !== firstDay || due !== lastDay;
  const days = start && due && start <= due ? spanDays({ start: toDay(start), end: toDay(due) }) : null;
  const nameOf = (user?: User) => (user ? (language === 'km' && user.nameKm ? user.nameKm : user.name) : '');

  const changeStart = (value: string) => {
    setStart(value);
    if (value && due && value > due) setDue(value);
  };
  const changeDue = (value: string) => {
    setDue(value);
    if (value && start && value < start) setStart(value);
  };

  const save = async () => {
    if (!changed || !start || !due || saving) return;
    setSaving(true);
    try {
      await onReschedule(task, start, due, !!team);
    } finally {
      setSaving(false);
    }
  };

  const chip = 'rounded-full bg-neutral-100 px-2.5 py-1 font-semibold text-neutral-700';

  return createPortal(
    <div className="modal-overlay fixed inset-0 z-50 flex items-end justify-center bg-black/50 sm:items-stretch sm:justify-end" onClick={onClose}>
      <section
        role="dialog"
        aria-modal="true"
        aria-label={task.title}
        onClick={e => e.stopPropagation()}
        className="animate-rise max-h-[88vh] w-full overflow-y-auto rounded-t-2xl border border-neutral-200 bg-white p-5 shadow-2xl sm:max-h-none sm:w-[26rem] sm:rounded-none sm:rounded-l-2xl"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h3 className="text-base font-bold">{task.title}</h3>
            <div className="mt-2 flex flex-wrap items-center gap-2 text-xs">
              {team ? <span className={chip}>{t.teamTask} · {t.teamTaskPeople.replace('{n}', String(team.length))}</span> : <span className={chip}>{statusText[task.status]}</span>}
              <span className={chip}>{priority}</span>
              {task.module && <span className={chip}>{task.module}</span>}
              {!team && assignee && (
                <span className="inline-flex items-center gap-1.5 font-semibold text-neutral-700">
                  <Avatar name={assignee.name} avatar={assignee.avatar} className="size-5" />
                  {nameOf(assignee)}
                </span>
              )}
            </div>
          </div>
          <button onClick={onClose} aria-label={t.close} className="shrink-0 cursor-pointer rounded-lg p-1 text-neutral-400 transition-colors hover:text-black">
            <Icons.close className="size-5" />
          </button>
        </div>

        <div className="mt-3">
          <ExpandableText text={taskDescription(task.description)} lines={4} className="text-sm leading-relaxed text-neutral-600" />
        </div>

        {team && (
          <ul className="mt-4 space-y-1.5">
            {team.map(copy => {
              const person = users.find(user => user.id === copy.assignedTo);
              return (
                <li key={copy.id} className="flex items-center gap-2 text-xs">
                  <Avatar name={person?.name ?? '?'} avatar={person?.avatar} className="size-5 shrink-0" />
                  <span className="min-w-0 flex-1 truncate font-semibold">{nameOf(person) || t.ganttNobody}</span>
                  <span className="shrink-0 font-mono-numbers text-neutral-500">{copy.progress}%</span>
                  <span className="shrink-0 rounded-full bg-neutral-100 px-2 py-0.5 font-semibold text-neutral-700">{statusText[copy.status]}</span>
                </li>
              );
            })}
          </ul>
        )}

        <div className="mt-4 grid grid-cols-1 gap-3">
          <div className="block">
            <span className="mb-1 block text-xs font-bold">{t.taskStartDate}</span>
            <DatePicker value={start} disabled={!canEdit} onChange={changeStart} className={dateField} />
          </div>
          <div className="block">
            <span className="mb-1 block text-xs font-bold">{t.taskDeadline}</span>
            <DatePicker value={due} disabled={!canEdit} onChange={changeDue} className={dateField} />
          </div>
        </div>
        {days && (
          <p className="mt-2 text-[11px] text-neutral-500">
            {days} {t.ganttDaysShort} · {fromDay(toDay(start))} → {fromDay(toDay(due))}
          </p>
        )}
        {canEdit && (
          <button
            onClick={save}
            disabled={!changed || !start || !due || saving}
            className="mt-4 inline-flex h-10 w-full cursor-pointer items-center justify-center gap-2 rounded-lg bg-brand px-4 text-xs font-semibold text-white transition-all hover:bg-brand-dark disabled:cursor-default disabled:opacity-40"
          >
            {saving && <Icons.loading className="size-3.5 animate-spin" />}
            {t.ganttSaveSchedule}
          </button>
        )}
      </section>
    </div>,
    document.body
  );
};
