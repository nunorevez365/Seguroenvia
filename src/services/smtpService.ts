import { DispatchItem } from '../types/insurance';

const API_BASE = (import.meta.env.VITE_API_BASE_URL || '').replace(/\/+$/, '');

function apiUrl(path: string): string {
  return `${API_BASE}${path}`;
}

export interface SmtpAccountInfo {
  email: string;
  fromName: string;
  smtpHost: string;
  smtpPort: number;
  imapVerified: boolean;
}

export interface SmtpDefaults {
  defaultEmail: string;
  defaultFromName: string;
  defaultSmtpHost: string;
  defaultSmtpPort: number;
  defaultImapHost: string;
  defaultImapPort: number;
}

// Strict in-memory Bearer token (never persisted to localStorage or sessionStorage)
let smtpSessionToken: string | null = null;
let smtpAccount: SmtpAccountInfo | null = null;

export function getSmtpSession(): {
  token: string | null;
  account: SmtpAccountInfo | null;
} {
  return { token: smtpSessionToken, account: smtpAccount };
}

export async function fetchMailDefaults(): Promise<SmtpDefaults> {
  try {
    const res = await fetch(apiUrl('/api/mail/defaults'));
    if (res.ok) {
      return (await res.json()) as SmtpDefaults;
    }
  } catch {
    // Fallback to Regra Feliz defaults
  }
  return {
    defaultEmail: 'geral@regrafeliz.pt',
    defaultFromName: 'Regra Feliz — Mediação de Seguros',
    defaultSmtpHost: 'mail.regrafeliz.pt',
    defaultSmtpPort: 465,
    defaultImapHost: 'mail.regrafeliz.pt',
    defaultImapPort: 993,
  };
}

export async function loginSmtpAccount(params: {
  email: string;
  password: string;
  fromName: string;
  smtpHost: string;
  smtpPort: number;
  imapHost: string;
  imapPort: number;
}): Promise<SmtpAccountInfo> {
  const res = await fetch(apiUrl('/api/mail/login'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  });

  const data = (await res.json()) as {
    sessionToken?: string;
    email?: string;
    fromName?: string;
    smtpHost?: string;
    smtpPort?: number;
    imapVerified?: boolean;
    error?: string;
  };

  if (!res.ok || !data.sessionToken || !data.email) {
    throw new Error(data.error || 'Não foi possível ligar à conta SMTP.');
  }

  smtpSessionToken = data.sessionToken;
  smtpAccount = {
    email: data.email,
    fromName: data.fromName || params.fromName,
    smtpHost: data.smtpHost || params.smtpHost,
    smtpPort: data.smtpPort || params.smtpPort,
    imapVerified: Boolean(data.imapVerified),
  };

  return smtpAccount;
}

export async function logoutSmtpAccount(): Promise<void> {
  const token = smtpSessionToken;
  smtpSessionToken = null;
  smtpAccount = null;

  if (token) {
    try {
      await fetch(apiUrl('/api/mail/logout'), {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      });
    } catch {
      // ignore network error on logout
    }
  }
}

export async function sendSmtpMessage(params: {
  to: string;
  subject: string;
  textBody: string;
  htmlBody: string;
}): Promise<{ id: string }> {
  if (!smtpSessionToken) {
    throw new Error('Sessão SMTP expirada. Volte a ligar a conta geral@regrafeliz.pt.');
  }

  const res = await fetch(apiUrl('/api/mail/send'), {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${smtpSessionToken}`,
    },
    body: JSON.stringify(params),
  });

  const data = (await res.json()) as { messageId?: string; error?: string };

  if (!res.ok) {
    if (res.status === 401) {
      smtpSessionToken = null;
      smtpAccount = null;
    }
    throw new Error(data.error || `Erro HTTP ${res.status} no envio SMTP.`);
  }

  return { id: data.messageId || `smtp-${Date.now()}` };
}

export async function verifySmtpDeliveries(
  items: DispatchItem[]
): Promise<
  Map<
    string,
    {
      status: 'delivered' | 'bounced' | 'replied';
      bounceReason?: string;
      replySnippet?: string;
    }
  >
> {
  if (!smtpSessionToken) {
    throw new Error('Sessão expirada. Volte a ligar a conta geral@regrafeliz.pt.');
  }

  const payloadItems = items
    .filter(
      (i) =>
        i.status === 'sent' ||
        i.status === 'delivered' ||
        i.status === 'bounced' ||
        i.status === 'replied'
    )
    .map((i) => ({
      id: i.id,
      email: i.email,
      sentAt: i.sentAt,
    }));

  const res = await fetch(apiUrl('/api/mail/verify-deliveries'), {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${smtpSessionToken}`,
    },
    body: JSON.stringify({ items: payloadItems }),
  });

  const data = (await res.json()) as {
    results?: Record<
      string,
      {
        status: 'delivered' | 'bounced' | 'replied';
        bounceReason?: string;
        replySnippet?: string;
      }
    >;
    error?: string;
  };

  if (!res.ok) {
    if (res.status === 401) {
      smtpSessionToken = null;
      smtpAccount = null;
    }
    throw new Error(data.error || 'Erro ao verificar devoluções por IMAP.');
  }

  const map = new Map<
    string,
    {
      status: 'delivered' | 'bounced' | 'replied';
      bounceReason?: string;
      replySnippet?: string;
    }
  >();

  if (data.results) {
    for (const [id, result] of Object.entries(data.results)) {
      map.set(id, result);
    }
  }
  return map;
}
