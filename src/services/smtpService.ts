import { Capacitor, registerPlugin } from '@capacitor/core';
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

interface NativeMailPlugin {
  login(options: {
    email: string;
    password: string;
    fromName: string;
    smtpHost: string;
    smtpPort: number;
    imapHost: string;
    imapPort: number;
  }): Promise<{
    email: string;
    fromName: string;
    smtpHost: string;
    smtpPort: number;
    imapVerified: boolean;
  }>;
  send(options: {
    to: string;
    subject: string;
    textBody: string;
    htmlBody: string;
  }): Promise<{ messageId: string }>;
  verifyDeliveries(options: {
    items: Array<{ id: string; email: string; sentAt?: string }>;
  }): Promise<{
    results: Record<
      string,
      {
        status: 'delivered' | 'bounced' | 'replied';
        bounceReason?: string;
        replySnippet?: string;
      }
    >;
  }>;
  logout(): Promise<{ ok: boolean }>;
}

const NativeMail = registerPlugin<NativeMailPlugin>('NativeMail');

function isNativeAndroidMailAvailable(): boolean {
  return Capacitor.isNativePlatform() && Capacitor.isPluginAvailable('NativeMail');
}

function formatNetworkError(err: unknown, fallback: string): Error {
  const raw = err instanceof Error ? err.message : String(err || '');
  if (!raw) return new Error(fallback);
  if (/failed to fetch|networkerror|load failed/i.test(raw)) {
    if (Capacitor.isNativePlatform()) {
      return new Error(
        'O plugin nativo SMTP não está ativo nesta versão do APK. Gere um novo APK atualizado no Codemagic.io.'
      );
    }
    return new Error(
      'Não foi possível comunicar com o servidor da aplicação. Verifique a ligação à internet e tente novamente.'
    );
  }
  return new Error(raw);
}

// Strict in-memory session state (never persisted to localStorage or sessionStorage)
let smtpSessionToken: string | null = null;
let smtpAccount: SmtpAccountInfo | null = null;

export function getSmtpSession(): {
  token: string | null;
  account: SmtpAccountInfo | null;
} {
  return { token: smtpSessionToken, account: smtpAccount };
}

export async function fetchMailDefaults(): Promise<SmtpDefaults> {
  const fallback: SmtpDefaults = {
    defaultEmail: 'geral@regrafeliz.pt',
    defaultFromName: 'Regra Feliz — Mediação de Seguros',
    defaultSmtpHost: 'mail.regrafeliz.pt',
    defaultSmtpPort: 465,
    defaultImapHost: 'mail.regrafeliz.pt',
    defaultImapPort: 993,
  };

  if (Capacitor.isNativePlatform()) {
    return fallback;
  }

  try {
    const res = await fetch(apiUrl('/api/mail/defaults'));
    if (res.ok) {
      return (await res.json()) as SmtpDefaults;
    }
  } catch {
    // Fallback to Regra Feliz defaults
  }
  return fallback;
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
  if (isNativeAndroidMailAvailable()) {
    try {
      const data = await NativeMail.login(params);
      smtpSessionToken = 'native-android-session';
      smtpAccount = {
        email: data.email || params.email,
        fromName: data.fromName || params.fromName,
        smtpHost: data.smtpHost || params.smtpHost,
        smtpPort: data.smtpPort || params.smtpPort,
        imapVerified: Boolean(data.imapVerified),
      };
      return smtpAccount;
    } catch (err: unknown) {
      throw formatNetworkError(err, 'Não foi possível ligar ao servidor SMTP.');
    }
  }

  try {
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
  } catch (err: unknown) {
    throw formatNetworkError(err, 'Não foi possível ligar à conta SMTP.');
  }
}

export async function logoutSmtpAccount(): Promise<void> {
  const token = smtpSessionToken;
  smtpSessionToken = null;
  smtpAccount = null;

  if (isNativeAndroidMailAvailable()) {
    try {
      await NativeMail.logout();
    } catch {
      // ignore error on logout
    }
    return;
  }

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
    throw new Error('Sessão SMTP expirada. Volte a ligar a conta de email.');
  }

  if (isNativeAndroidMailAvailable()) {
    try {
      const data = await NativeMail.send(params);
      return { id: data.messageId || `smtp-${Date.now()}` };
    } catch (err: unknown) {
      const formatted = formatNetworkError(err, 'Erro ao enviar email pelo servidor SMTP.');
      if (formatted.message.includes('expirada')) {
        smtpSessionToken = null;
        smtpAccount = null;
      }
      throw formatted;
    }
  }

  try {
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
  } catch (err: unknown) {
    throw formatNetworkError(err, 'Erro ao enviar email pelo servidor SMTP.');
  }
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
    throw new Error('Sessão expirada. Volte a ligar a conta de email.');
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

  if (isNativeAndroidMailAvailable()) {
    try {
      const data = await NativeMail.verifyDeliveries({ items: payloadItems });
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
    } catch (err: unknown) {
      const formatted = formatNetworkError(err, 'Erro ao verificar devoluções por IMAP.');
      if (formatted.message.includes('expirada')) {
        smtpSessionToken = null;
        smtpAccount = null;
      }
      throw formatted;
    }
  }

  try {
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
  } catch (err: unknown) {
    throw formatNetworkError(err, 'Erro ao verificar devoluções por IMAP.');
  }
}
