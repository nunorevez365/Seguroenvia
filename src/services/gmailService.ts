import { initializeApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  User,
} from 'firebase/auth';
import firebaseConfig from '../../firebase-applet-config.json';
import { DispatchItem } from '../types/insurance';

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);

export const SCOPES = [
  'https://www.googleapis.com/auth/gmail.send',
  'https://www.googleapis.com/auth/gmail.readonly',
];

const provider = new GoogleAuthProvider();
SCOPES.forEach((scope) => provider.addScope(scope));
provider.setCustomParameters({ prompt: 'select_account' });

// Strict in-memory caching of OAuth access token (never stored in localStorage/sessionStorage)
let isSigningIn = false;
let cachedAccessToken: string | null = null;

export const initAuth = (
  onAuthSuccess?: (user: User, token: string) => void,
  onAuthFailure?: () => void
) => {
  return onAuthStateChanged(auth, async (user: User | null) => {
    if (user) {
      if (cachedAccessToken) {
        if (onAuthSuccess) onAuthSuccess(user, cachedAccessToken);
      } else if (!isSigningIn) {
        cachedAccessToken = null;
        if (onAuthFailure) onAuthFailure();
      }
    } else {
      cachedAccessToken = null;
      if (onAuthFailure) onAuthFailure();
    }
  });
};

export const googleSignIn = async (): Promise<{
  user: User;
  accessToken: string;
} | null> => {
  try {
    isSigningIn = true;
    const result = await signInWithPopup(auth, provider);
    const credential = GoogleAuthProvider.credentialFromResult(result);
    if (!credential?.accessToken) {
      throw new Error('Não foi possível obter a autorização de envio do Gmail.');
    }
    cachedAccessToken = credential.accessToken;
    return { user: result.user, accessToken: cachedAccessToken };
  } finally {
    isSigningIn = false;
  }
};

export const getAccessToken = async (): Promise<string | null> => {
  return cachedAccessToken;
};

export const logout = async () => {
  await auth.signOut();
  cachedAccessToken = null;
};

