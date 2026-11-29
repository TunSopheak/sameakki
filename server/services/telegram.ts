import { timingSafeEqual } from 'node:crypto';

/**
 * Optional Telegram messages. Everything here does nothing unless TELEGRAM_BOT_TOKEN is set, so the app works the same without it.
 *
 * How a person connects: Sameakki makes a one-time link  https://t.me/<bot>?start=<token>.
 * Pressing Start in Telegram makes Telegram call our webhook with "/start <token>", and we store the chat id.
 * Messages go to that chat id. The person can disconnect at any time.
 */

const env = () => process.env;

export const telegramConfigured = () => !!env().TELEGRAM_BOT_TOKEN;
export const telegramBotUsername = () => (env().TELEGRAM_BOT_USERNAME ?? '').replace(/^@/, '');

/** Webhook calls must carry the secret we gave Telegram when registering the webhook. */
export function webhookSecretValid(received: string | undefined): boolean {
  const secret = env().TELEGRAM_WEBHOOK_SECRET;
  if (!secret || !received) return false;
  const a = Buffer.from(secret);
  const b = Buffer.from(received);
  return a.length === b.length && timingSafeEqual(a, b);
}

export type SendResult = { ok: true } | { ok: false; /** The person stopped the bot or deleted the chat, so trying again is pointless */ gone: boolean; reason: string };

/** Sends a text message. It never throws, and it logs why a message failed (never the token). */
export async function sendTelegramResult(chatId: string, text: string): Promise<SendResult> {
  const token = env().TELEGRAM_BOT_TOKEN;
  if (!token) return { ok: false, gone: false, reason: 'not configured' };
  try {
    const res = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ chat_id: chatId, text, disable_web_page_preview: true }),
      signal: AbortSignal.timeout(8000),
    });
    if (res.ok) return { ok: true };
    const body = (await res.json().catch(() => ({}))) as { description?: string };
    const reason = `${res.status} ${body.description ?? ''}`.trim();
    console.warn(`[telegram] message was not sent: ${reason}`);
    // 403: blocked the bot or the account is gone. 400 "chat not found": the chat no longer exists.
    return { ok: false, gone: res.status === 403 || (res.status === 400 && /chat not found/i.test(reason)), reason };
  } catch (err) {
    const reason = (err as Error).name === 'TimeoutError' ? 'timed out' : (err as Error).message;
    console.warn(`[telegram] message was not sent: ${reason}`);
    return { ok: false, gone: false, reason };
  }
}

/** Sends a text message. Returns false when it could not be sent. It never throws. */
export async function sendTelegram(chatId: string, text: string): Promise<boolean> {
  return (await sendTelegramResult(chatId, text)).ok;
}

/** The token in "/start <token>" (people may also press the Start button, which sends the same text) */
export function startToken(text: string | undefined): string | null {
  const match = text?.trim().match(/^\/start(?:@\w+)?\s+([A-Za-z0-9_-]{16,64})$/);
  return match ? match[1] : null;
}

export const isStop = (text: string | undefined) => /^\/stop(?:@\w+)?$/.test(text?.trim() ?? '');

export type TelegramLanguage = 'km' | 'en';

/** The poke message, in the language the person chose */
export function pokeMessage(args: { from: string; group: string; streak: number; language: TelegramLanguage; appUrl?: string }): string {
  const text =
    args.language === 'km'
      ? args.streak > 0
        ? `👋 ${args.from} បាន Poke អ្នកក្នុង «${args.group}»។ អ្នកមិនទាន់បង្ហោះ ToDo ថ្ងៃនេះទេ។ បង្ហោះឥឡូវ ដើម្បីរក្សា 🔥 ${args.streak} ថ្ងៃ!`
        : `👋 ${args.from} បាន Poke អ្នកក្នុង «${args.group}»។ អ្នកមិនទាន់បង្ហោះ ToDo ថ្ងៃនេះទេ។ បង្ហោះឥឡូវ ដើម្បីចាប់ផ្តើម 🔥 ថ្មី!`
      : args.streak > 0
        ? `👋 ${args.from} poked you in "${args.group}". You have not posted your ToDo today. Post now to keep your 🔥 ${args.streak}-day streak!`
        : `👋 ${args.from} poked you in "${args.group}". You have not posted your ToDo today. Post now to start a new 🔥 streak!`;
  return [text, args.appUrl].filter(Boolean).join('\n\n');
}

export interface ReminderItem {
  type: 'task_due_soon' | 'task_overdue';
  title: string;
  dueDate: string;
}

const REMINDER_LIMIT = 10;

/** One message that lists everything that needs the person's attention, so a busy week is not ten separate pings. */
export function reminderMessage(items: ReminderItem[], language: TelegramLanguage, appUrl?: string): string {
  const km = language === 'km';
  const section = (type: ReminderItem['type'], heading: string) => {
    const rows = items.filter(item => item.type === type).sort((a, b) => a.dueDate.localeCompare(b.dueDate));
    return rows.length ? [heading, ...rows.map(item => `• ${item.title} (${item.dueDate})`)] : [];
  };
  const lines = [
    km ? '⏰ ការរំលឹកកិច្ចការ' : '⏰ Task reminder',
    '',
    ...section('task_overdue', km ? '🔴 ហួសថ្ងៃកំណត់' : '🔴 Overdue'),
    ...(items.some(i => i.type === 'task_overdue') && items.some(i => i.type === 'task_due_soon') ? [''] : []),
    ...section('task_due_soon', km ? '🟡 ជិតដល់ថ្ងៃកំណត់' : '🟡 Due soon'),
  ];
  // Keep the message short: the rest are in the app
  const body = lines.filter(line => line.startsWith('•')).length > REMINDER_LIMIT ? trimBullets(lines, REMINDER_LIMIT, km) : lines;
  return (appUrl ? [...body, '', appUrl] : body).join('\n');
}

function trimBullets(lines: string[], limit: number, km: boolean): string[] {
  let seen = 0;
  const total = lines.filter(line => line.startsWith('•')).length;
  const kept = lines.filter(line => !line.startsWith('•') || ++seen <= limit);
  const more = total - limit;
  return [...kept, '', km ? `… និង ${more} ទៀតក្នុងកម្មវិធី` : `… and ${more} more in the app`];
}

/** What is not sent to Telegram as its own message: reactions are too many, reminders go out as one list (reminderMessage), and a password reset stays in the app. */
export const NOT_FOR_TELEGRAM: readonly string[] = ['poke', 'daily_reaction', 'task_due_soon', 'task_overdue', 'password_reset'];

/** One notification as a Telegram message: the same words as the bell, plus the leader's note and a link. */
export function notificationMessage(view: { text: string; note?: string }, appUrl?: string): string {
  return [view.text, view.note ? `“${view.note}”` : '', appUrl].filter(Boolean).join('\n');
}
