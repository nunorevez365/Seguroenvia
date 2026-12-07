import { AntiSpamRules, DispatchItem, SentHistoryEntry } from '../types/insurance';

export const DEFAULT_ANTI_SPAM_RULES: AntiSpamRules = {
  minDelaySeconds: 8,
  maxDelaySeconds: 15,
  maxPerHour: 40,
  maxPerDay: 150,
  cooldownEvery: 25,
  cooldownSeconds: 60,
  duplicateWindowDays: 7,
  businessHoursOnly: false,
  businessStartHour: 8,
  businessEndHour: 20,
  autoPauseOnErrors: 3,
  blockedEmails: [],
};

export function computeDispatchFingerprint(item: DispatchItem): string {
  const email = item.email.trim().toLowerCase();
  const refs = item.records
    .map(
      (r) =>
        `${r.referencia || r.matricula || r.descricao}:${r.dataInicio}:${r.total.toFixed(2)}`
    )
    .sort()
    .join('|');
  return `${email}__${refs}`;
}

export function findRecentDuplicate(
  item: DispatchItem,
  history: SentHistoryEntry[],
  windowDays: number
): SentHistoryEntry | null {
  if (windowDays <= 0) return null;
  const fp = computeDispatchFingerprint(item);
  const cutoff = Date.now() - windowDays * 24 * 60 * 60 * 1000;
  return (
    history.find((entry) => {
      const ts = new Date(entry.sentAt).getTime();
      return entry.fingerprint === fp && !Number.isNaN(ts) && ts >= cutoff;
    }) || null
  );
}

export function getQuotaUsage(history: SentHistoryEntry[]): {
  sentLastHour: number;
  sentToday: number;
} {
  const now = Date.now();
  const oneHourAgo = now - 60 * 60 * 1000;
  const todayStart = new Date();
  todayStart.setHours(0, 0, 0, 0);
  const todayStartMs = todayStart.getTime();

  let sentLastHour = 0;
  let sentToday = 0;

  for (const entry of history) {
    const ts = new Date(entry.sentAt).getTime();
    if (Number.isNaN(ts)) continue;
    if (ts >= oneHourAgo) sentLastHour += 1;
    if (ts >= todayStartMs) sentToday += 1;
  }

  return { sentLastHour, sentToday };
}

export function isWithinBusinessHours(rules: AntiSpamRules): boolean {
  if (!rules.businessHoursOnly) return true;
  const hour = new Date().getHours();
  return hour >= rules.businessStartHour && hour < rules.businessEndHour;
}

export function isEmailBlocked(email: string, rules: AntiSpamRules): boolean {
  const clean = email.trim().toLowerCase();
  return rules.blockedEmails.some((b) => b.trim().toLowerCase() === clean);
}

export function getRandomHumanDelaySeconds(rules: AntiSpamRules): number {
  const min = Math.max(2, Math.min(rules.minDelaySeconds, rules.maxDelaySeconds));
  const max = Math.max(min, rules.maxDelaySeconds);
  return Math.floor(Math.random() * (max - min + 1)) + min;
}

export function getSpamContentWarnings(subject: string, textBody: string): string[] {
  const warnings: string[] = [];
  const trimmedSubj = subject.trim();
  const letters = trimmedSubj.replace(/[^a-zA-ZÀ-ÿ]/g, '');
  if (letters.length >= 10 && letters === letters.toUpperCase()) {
    warnings.push('O assunto está todo em MAIÚSCULAS (aumenta o risco de filtro de spam).');
  }
  if (/!{2,}/.test(trimmedSubj) || /!{3,}/.test(textBody)) {
    warnings.push('Evite múltiplos pontos de exclamação (!!) no assunto ou corpo do email.');
  }
  if (/(grátis|gratis|clique já|oferta imperdível|ganhe dinheiro)/i.test(`${trimmedSubj} ${textBody}`)) {
    warnings.push('O texto contém expressões promocionais frequentemente marcadas como spam.');
  }
  return warnings;
}