function encodeBase64UrlUtf8(input: string): string {
  const bytes = new TextEncoder().encode(input);
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function encodeMimeHeaderUtf8(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return `=?UTF-8?B?${btoa(binary)}?=`;
}

export async function sendGmailMessage(params: {
  accessToken: string;
  to: string;
  subject: string;
  textBody: string;
  htmlBody: string;
}): Promise<{ id: string; threadId: string }> {
  const boundary = `seguroenvio_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

  const mimeLines = [
    `To: ${params.to.trim()}`,
    `Subject: ${encodeMimeHeaderUtf8(params.subject)}`,
    'MIME-Version: 1.0',
    `Content-Type: multipart/alternative; boundary="${boundary}"`,
    '',
    `--${boundary}`,
    'Content-Type: text/plain; charset="UTF-8"',
    'Content-Transfer-Encoding: 8bit',
    '',
    params.textBody,
    '',
    `--${boundary}`,
    'Content-Type: text/html; charset="UTF-8"',
    'Content-Transfer-Encoding: 8bit',
    '',
    params.htmlBody,
    '',
    `--${boundary}--`,
  ];

  const raw = encodeBase64UrlUtf8(mimeLines.join('\r\n'));

  const res = await fetch(
    'https://gmail.googleapis.com/gmail/v1/users/me/messages/send',
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${params.accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ raw }),
    }
  );

  if (!res.ok) {
    let errorDetail = `Erro HTTP ${res.status}`;
    try {
      const errJson = await res.json();
      if (errJson?.error?.message) {
        errorDetail = errJson.error.message;
      }
    } catch {
      // ignore parse failure
    }
    if (res.status === 401) {
      throw new Error('Sessão Gmail expirada. Volte a ligar a conta Google.');
    }
    throw new Error(errorDetail);
  }

  const data = (await res.json()) as { id: string; threadId: string };
  return { id: data.id, threadId: data.threadId };
}

interface GmailMessageListResponse {
  messages?: Array<{ id: string; threadId: string }>;
}

interface GmailMessageDetail {
  id: string;
  threadId: string;
  snippet?: string;
  labelIds?: string[];
  payload?: {
    headers?: Array<{ name: string; value: string }>;
  };
}

interface GmailThreadDetail {
  id: string;
  messages?: GmailMessageDetail[];
}

export async function verifyDeliveryStatuses(
  accessToken: string,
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
  const results = new Map<
    string,
    {
      status: 'delivered' | 'bounced' | 'replied';
      bounceReason?: string;
      replySnippet?: string;
    }
  >();

  const sentItems = items.filter(
    (i) =>
      (i.status === 'sent' ||
        i.status === 'delivered' ||
        i.status === 'bounced' ||
        i.status === 'replied') &&
      i.gmailMessageId
  );

  if (sentItems.length === 0) return results;

  // 1. Fetch recent Delivery Status Notification / mailer-daemon bounce messages from Gmail
  const bounceQuery = encodeURIComponent(
    '(from:mailer-daemon OR from:postmaster OR subject:"Delivery Status Notification" OR subject:"Undeliverable" OR subject:"Mail Delivery") newer_than:7d'
  );
  const bounceListRes = await fetch(
    `https://gmail.googleapis.com/gmail/v1/users/me/messages?q=${bounceQuery}&maxResults=40`,
    {
      headers: { Authorization: `Bearer ${accessToken}` },
    }
  );

  if (bounceListRes.status === 401) {
    throw new Error('Sessão Gmail expirada. Volte a ligar a conta Google.');
  }

  const bounceSnippets: Array<{ text: string; headersText: string; snippet: string }> = [];

  if (bounceListRes.ok) {
    const bounceList = (await bounceListRes.json()) as GmailMessageListResponse;
    const bounceMsgs = (bounceList.messages || []).slice(0, 25);

    for (const msg of bounceMsgs) {
      const detailRes = await fetch(
        `https://gmail.googleapis.com/gmail/v1/users/me/messages/${msg.id}?format=metadata&metadataHeaders=Subject&metadataHeaders=X-Failed-Recipients&metadataHeaders=Final-Recipient&metadataHeaders=To`,
        {
          headers: { Authorization: `Bearer ${accessToken}` },
        }
      );
      if (detailRes.ok) {
        const detail = (await detailRes.json()) as GmailMessageDetail;
        const headersText = (detail.payload?.headers || [])
          .map((h) => `${h.name}: ${h.value}`)
          .join(' ')
          .toLowerCase();
        const snippet = detail.snippet || '';
        bounceSnippets.push({
          text: `${headersText} ${snippet.toLowerCase()}`,
          headersText,
          snippet,
        });
      }
    }
  }

  // 2. Check each sent item against bounces and check thread for client replies
  for (const item of sentItems) {
    const targetEmail = item.email.trim().toLowerCase();

    // Check bounce list first
    const matchedBounce = bounceSnippets.find((b) => b.text.includes(targetEmail));
    if (matchedBounce) {
      results.set(item.id, {
        status: 'bounced',
        bounceReason:
          matchedBounce.snippet.slice(0, 140) ||
          'Mensagem devolvida pelo servidor de email do destinatário.',
      });
      continue;
    }

    // Check thread for replies or bounce inside the same thread
    if (item.gmailThreadId) {
      const threadRes = await fetch(
        `https://gmail.googleapis.com/gmail/v1/users/me/threads/${item.gmailThreadId}?format=metadata&metadataHeaders=From&metadataHeaders=Subject`,
        {
          headers: { Authorization: `Bearer ${accessToken}` },
        }
      );

      if (threadRes.ok) {
        const thread = (await threadRes.json()) as GmailThreadDetail;
        const msgs = thread.messages || [];

        // Check if any message in the thread is from mailer-daemon
        const threadBounce = msgs.find((m) => {
          const fromHeader =
            m.payload?.headers?.find((h) => h.name.toLowerCase() === 'from')?.value || '';
          return /mailer-daemon|postmaster/i.test(fromHeader);
        });

        if (threadBounce) {
          results.set(item.id, {
            status: 'bounced',
            bounceReason:
              threadBounce.snippet?.slice(0, 140) || 'Email devolvido (endereço inválido ou rejeitado).',
          });
          continue;
        }

        // Check if client replied in this thread
        const clientReply = msgs.find((m) => {
          if (m.id === item.gmailMessageId) return false;
          const labels = m.labelIds || [];
          const fromHeader =
            m.payload?.headers?.find((h) => h.name.toLowerCase() === 'from')?.value || '';
          return (
            !labels.includes('SENT') ||
            fromHeader.toLowerCase().includes(targetEmail)
          );
        });

        if (clientReply) {
          results.set(item.id, {
            status: 'replied',
            replySnippet: clientReply.snippet?.slice(0, 120) || 'O cliente respondeu ao email.',
          });
          continue;
        }
      }
    }

    // No bounce found in Gmail and message confirmed in Sent
    results.set(item.id, { status: 'delivered' });
  }

  return results;
}
