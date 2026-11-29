import type { Queryable } from '../db';
import type { NotificationType } from '../../shared/types';
import { describeNotification } from '../../shared/notificationText';
import { getDb } from '../db';
import { NOT_FOR_TELEGRAM, notificationMessage, reminderMessage, sendTelegramResult, telegramConfigured, type ReminderItem, type TelegramLanguage } from './telegram';
import { TIME_ZONE } from './time';

const KEEP_DAYS = 60;

interface NewNotification {
  userId: string;
  type: NotificationType;
  groupId?: string;
  targetId?: string;
  actorName?: string;
  params?: Record<string, string | undefined>;
  dedupeKey?: string;
}

export async function notify(db: Queryable, n: NewNotification) {
  const params = Object.fromEntries(Object.entries(n.params ?? {}).filter(([, v]) => v !== undefined && v !== ''));
  await db.query(
    `INSERT INTO notifications (user_id, type, group_id, target_id, actor_name, params, dedupe_key)
     VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7)
     ON CONFLICT DO NOTHING`,
    [n.userId, n.type, n.groupId ?? null, n.targetId ?? null, n.actorName ?? null, JSON.stringify(params), n.dedupeKey ?? null]
  );
  // The same notification also goes to the person's Telegram, if they connected it. Never fails the work.
  // Inside a transaction it waits for the commit, so nobody is told about something that was rolled back.
  const send = () => toTelegram(n.userId, n.type, n.actorName, params as Record<string, string>);
  if (db.afterCommit) db.afterCommit(send);
  else void send().catch(err => console.warn('[telegram] notification failed:', (err as Error).message));
}

interface TelegramTarget {
  chatId: string;
  language: TelegramLanguage;
}

/** Where to send this person's Telegram messages, or null when they did not connect it or want only pokes. */
async function telegramTarget(db: Queryable, userId: string): Promise<TelegramTarget | null> {
  const { rows } = await db.query('SELECT telegram_chat_id, telegram_language, telegram_all FROM users WHERE id = $1 AND is_active = 1', [userId]);
  const row = rows[0];
  if (!row?.telegram_chat_id || !row.telegram_all) return null;
  return { chatId: row.telegram_chat_id, language: row.telegram_language as TelegramLanguage };
}

/** Sends one message. When the person has stopped the bot, the link is removed so we stop trying. */
async function deliver(db: Queryable, userId: string, chatId: string, text: string) {
  const result = await sendTelegramResult(chatId, text);
  if (!result.ok && result.gone) {
    await db.query('UPDATE users SET telegram_chat_id = NULL WHERE id = $1 AND telegram_chat_id = $2', [userId, chatId]);
    console.warn('[telegram] a person stopped the bot, so their Telegram was disconnected');
  }
}

async function toTelegram(userId: string, type: NotificationType, actorName: string | undefined, params: Record<string, string>) {
  if (!telegramConfigured() || NOT_FOR_TELEGRAM.includes(type)) return;
  const db = await getDb();
  const target = await telegramTarget(db, userId);
  if (!target) return;
  const view = describeNotification({ type, actorName: actorName ?? '', params }, target.language);
  await deliver(db, userId, target.chatId, notificationMessage(view, process.env.APP_URL));
}

export async function notifyComment(db: Queryable, n: Omit<NewNotification, 'type'> & { targetId: string }) {
  const params = Object.fromEntries(Object.entries(n.params ?? {}).filter(([, v]) => v !== undefined && v !== ''));
  const { rows } = await db.query(
    `UPDATE notifications SET actor_name = $3, params = $4::jsonb, created_at = now()
      WHERE user_id = $1 AND type = 'comment_added' AND target_id = $2 AND read_at IS NULL
      RETURNING id`,
    [n.userId, n.targetId, n.actorName ?? null, JSON.stringify(params)]
  );
  if (!rows[0]) await notify(db, { ...n, type: 'comment_added' });
}

export async function groupLeadIds(db: Queryable, groupId: string, exceptUserId: string): Promise<string[]> {
  const { rows } = await db.query(
    `SELECT DISTINCT u.id
       FROM group_members m
       JOIN users u ON u.id = m.user_id AND u.is_active = 1
       JOIN groups g ON g.id = m.group_id
      WHERE m.group_id = $1 AND u.id <> $2 AND (u.id = g.leader_id OR u.role = 'team_lead')`,
    [groupId, exceptUserId]
  );
  return rows.map(r => r.id as string);
}

interface NewReminder {
  user_id: string;
  type: string;
  params: Record<string, string> | string;
}

/**
 * Makes the reminders that are missing and returns only the new ones (a reminder is made once, thanks to its dedupe key).
 * A person is `userId`, or null for everyone who connected Telegram.
 */
