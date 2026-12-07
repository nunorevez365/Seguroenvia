import crypto from 'crypto';
import dns from 'dns/promises';
import http from 'http';
import net from 'net';
import path from 'path';
import { fileURLToPath } from 'url';
import express, { Request, Response, NextFunction } from 'express';
import dotenv from 'dotenv';
import nodemailer from 'nodemailer';
import { ImapFlow } from 'imapflow';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const ALLOWED_SMTP_PORTS = new Set([25, 465, 587, 2525]);
const ALLOWED_IMAP_PORTS = new Set([143, 993]);
const SESSION_TTL_MS = 4 * 60 * 60 * 1000; // 4 hours

interface MailSession {
  email: string;
  password: string;
  fromName: string;
  smtpHost: string;
  smtpPort: number;
  smtpSecure: boolean;
  imapHost: string;
  imapPort: number;
  imapSecure: boolean;
  imapVerified: boolean;
  createdAt: number;
}

// Strict in-memory session store (never persisted to disk or logged)
const sessions = new Map<string, MailSession>();

function cleanupExpiredSessions(): void {
  const now = Date.now();
  for (const [token, sess] of sessions.entries()) {
    if (now - sess.createdAt > SESSION_TTL_MS) {
      sessions.delete(token);
    }
  }
}

setInterval(cleanupExpiredSessions, 15 * 60 * 1000).unref();

function isPrivateOrReservedIp(ip: string): boolean {
  if (net.isIPv4(ip)) {
    const parts = ip.split('.').map(Number);
    if (parts.length !== 4 || parts.some((n) => Number.isNaN(n))) return true;
    const [a, b] = parts;
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true; // link-local / cloud metadata
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT
    if (a >= 224) return true; // multicast / reserved
    return false;
  }

  if (net.isIPv6(ip)) {
    const normalized = ip.toLowerCase();
    if (
      normalized === '::1' ||
      normalized === '::' ||
      normalized.startsWith('fc') ||
      normalized.startsWith('fd') ||
      normalized.startsWith('fe8') ||
      normalized.startsWith('fe9') ||
      normalized.startsWith('fea') ||
      normalized.startsWith('feb') ||
      normalized.startsWith('::ffff:127.') ||
      normalized.startsWith('::ffff:10.') ||
      normalized.startsWith('::ffff:192.168.') ||
      normalized.startsWith('::ffff:169.254.')
    ) {
      return true;
    }
    return false;
  }

  return true;
}

async function assertSafeMailHost(
  host: string,
  port: number,
  allowedPorts: Set<number>
): Promise<string> {
  const cleaned = String(host || '').trim().toLowerCase();
  if (!cleaned || cleaned.length > 253) {
    throw new Error('Servidor de email inválido.');
  }
  if (!allowedPorts.has(port)) {
    throw new Error(`Porta ${port} não permitida para servidor de email.`);
  }
  if (
    cleaned === 'localhost' ||
    cleaned.endsWith('.local') ||
    cleaned.endsWith('.internal') ||
    !/^[a-z0-9.-]+$/.test(cleaned)
  ) {
    throw new Error('Endereço do servidor de email não permitido.');
  }
  if (net.isIP(cleaned)) {
    if (isPrivateOrReservedIp(cleaned)) {
      throw new Error('Endereços de rede privada não são permitidos.');
    }
    return cleaned;
  }

  const records = await dns.lookup(cleaned, { all: true });
  if (!records || records.length === 0) {
    throw new Error(`Não foi possível resolver o servidor "${cleaned}".`);
  }
  for (const rec of records) {
    if (isPrivateOrReservedIp(rec.address)) {
      throw new Error('O servidor indicado aponta para um endereço privado bloqueado.');
    }
  }
  return cleaned;
}

async function findSameIpParentHost(host: string): Promise<string | null> {
  const lower = host.trim().toLowerCase();
  const prefixes = ['mail.', 'smtp.', 'imap.', 'webmail.'];
  let candidate: string | null = null;
  for (const prefix of prefixes) {
    if (lower.startsWith(prefix)) {
      const rest = lower.slice(prefix.length);
      if (rest.includes('.')) candidate = rest;
      break;
    }
  }
  if (!candidate) return null;
  try {
    const [origRecords, parentRecords] = await Promise.all([
      dns.lookup(lower, { all: true }),
      dns.lookup(candidate, { all: true }),
    ]);
    const origIps = new Set(origRecords.map((r) => r.address));
    const sharesIp = parentRecords.some(
      (r) => origIps.has(r.address) && !isPrivateOrReservedIp(r.address)
    );
    return sharesIp ? candidate : null;
  } catch {
    return null;
  }
}