async function insertReminders(db: Queryable, userId: string | null): Promise<NewReminder[]> {
  const onlyTelegram = userId === null;
  const tasks = await db.query<NewReminder>(
    `INSERT INTO notifications (user_id, type, group_id, target_id, params, dedupe_key)
     SELECT t.assigned_to,
            CASE WHEN t.due_date < d.today THEN 'task_overdue' ELSE 'task_due_soon' END,
            t.group_id, t.id::text,
            jsonb_build_object('title', t.title, 'dueDate', t.due_date::text),
            CASE WHEN t.due_date < d.today THEN 'overdue:' ELSE 'soon:' END || t.id::text || ':' || t.due_date::text
       FROM tasks t
       JOIN groups g ON g.id = t.group_id AND g.is_active = 1
       JOIN group_members m ON m.group_id = t.group_id AND m.user_id = t.assigned_to
       JOIN users u ON u.id = t.assigned_to AND u.is_active = 1
      CROSS JOIN (SELECT (now() AT TIME ZONE $2)::date AS today) d
      WHERE ($1::uuid IS NULL OR t.assigned_to = $1::uuid)
        AND (NOT $3::boolean OR u.telegram_chat_id IS NOT NULL)
        AND t.is_active = 1 AND t.status IN ('todo', 'in_progress')
        AND t.due_date <= d.today + 1
        AND t.due_date >= d.today - 7
     ON CONFLICT DO NOTHING
     RETURNING user_id, type, params`,
    [userId, TIME_ZONE, onlyTelegram]
  );

  const plans = await db.query<NewReminder>(
    `INSERT INTO notifications (user_id, type, params, dedupe_key)
     SELECT u.id, 'plan_expiring',
            jsonb_build_object('expiresAt', (u.expires_at AT TIME ZONE $2)::date::text),
            'plan:' || (u.expires_at AT TIME ZONE $2)::date::text
       FROM users u
      WHERE ($1::uuid IS NULL OR u.id = $1::uuid)
        AND (NOT $3::boolean OR u.telegram_chat_id IS NOT NULL)
        AND u.is_active = 1 AND u.role = 'team_lead' AND u.expires_at IS NOT NULL
        AND u.expires_at > now() AND u.expires_at <= now() + interval '7 days'
     ON CONFLICT DO NOTHING
     RETURNING user_id, type, params`,
    [userId, TIME_ZONE, onlyTelegram]
  );
  return [...tasks.rows, ...plans.rows];
}

/** Reminders for one person, made when they open their notifications (the sweep below covers everyone else). */
export async function syncReminders(db: Queryable, userId: string) {
  await insertReminders(db, userId);
  await db.query(`DELETE FROM notifications WHERE user_id = $1 AND created_at < now() - ($2 || ' days')::interval`, [
    userId,
    String(KEEP_DAYS),
  ]);
}

const asParams = (params: NewReminder['params']): Record<string, string> => (typeof params === 'string' ? JSON.parse(params) : params ?? {});

/** One Telegram message per person for the new reminders: a list of tasks, plus a plan notice if there is one. */
async function sendReminders(db: Queryable, reminders: NewReminder[]) {
  const byPerson = new Map<string, NewReminder[]>();
  for (const reminder of reminders) byPerson.set(reminder.user_id, [...(byPerson.get(reminder.user_id) ?? []), reminder]);

  for (const [userId, list] of byPerson) {
    const target = await telegramTarget(db, userId);
    if (!target) continue;
    const items: ReminderItem[] = list
      .filter(r => r.type === 'task_due_soon' || r.type === 'task_overdue')
      .map(r => ({ type: r.type as ReminderItem['type'], title: asParams(r.params).title ?? '', dueDate: asParams(r.params).dueDate ?? '' }));
    if (items.length > 0) await deliver(db, userId, target.chatId, reminderMessage(items, target.language, process.env.APP_URL));
    for (const plan of list.filter(r => r.type === 'plan_expiring')) {
      const view = describeNotification({ type: 'plan_expiring', actorName: '', params: asParams(plan.params) }, target.language);
      await deliver(db, userId, target.chatId, notificationMessage(view, process.env.APP_URL));
    }
  }
}

// Reminders go out in the daytime only (Cambodia time), so nobody is woken by a deadline.
const FIRST_HOUR = 7;
const LAST_HOUR = 20;

const localHour = (moment: Date) => Number(new Intl.DateTimeFormat('en-GB', { timeZone: TIME_ZONE, hour: '2-digit', hourCycle: 'h23' }).format(moment));
export const inReminderHours = (moment: Date = new Date()) => {
  const hour = localHour(moment);
  return hour >= FIRST_HOUR && hour <= LAST_HOUR;
};

/** Makes reminders for everyone who connected Telegram and sends them. Safe to run often: a reminder is sent once. */
export async function sweepReminders(moment: Date = new Date()): Promise<number> {
  if (!telegramConfigured() || !inReminderHours(moment)) return 0;
  const db = await getDb();
  const fresh = await insertReminders(db, null);
  await sendReminders(db, fresh);
  return fresh.length;
}

const SWEEP_EVERY_MS = 15 * 60_000;

/** Checks for reminders every 15 minutes while the server runs. */
export function startReminderSweep(): () => void {
  if (!telegramConfigured()) return () => undefined;
  let running = false;
  const run = async () => {
    if (running) return;
    running = true;
    try {
      const count = await sweepReminders();
      if (count > 0) console.log(`[reminders] ${count} new reminders`);
    } catch (err) {
      console.warn('[reminders] sweep failed:', (err as Error).message);
    } finally {
      running = false;
    }
  };
  const first = setTimeout(run, 60_000);
  const timer = setInterval(run, SWEEP_EVERY_MS);
  first.unref();
  timer.unref();
  return () => {
    clearTimeout(first);
    clearInterval(timer);
  };
}