function isHostnameIdentityError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message.toLowerCase() : String(err || '').toLowerCase();
  return (
    msg.includes('altname') ||
    msg.includes('hostname') ||
    msg.includes('verify identity') ||
    msg.includes('does not match certificate')
  );
}

function sanitizeHeaderValue(value: string): string {
  return String(value || '')
    .replace(/[\r\n]+/g, ' ')
    .trim();
}

function isValidEmailAddress(email: string): boolean {
  const cleaned = String(email || '').trim();
  if (cleaned.length > 254 || /[\r\n<>]/.test(cleaned)) return false;
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleaned);
}

function getBearerSession(req: Request): { token: string; session: MailSession } | null {
  const authHeader = req.headers.authorization || '';
  if (!authHeader.startsWith('Bearer ')) return null;
  const token = authHeader.slice(7).trim();
  if (!token) return null;
  const session = sessions.get(token);
  if (!session) return null;
  if (Date.now() - session.createdAt > SESSION_TTL_MS) {
    sessions.delete(token);
    return null;
  }
  return { token, session };
}

function createSmtpTransporter(session: MailSession) {
  const senderDomain = session.email.split('@')[1] || 'regrafeliz.pt';
  return nodemailer.createTransport({
    name: senderDomain,
    host: session.smtpHost,
    port: session.smtpPort,
    secure: session.smtpSecure,
    auth: {
      user: session.email,
      pass: session.password,
    },
    connectionTimeout: 12000,
    greetingTimeout: 10000,
    socketTimeout: 20000,
  });
}

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '2mb' }));

  // Allow Capacitor Android WebView origins explicitly (never wildcard '*')
  const ALLOWED_CAPACITOR_ORIGINS = new Set([
    'https://localhost',
    'http://localhost',
    'capacitor://localhost',
  ]);

  app.use('/api', (req: Request, res: Response, next: NextFunction) => {
    const origin = req.headers.origin;
    if (origin && ALLOWED_CAPACITOR_ORIGINS.has(origin)) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Vary', 'Origin');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    }
    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
    next();
  });

  // Non-secret server defaults for pre-filling the Regra Feliz login form
  app.get('/api/mail/defaults', (_req: Request, res: Response) => {
    res.json({
      defaultEmail: process.env.SMTP_USER || 'geral@regrafeliz.pt',
      defaultFromName:
        process.env.SMTP_FROM_NAME || 'Regra Feliz — Mediação de Seguros',
      defaultSmtpHost: process.env.SMTP_HOST || 'mail.regrafeliz.pt',
      defaultSmtpPort: Number(process.env.SMTP_PORT) || 465,
      defaultImapHost: process.env.IMAP_HOST || process.env.SMTP_HOST || 'mail.regrafeliz.pt',
      defaultImapPort: Number(process.env.IMAP_PORT) || 993,
    });
  });

  // Verify SMTP (and optionally IMAP) login directly with the mail server and issue an in-memory Bearer token
  app.post('/api/mail/login', async (req: Request, res: Response) => {
    try {
      const body = req.body as {
        email?: string;
        password?: string;
        fromName?: string;
        smtpHost?: string;
        smtpPort?: number;
        imapHost?: string;
        imapPort?: number;
      };

      const email = String(body.email || '').trim();
      const password = String(body.password || '');
      const fromName = sanitizeHeaderValue(
        body.fromName || 'Regra Feliz — Mediação de Seguros'
      );
      const smtpPort = Number(body.smtpPort) || 465;
      const imapPort = Number(body.imapPort) || 993;

      if (!isValidEmailAddress(email)) {
        res.status(400).json({ error: 'Endereço de email inválido.' });
        return;
      }
      if (!password) {
        res.status(400).json({ error: 'Introduza a palavra-passe da conta de email.' });
        return;
      }

      const defaultDomain = email.split('@')[1] || 'regrafeliz.pt';
      const smtpHostInput = String(body.smtpHost || `mail.${defaultDomain}`).trim();
      const imapHostInput = String(body.imapHost || smtpHostInput).trim();

      const safeSmtpHost = await assertSafeMailHost(
        smtpHostInput,
        smtpPort,
        ALLOWED_SMTP_PORTS
      );
      const safeImapHost = await assertSafeMailHost(
        imapHostInput,
        imapPort,
        ALLOWED_IMAP_PORTS
      );

      const candidateSession: MailSession = {
        email,
        password,
        fromName,
        smtpHost: safeSmtpHost,
        smtpPort,
        smtpSecure: smtpPort === 465,
        imapHost: safeImapHost,
        imapPort,
        imapSecure: imapPort === 993,
        imapVerified: false,
        createdAt: Date.now(),
      };

      try {
        const transporter = createSmtpTransporter(candidateSession);
        await transporter.verify();
      } catch (smtpErr: unknown) {
        if (isHostnameIdentityError(smtpErr)) {
          const parentHost = await findSameIpParentHost(candidateSession.smtpHost);
          if (parentHost) {
            candidateSession.smtpHost = parentHost;
            const retryTransporter = createSmtpTransporter(candidateSession);
            await retryTransporter.verify();
          } else {
            throw smtpErr;
          }
        } else {
          throw smtpErr;
        }
      }

      // Quick optional IMAP verification (does not fail login if IMAP uses a different host/port)
      const tryImapVerify = async (hostToTry: string): Promise<boolean> => {
        const imapClient = new ImapFlow({
          host: hostToTry,
          port: candidateSession.imapPort,
          secure: candidateSession.imapSecure,
          auth: {
            user: candidateSession.email,
            pass: candidateSession.password,
          },
          logger: false,
        });
        await imapClient.connect();
        await imapClient.logout();
        return true;
      };

      try {
        candidateSession.imapVerified = await tryImapVerify(candidateSession.imapHost);
      } catch (imapErr: unknown) {
        if (isHostnameIdentityError(imapErr)) {
          const parentImap = await findSameIpParentHost(candidateSession.imapHost);
          if (parentImap) {
            try {
              candidateSession.imapVerified = await tryImapVerify(parentImap);
              candidateSession.imapHost = parentImap;
            } catch {
              candidateSession.imapVerified = false;
            }
          } else {
            candidateSession.imapVerified = false;
          }
        } else {
          candidateSession.imapVerified = false;
        }
      }

      const sessionToken = crypto.randomBytes(32).toString('hex');
      sessions.set(sessionToken, candidateSession);

      res.json({
        sessionToken,
        email: candidateSession.email,
        fromName: candidateSession.fromName,
        smtpHost: candidateSession.smtpHost,
        smtpPort: candidateSession.smtpPort,
        imapVerified: candidateSession.imapVerified,
      });
    } catch (err: unknown) {
      const msg =
        err instanceof Error
          ? err.message
          : 'Não foi possível ligar ao servidor SMTP.';
      res.status(401).json({
        error: `Falha na ligação SMTP: ${msg}`,
      });
    }
  });

  // Send one personalized email using the authenticated SMTP session
  app.post('/api/mail/send', async (req: Request, res: Response) => {
    const auth = getBearerSession(req);
    if (!auth) {
      res.status(401).json({
        error: 'Sessão de email expirada ou inválida. Volte a ligar a conta.',
      });
      return;
    }

    try {
      const body = req.body as {
        to?: string;
        subject?: string;
        textBody?: string;
        htmlBody?: string;
      };

      const to = String(body.to || '').trim();
      const subject = sanitizeHeaderValue(body.subject || '');
      const textBody = String(body.textBody || '');
      const htmlBody = String(body.htmlBody || '');

      if (!isValidEmailAddress(to)) {
        res.status(400).json({ error: 'Endereço de email do destinatário inválido.' });
        return;
      }
      if (!subject) {
        res.status(400).json({ error: 'O assunto do email não pode estar vazio.' });
        return;
      }

      const senderDomain = auth.session.email.split('@')[1] || 'regrafeliz.pt';
      const customMessageId = `<${crypto.randomUUID()}@${senderDomain}>`;

      const transporter = createSmtpTransporter(auth.session);
      const info = await transporter.sendMail({
        from: `"${auth.session.fromName.replace(/"/g, '')}" <${auth.session.email}>`,
        to,
        subject,
        text: textBody,
        html: htmlBody || undefined,
        messageId: customMessageId,
      });

      res.json({
        messageId: info.messageId || `smtp-${Date.now()}`,
        accepted: info.accepted || [],
        rejected: info.rejected || [],
      });
    } catch (err: unknown) {
      const msg =
        err instanceof Error ? err.message : 'Erro ao enviar email pelo servidor SMTP.';
      res.status(502).json({ error: msg });
    }
  });

  // Verify bounce notices (Mailer-Daemon) and client replies via IMAP on geral@regrafeliz.pt
  app.post('/api/mail/verify-deliveries', async (req: Request, res: Response) => {
    const auth = getBearerSession(req);
    if (!auth) {
      res.status(401).json({
        error: 'Sessão de email expirada. Volte a ligar a conta.',
      });
      return;
    }

    const body = req.body as {
      items?: Array<{ id: string; email: string; sentAt?: string }>;
    };
    const items = Array.isArray(body.items) ? body.items.slice(0, 200) : [];
    if (items.length === 0) {
      res.json({ results: {} });
      return;
    }

    const imapClient = new ImapFlow({
      host: auth.session.imapHost,
      port: auth.session.imapPort,
      secure: auth.session.imapSecure,
      auth: {
        user: auth.session.email,
        pass: auth.session.password,
      },
      logger: false,
    });

    try {
      await imapClient.connect();
      const lock = await imapClient.getMailboxLock('INBOX');

      const bounceEntries: Array<{ text: string; snippet: string }> = [];
      const replySenders = new Map<string, string>();

      try {
        const sinceDate = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
        const uids = await imapClient.search({ since: sinceDate });
        const recentUids = Array.isArray(uids) ? uids.slice(-80) : [];

        if (recentUids.length > 0) {
          for await (const msg of imapClient.fetch(recentUids, {
            envelope: true,
            source: { maxLength: 6000 },
          })) {
            const fromList = msg.envelope?.from || [];
            const fromAddr = fromList
              .map((f) => (f.address || '').toLowerCase())
              .join(' ');
            const subject = String(msg.envelope?.subject || '');
            const subjectLower = subject.toLowerCase();
            const rawSnippet = msg.source
              ? msg.source.toString('utf8').slice(0, 4000)
              : '';
            const combinedLower = `${fromAddr} ${subjectLower} ${rawSnippet.toLowerCase()}`;

            const isBounce =
              fromAddr.includes('mailer-daemon') ||
              fromAddr.includes('postmaster') ||
              subjectLower.includes('delivery status notification') ||
              subjectLower.includes('undeliverable') ||
              subjectLower.includes('mail delivery') ||
              subjectLower.includes('returned mail') ||
              subjectLower.includes('failure notice');

            if (isBounce) {
              bounceEntries.push({
                text: combinedLower,
                snippet: subject || 'Mensagem devolvida pelo servidor de destino.',
              });
            } else {
              for (const f of fromList) {
                if (f.address) {
                  replySenders.set(
                    f.address.toLowerCase(),
                    subject ? `Respondeu: "${subject}"` : 'O cliente respondeu ao email.'
                  );
                }
              }
            }
          }
        }
      } finally {
        lock.release();
      }

      await imapClient.logout();

      const results: Record<
        string,
        {
          status: 'delivered' | 'bounced' | 'replied';
          bounceReason?: string;
          replySnippet?: string;
        }
      > = {};

      for (const item of items) {
        const target = String(item.email || '').trim().toLowerCase();
        if (!target) continue;

        const bounce = bounceEntries.find((b) => b.text.includes(target));
        if (bounce) {
          results[item.id] = {
            status: 'bounced',
            bounceReason: bounce.snippet,
          };
          continue;
        }

        const reply = replySenders.get(target);
        if (reply) {
          results[item.id] = {
            status: 'replied',
            replySnippet: reply,
          };
          continue;
        }

        results[item.id] = { status: 'delivered' };
      }

      res.json({ results });
    } catch (err: unknown) {
      const msg =
        err instanceof Error
          ? err.message
          : 'Não foi possível ligar por IMAP para verificar devoluções.';
      res.status(502).json({ error: `Erro IMAP: ${msg}` });
    }
  });

  app.post('/api/mail/logout', (req: Request, res: Response) => {
    const auth = getBearerSession(req);
    if (auth) {
      sessions.delete(auth.token);
    }
    res.json({ ok: true });
  });

  const httpServer = http.createServer(app);

  // Mount Vite middleware in dev, or serve static dist/ in production
  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: { server: httpServer },
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`SeguroEnvio server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
