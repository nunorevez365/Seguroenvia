import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as XLSX from 'xlsx';
import { User } from 'firebase/auth';
import {
  FileSpreadsheet,
  FileText,
  Send,
  Settings,
  Users,
} from 'lucide-react';
import {
  AntiSpamRules,
  ClientContact,
  ColumnMapping,
  DispatchItem,
  DispatchLogEntry,
  EmailTemplateConfig,
  InsuranceRecord,
  RawSheetPreview,
  SentHistoryEntry,
} from './types/insurance';
import {
  computeDispatchFingerprint,
  DEFAULT_ANTI_SPAM_RULES,
  findRecentDuplicate,
  getQuotaUsage,
  getRandomHumanDelaySeconds,
  isEmailBlocked,
  isWithinBusinessHours,
} from './utils/antiSpam';
import {
  buildRecordsFromRows,
  detectColumnMapping,
  extractSheetRows,
  generateSampleRecords,
  isValidEmail,
  matchContactEmail,
  normalizeName,
  parseExcelFile,
} from './utils/excelParser';
import {
  buildDispatchQueue,
  DEFAULT_TEMPLATES,
  renderSingleRecordEmail,
} from './utils/templates';
import {
  getAccessToken,
  googleSignIn,
  initAuth,
  logout,
  sendGmailMessage,
  verifyDeliveryStatuses,
} from './services/gmailService';
import {
  fetchMailDefaults,
  loginSmtpAccount,
  logoutSmtpAccount,
  sendSmtpMessage,
  SmtpAccountInfo,
  verifySmtpDeliveries,
} from './services/smtpService';
import { ImportTab } from './components/ImportTab';
import { DispatchTab, MailProviderMode } from './components/DispatchTab';
import { TemplatesTab } from './components/TemplatesTab';
import { ContactsTab } from './components/ContactsTab';
import {
  defaultsToSavedConfig,
  SavedSmtpConfig,
  SettingsTab,
} from './components/SettingsTab';
import { EmailPreviewModal } from './components/EmailPreviewModal';
import {
  AndroidInstallModal,
  OfflineIndicator,
} from './components/PWAInstallModal';

type TabId = 'importar' | 'envios' | 'modelos' | 'contactos' | 'configuracoes';

const STORAGE_CONTACTS = 'seguroenvio_contacts_v1';
const STORAGE_TEMPLATES = 'seguroenvio_templates_v2';
const STORAGE_SMTP_CONFIG = 'seguroenvio_smtp_config_v1';
const STORAGE_ANTISPAM = 'seguroenvio_antispam_v1';
const STORAGE_SENT_HISTORY = 'seguroenvio_sent_history_v1';

const FALLBACK_SMTP_CONFIG: SavedSmtpConfig = {
  email: 'geral@regrafeliz.pt',
  fromName: 'Regra Feliz — Mediação de Seguros',
  smtpHost: 'mail.regrafeliz.pt',
  smtpPort: 465,
  imapHost: 'mail.regrafeliz.pt',
  imapPort: 993,
};

function loadStoredSmtpConfig(): SavedSmtpConfig | null {
  try {
    const raw = localStorage.getItem(STORAGE_SMTP_CONFIG);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<SavedSmtpConfig>;
    return {
      email: parsed.email || FALLBACK_SMTP_CONFIG.email,
      fromName: parsed.fromName || FALLBACK_SMTP_CONFIG.fromName,
      smtpHost: parsed.smtpHost || FALLBACK_SMTP_CONFIG.smtpHost,
      smtpPort: Number(parsed.smtpPort) || FALLBACK_SMTP_CONFIG.smtpPort,
      imapHost: parsed.imapHost || FALLBACK_SMTP_CONFIG.imapHost,
      imapPort: Number(parsed.imapPort) || FALLBACK_SMTP_CONFIG.imapPort,
    };
  } catch {
    return null;
  }
}

function loadStoredContacts(): ClientContact[] {
  try {
    const raw = localStorage.getItem(STORAGE_CONTACTS);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function loadStoredTemplates(): EmailTemplateConfig {
  try {
    const raw = localStorage.getItem(STORAGE_TEMPLATES);
    if (!raw) return DEFAULT_TEMPLATES;
    return { ...DEFAULT_TEMPLATES, ...JSON.parse(raw) };
  } catch {
    return DEFAULT_TEMPLATES;
  }
}

function loadStoredAntiSpam(): AntiSpamRules {
  try {
    const raw = localStorage.getItem(STORAGE_ANTISPAM);
    if (!raw) return DEFAULT_ANTI_SPAM_RULES;
    return { ...DEFAULT_ANTI_SPAM_RULES, ...JSON.parse(raw) };
  } catch {
    return DEFAULT_ANTI_SPAM_RULES;
  }
}

function loadStoredSentHistory(): SentHistoryEntry[] {
  try {
    const raw = localStorage.getItem(STORAGE_SENT_HISTORY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function formatNowTime(): string {
  return new Date().toLocaleTimeString('pt-PT', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export default function App() {
  const [activeTab, setActiveTab] = useState<TabId>('importar');
  const [showAndroidModal, setShowAndroidModal] = useState(false);

  // Persistent non-sensitive settings (credentials & tokens stay strictly in memory)
  const [contacts, setContacts] = useState<ClientContact[]>(loadStoredContacts);
  const [templates, setTemplates] = useState<EmailTemplateConfig>(loadStoredTemplates);
  const [antiSpamRules, setAntiSpamRules] = useState<AntiSpamRules>(loadStoredAntiSpam);
  const [sentHistory, setSentHistory] = useState<SentHistoryEntry[]>(loadStoredSentHistory);

  // Excel import state
  const workbookRef = useRef<XLSX.WorkBook | null>(null);
  const [fileName, setFileName] = useState<string | null>(null);
  const [rawPreview, setRawPreview] = useState<RawSheetPreview | null>(null);
  const [columnMapping, setColumnMapping] = useState<ColumnMapping | null>(null);
  const [records, setRecords] = useState<InsuranceRecord[]>([]);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [groupByClient, setGroupByClient] = useState<boolean>(true);

  // Dual Mail Provider state (default: SMTP for geral@regrafeliz.pt, optional: Gmail)
  const [providerMode, setProviderMode] = useState<MailProviderMode>('smtp');
  const [savedSmtpConfig, setSavedSmtpConfig] = useState<SavedSmtpConfig>(
    () => loadStoredSmtpConfig() || FALLBACK_SMTP_CONFIG
  );
  const [smtpAccount, setSmtpAccount] = useState<SmtpAccountInfo | null>(null);
  const [isSmtpLoggingIn, setIsSmtpLoggingIn] = useState<boolean>(false);

  const [user, setUser] = useState<User | null>(null);
  const [needsGmailAuth, setNeedsGmailAuth] = useState<boolean>(true);
  const [isGmailLoggingIn, setIsGmailLoggingIn] = useState<boolean>(false);
  const [authError, setAuthError] = useState<string | null>(null);

  // Dispatch engine state
  const [dispatchStatusMap, setDispatchStatusMap] = useState<
    Record<string, Partial<DispatchItem>>
  >({});
  const [isSending, setIsSending] = useState<boolean>(false);
  const [isPaused, setIsPaused] = useState<boolean>(false);
  const [isCheckingDelivery, setIsCheckingDelivery] = useState<boolean>(false);
  const [currentActionText, setCurrentActionText] = useState<string>('');
  const [logs, setLogs] = useState<DispatchLogEntry[]>([]);

  // Refs for safe pause/cancel inside async sending loop
  const pausedRef = useRef<boolean>(false);
  const cancelledRef = useRef<boolean>(false);

  // Preview modal
  const [previewItem, setPreviewItem] = useState<DispatchItem | null>(null);

  // Load non-secret SMTP defaults from backend ONLY if user has not saved custom config yet
  useEffect(() => {
    if (!loadStoredSmtpConfig()) {
      fetchMailDefaults().then((d) => setSavedSmtpConfig(defaultsToSavedConfig(d)));
    }
  }, []);

  const handleSaveSmtpConfig = useCallback((next: SavedSmtpConfig) => {
    setSavedSmtpConfig(next);
    try {
      localStorage.setItem(STORAGE_SMTP_CONFIG, JSON.stringify(next));
    } catch {
      // ignore storage quota errors
    }
  }, []);

  // Persist contacts & templates
  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_CONTACTS, JSON.stringify(contacts));
    } catch {
      // ignore storage quota errors
    }
  }, [contacts]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_TEMPLATES, JSON.stringify(templates));
    } catch {
      // ignore storage quota errors
    }
  }, [templates]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_ANTISPAM, JSON.stringify(antiSpamRules));
    } catch {
      // ignore storage quota errors
    }
  }, [antiSpamRules]);

  useEffect(() => {
    try {
      // Keep last 1500 entries (90+ days of broker dispatches)
      localStorage.setItem(STORAGE_SENT_HISTORY, JSON.stringify(sentHistory.slice(0, 1500)));
    } catch {
      // ignore storage quota errors
    }
  }, [sentHistory]);

  // Initialize Firebase Auth listener (Gmail option)
  useEffect(() => {
    const unsubscribe = initAuth(
      (signedUser) => {
        setUser(signedUser);
        setNeedsGmailAuth(false);
        setAuthError(null);
      },
      () => {
        setUser(null);
        setNeedsGmailAuth(true);
      }
    );
    return () => unsubscribe();
  }, []);

  const appendLog = useCallback(
    (type: DispatchLogEntry['type'], message: string) => {
      setLogs((prev) => [
        {
          id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          timestamp: formatNowTime(),
          type,
          message,
        },
        ...prev.slice(0, 149),
      ]);
    },
    []
  );

  // Build live dispatch queue merged with tracked statuses
  const dispatchItems = useMemo<DispatchItem[]>(() => {
    const baseQueue = buildDispatchQueue(records, templates, groupByClient);
    return baseQueue.map((item) => {
      const tracked = dispatchStatusMap[item.id];
      return tracked ? { ...item, ...tracked } : item;
    });
  }, [records, templates, groupByClient, dispatchStatusMap]);

  const validDispatchCount = useMemo(
    () => dispatchItems.filter((i) => isValidEmail(i.email)).length,
    [dispatchItems]
  );

  const quotaUsage = useMemo(() => getQuotaUsage(sentHistory), [sentHistory]);

  const duplicateItemIds = useMemo(() => {
    const set = new Set<string>();
    for (const item of dispatchItems) {
      if (findRecentDuplicate(item, sentHistory, antiSpamRules.duplicateWindowDays)) {
        set.add(item.id);
      }
    }
    return set;
  }, [dispatchItems, sentHistory, antiSpamRules.duplicateWindowDays]);

  const blockedItemIds = useMemo(() => {
    const set = new Set<string>();
    for (const item of dispatchItems) {
      if (isEmailBlocked(item.email, antiSpamRules)) {
        set.add(item.id);
      }
    }
    return set;
  }, [dispatchItems, antiSpamRules]);

  const recordSentInHistory = useCallback((item: DispatchItem, sentAt: string) => {
    const entry: SentHistoryEntry = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      fingerprint: computeDispatchFingerprint(item),
      email: item.email.trim().toLowerCase(),
      cliente: item.cliente,
      sentAt,
    };
    setSentHistory((prev) => [entry, ...prev.slice(0, 1499)]);
  }, []);

  // Contact upsert helper
  const upsertContact = useCallback((nome: string, email: string) => {
    if (!nome.trim() || !isValidEmail(email)) return;
    const normTarget = normalizeName(nome);
    setContacts((prev) => {
      const existingIdx = prev.findIndex((c) => normalizeName(c.nome) === normTarget);
      const now = new Date().toISOString();
      if (existingIdx >= 0) {
        const updated = [...prev];
        updated[existingIdx] = {
          ...updated[existingIdx],
          email: email.trim(),
          updatedAt: now,
        };
        return updated;
      }
      return [
        {
          id: `c-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          nome: nome.trim(),
          email: email.trim(),
          updatedAt: now,
        },
        ...prev,
      ];
    });
  }, []);

  // Re-apply contacts to any imported rows currently missing email
  useEffect(() => {
    if (contacts.length === 0) return;
    setRecords((prev) => {
      let changed = false;
      const next = prev.map((rec) => {
        if (!isValidEmail(rec.email)) {
          const matched = matchContactEmail(rec.cliente, contacts);
          if (matched) {
            changed = true;
            return { ...rec, email: matched, emailSource: 'contactos' as const };
          }
        }
        return rec;
      });
      return changed ? next : prev;
    });
  }, [contacts]);

  // Excel upload handler
  const handleUploadFile = async (file: File) => {
    setUploadError(null);
    try {
      const { workbook, sheetNames } = await parseExcelFile(file);
      if (sheetNames.length === 0) {
        setUploadError('O ficheiro Excel não contém nenhuma folha de cálculo.');
        return;
      }
      workbookRef.current = workbook;
      const firstSheet = sheetNames[0];
      const { headers, rawRows } = extractSheetRows(workbook, firstSheet);
      if (rawRows.length === 0) {
        setUploadError('Não foram encontradas linhas com dados nesta folha Excel.');
        return;
      }
      const detected = detectColumnMapping(headers);
      const parsedRecords = buildRecordsFromRows(rawRows, detected, contacts);

      setFileName(file.name);
      setRawPreview({
        fileName: file.name,
        sheetNames,
        activeSheet: firstSheet,
        headers,
        rawRows,
      });
      setColumnMapping(detected);
      setRecords(parsedRecords);
      setDispatchStatusMap({});
      setLogs([]);
      setCurrentActionText('');
    } catch (err) {
      console.error(err);
      setUploadError(
        'Não foi possível ler este ficheiro. Confirme que é um ficheiro .xlsx, .xls ou .csv válido.'
      );
    }
  };

  const handleLoadSample = () => {
    setUploadError(null);
    workbookRef.current = null;
    setRawPreview(null);
    setColumnMapping(null);
    setFileName('recibos-seguros-regrafeliz.xlsx');
    setRecords(generateSampleRecords(contacts));
    setDispatchStatusMap({});
    setLogs([]);
    setCurrentActionText('');
  };

  const handleChangeSheet = (sheetName: string) => {
    if (!workbookRef.current || !rawPreview) return;
    const { headers, rawRows } = extractSheetRows(workbookRef.current, sheetName);
    const detected = detectColumnMapping(headers);
    setRawPreview({
      ...rawPreview,
      activeSheet: sheetName,
      headers,
      rawRows,
    });
    setColumnMapping(detected);
    setRecords(buildRecordsFromRows(rawRows, detected, contacts));
    setDispatchStatusMap({});
  };

  const handleChangeMapping = (nextMapping: ColumnMapping) => {
    if (!rawPreview) return;
    setColumnMapping(nextMapping);
    setRecords(buildRecordsFromRows(rawPreview.rawRows, nextMapping, contacts));
    setDispatchStatusMap({});
  };

  const handleToggleRecord = (id: string) => {
    setRecords((prev) =>
      prev.map((r) => (r.id === id ? { ...r, selected: !r.selected } : r))
    );
  };

  const handleSelectAllValid = (selected: boolean) => {
    setRecords((prev) =>
      prev.map((r) => ({
        ...r,
        selected: selected ? r.paymentMethod !== 'estorno' && isValidEmail(r.email) : false,
      }))
    );
  };

  const handleUpdateRecordEmail = (recordId: string, newEmail: string) => {
    let targetClient = '';
    setRecords((prev) =>
      prev.map((r) => {
        if (r.id === recordId) {
          targetClient = r.cliente;
          return {
            ...r,
            email: newEmail,
            emailSource: isValidEmail(newEmail) ? 'manual' : 'none',
          };
        }
        return r;
      })
    );

    if (targetClient && isValidEmail(newEmail)) {
      upsertContact(targetClient, newEmail);
    }
  };

  const handlePreviewRecord = (record: InsuranceRecord) => {
    const rendered = renderSingleRecordEmail(record, templates);
    setPreviewItem({
      id: `preview-${record.id}`,
      cliente: record.cliente,
      email: record.email,
      records: [record],
      paymentMethod: record.paymentMethod,
      totalAmount: record.total,
      subject: rendered.subject,
      textBody: rendered.textBody,
      htmlBody: rendered.htmlBody,
      status: 'idle',
    });
  };

  // SMTP Auth handlers (geral@regrafeliz.pt)
  const handleSmtpLogin = async (params: {
    email: string;
    password: string;
    fromName: string;
    smtpHost: string;
    smtpPort: number;
    imapHost: string;
    imapPort: number;
  }) => {
    setIsSmtpLoggingIn(true);
    setAuthError(null);
    try {
      const account = await loginSmtpAccount(params);
      setSmtpAccount(account);
      appendLog(
        'success',
        `Conta profissional ligada: ${account.email} (${account.smtpHost}:${account.smtpPort})`
      );
    } catch (err: unknown) {
      const msg =
        err instanceof Error ? err.message : 'Falha ao ligar à conta SMTP.';
      setAuthError(msg);
    } finally {
      setIsSmtpLoggingIn(false);
    }
  };

  const handleSmtpLogout = async () => {
    await logoutSmtpAccount();
    setSmtpAccount(null);
    setAuthError(null);
  };

  const handleSendTestEmail = async (toEmail: string) => {
    const senderName = savedSmtpConfig.fromName || savedSmtpConfig.email;
    const textBody = `Olá,\n\nEsta mensagem serve apenas para confirmar que a conta ${savedSmtpConfig.email} está pronta para enviar avisos aos clientes.\n\nPode responder a este email caso pretenda confirmar a receção.\n\nCom os melhores cumprimentos,\n${senderName}`;
    const safeParagraphs = textBody
      .split('\n\n')
      .map((p) => `<p style="margin:0 0 14px 0;font-size:14px;line-height:1.6;">${p.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/\n/g, '<br/>')}</p>`)
      .join('');
    const htmlBody = `<!DOCTYPE html><html lang="pt"><head><meta charset="UTF-8" /><meta name="viewport" content="width=device-width, initial-scale=1.0" /></head><body style="margin:0;padding:16px;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#111827;"><div style="max-width:600px;">${safeParagraphs}</div></body></html>`;

    await sendSmtpMessage({
      to: toEmail,
      subject: `Confirmação de envio — ${senderName}`,
      textBody,
      htmlBody,
    });
    appendLog('success', `Email de teste enviado para ${toEmail}.`);
  };

  // Gmail Auth handlers
  const handleGmailLogin = async () => {
    setIsGmailLoggingIn(true);
    setAuthError(null);
    try {
      const result = await googleSignIn();
      if (result) {
        setUser(result.user);
        setNeedsGmailAuth(false);
        appendLog('info', `Conta Google ligada: ${result.user.email}`);
      }
    } catch (err: unknown) {
      const msg =
        err instanceof Error ? err.message : 'Não foi possível ligar a conta Google.';
      setAuthError(msg);
    } finally {
      setIsGmailLoggingIn(false);
    }
  };

  const handleGmailLogout = async () => {
    await logout();
    setUser(null);
    setNeedsGmailAuth(true);
  };

  // Unified send helper for active provider
  const sendOneViaActiveProvider = async (item: DispatchItem): Promise<{
    id: string;
    threadId?: string;
  }> => {
    if (providerMode === 'smtp') {
      return sendSmtpMessage({
        to: item.email,
        subject: item.subject,
        textBody: item.textBody,
        htmlBody: item.htmlBody,
      });
    }

    const token = await getAccessToken();
    if (!token) {
      throw new Error('Sessão Gmail expirada. Volte a ligar a conta Google.');
    }
    return sendGmailMessage({
      accessToken: token,
      to: item.email,
      subject: item.subject,
      textBody: item.textBody,
      htmlBody: item.htmlBody,
    });
  };

  // Real Anti-Spam Enforced Dispatch Engine (supports geral@regrafeliz.pt SMTP and Gmail)
  const handleStartDispatch = async () => {
    if (providerMode === 'smtp' && !smtpAccount) {
      setAuthError('Ligue primeiro a conta geral@regrafeliz.pt para iniciar o envio.');
      return;
    }
    if (providerMode === 'gmail') {
      const token = await getAccessToken();
      if (!token) {
        setNeedsGmailAuth(true);
        setAuthError('Ligue primeiro a sua conta Google para iniciar o envio.');
        return;
      }
    }

    if (!isWithinBusinessHours(antiSpamRules)) {
      const msg = `Envio bloqueado pela regra de horário comercial (${antiSpamRules.businessStartHour}h às ${antiSpamRules.businessEndHour}h).`;
      setCurrentActionText(msg);
      appendLog('warning', msg);
      return;
    }

    const toSend = dispatchItems.filter(
      (i) =>
        isValidEmail(i.email) &&
        (i.status === 'idle' || i.status === 'queued' || i.status === 'error') &&
        !duplicateItemIds.has(i.id) &&
        !blockedItemIds.has(i.id)
    );

    if (toSend.length === 0) return;

    setIsSending(true);
    setIsPaused(false);
    pausedRef.current = false;
    cancelledRef.current = false;

    setDispatchStatusMap((prev) => {
      const next = { ...prev };
      toSend.forEach((item) => {
        next[item.id] = { ...(next[item.id] || {}), status: 'queued', errorMessage: undefined };
      });
      return next;
    });

    const senderLabel =
      providerMode === 'smtp' ? smtpAccount?.email : user?.email;
    appendLog(
      'info',
      `Iniciado lote anti-spam por ${senderLabel} para ${toSend.length} destinatário(s) (cadência ${antiSpamRules.minDelaySeconds}–${antiSpamRules.maxDelaySeconds}s).`
    );

    let sentCount = 0;
    let errorCount = 0;
    let consecutiveErrors = 0;
    let runningHourCount = quotaUsage.sentLastHour;
    let runningDayCount = quotaUsage.sentToday;

    for (let idx = 0; idx < toSend.length; idx++) {
      if (cancelledRef.current) {
        appendLog('warning', 'Envio interrompido pelo utilizador.');
        setCurrentActionText('Envio interrompido. Os emails já expedidos mantêm o seu estado.');
        break;
      }

      while (pausedRef.current && !cancelledRef.current) {
        setCurrentActionText(
          `Envio em pausa (${idx} de ${toSend.length} processados). Toque em Retomar para continuar.`
        );
        await sleep(300);
      }

      if (cancelledRef.current) {
        appendLog('warning', 'Envio interrompido pelo utilizador.');
        setCurrentActionText('Envio interrompido.');
        break;
      }

      // Enforce Hourly / Daily Anti-Spam Quota
      if (
        runningHourCount >= antiSpamRules.maxPerHour ||
        runningDayCount >= antiSpamRules.maxPerDay
      ) {
        const limitMsg =
          runningDayCount >= antiSpamRules.maxPerDay
            ? `Limite diário anti-spam atingido (${antiSpamRules.maxPerDay} emails/dia). Restantes emails adiados para proteger ${senderLabel}.`
            : `Limite horário anti-spam atingido (${antiSpamRules.maxPerHour} emails/hora). Aguarde antes de retomar o lote.`;
        setCurrentActionText(limitMsg);
        appendLog('warning', limitMsg);
        break;
      }

      const item = toSend[idx];
      setCurrentActionText(
        `A enviar ${idx + 1} de ${toSend.length}: ${item.cliente} (${item.email})...`
      );
      setDispatchStatusMap((prev) => ({
        ...prev,
        [item.id]: { ...(prev[item.id] || {}), status: 'sending', errorMessage: undefined },
      }));

      try {
        const res = await sendOneViaActiveProvider(item);

        sentCount += 1;
        consecutiveErrors = 0;
        runningHourCount += 1;
        runningDayCount += 1;
        const sentAt = new Date().toISOString();
        recordSentInHistory(item, sentAt);

        setDispatchStatusMap((prev) => ({
          ...prev,
          [item.id]: {
            status: 'sent',
            gmailMessageId: res.id,
            gmailThreadId: res.threadId,
            sentAt,
            errorMessage: undefined,
            bounceReason: undefined,
          },
        }));
        appendLog('success', `Enviado para ${item.cliente} (${item.email}).`);
      } catch (err: unknown) {
        errorCount += 1;
        consecutiveErrors += 1;
        const message =
          err instanceof Error ? err.message : 'Erro desconhecido ao enviar email.';
        setDispatchStatusMap((prev) => ({
          ...prev,
          [item.id]: {
            ...(prev[item.id] || {}),
            status: 'error',
            errorMessage: message,
          },
        }));
        appendLog('error', `Falha em ${item.cliente} (${item.email}): ${message}`);

        if (message.includes('expirada')) {
          if (providerMode === 'smtp') {
            setSmtpAccount(null);
          } else {
            setNeedsGmailAuth(true);
          }
          setAuthError(message);
          break;
        }

        if (consecutiveErrors >= antiSpamRules.autoPauseOnErrors) {
          const stopMsg = `Proteção anti-spam: lote pausado automaticamente após ${consecutiveErrors} erros consecutivos no servidor.`;
          setCurrentActionText(stopMsg);
          appendLog('warning', stopMsg);
          pausedRef.current = true;
          setIsPaused(true);
        }
      }

      if (idx < toSend.length - 1 && !cancelledRef.current) {
        // Batch cooling pause every N emails
        const needsCooldown =
          sentCount > 0 &&
          antiSpamRules.cooldownEvery > 0 &&
          sentCount % antiSpamRules.cooldownEvery === 0;
        const waitSec = needsCooldown
          ? antiSpamRules.cooldownSeconds
          : getRandomHumanDelaySeconds(antiSpamRules);

        for (let s = waitSec; s > 0 && !cancelledRef.current; s--) {
          while (pausedRef.current && !cancelledRef.current) {
            await sleep(300);
          }
          if (cancelledRef.current) break;
          setCurrentActionText(
            needsCooldown
              ? `Pausa de arrefecimento anti-spam (${s}s restantes) após ${sentCount} envios...`
              : `Cadência anti-spam: próximo envio em ${s}s (${idx + 1}/${toSend.length} concluídos)...`
          );
          await sleep(1000);
        }
      }
    }

    setIsSending(false);
    setIsPaused(false);
    pausedRef.current = false;

    if (!cancelledRef.current && runningHourCount < antiSpamRules.maxPerHour && runningDayCount < antiSpamRules.maxPerDay) {
      const summaryMsg =
        errorCount > 0
          ? `Concluído: ${sentCount} enviados e ${errorCount} com erro. Aguarde 1 minuto e clique em "Verificar Entregas".`
          : `Concluído: todos os ${sentCount} emails foram enviados com ritmo anti-spam. Clique em "Verificar Entregas" para confirmar.`;
      setCurrentActionText(summaryMsg);
      appendLog('info', summaryMsg);
    }
  };

  const handleTogglePause = () => {
    pausedRef.current = !pausedRef.current;
    setIsPaused(pausedRef.current);
  };

  const handleCancelDispatch = () => {
    cancelledRef.current = true;
    pausedRef.current = false;
    setIsPaused(false);
  };

  const handleRetrySingle = async (itemId: string) => {
    const item = dispatchItems.find((i) => i.id === itemId);
    if (!item || !isValidEmail(item.email)) return;
    if (isEmailBlocked(item.email, antiSpamRules)) {
      setCurrentActionText(
        `Envio bloqueado: ${item.email} encontra-se na lista de exclusão anti-spam.`
      );
      return;
    }

    setCurrentActionText(`A reenviar para ${item.cliente} (${item.email})...`);
    setDispatchStatusMap((prev) => ({
      ...prev,
      [item.id]: { ...(prev[item.id] || {}), status: 'sending', errorMessage: undefined },
    }));

    try {
      const res = await sendOneViaActiveProvider(item);
      const sentAt = new Date().toISOString();
      recordSentInHistory(item, sentAt);
      setDispatchStatusMap((prev) => ({
        ...prev,
        [item.id]: {
          status: 'sent',
          gmailMessageId: res.id,
          gmailThreadId: res.threadId,
          sentAt,
          errorMessage: undefined,
          bounceReason: undefined,
        },
      }));
      setCurrentActionText(`Email reenviado com sucesso para ${item.cliente}.`);
      appendLog('success', `Reenviado para ${item.cliente} (${item.email}).`);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Erro ao reenviar.';
      setDispatchStatusMap((prev) => ({
        ...prev,
        [item.id]: { ...(prev[item.id] || {}), status: 'error', errorMessage: msg },
      }));
      setCurrentActionText(`Falha no reenvio para ${item.cliente}: ${msg}`);
      appendLog('error', `Falha no reenvio para ${item.cliente}: ${msg}`);
    }
  };

  const handleVerifyDeliveries = async () => {
    setIsCheckingDelivery(true);
    setCurrentActionText(
      providerMode === 'smtp'
        ? `A consultar a caixa de entrada IMAP de ${smtpAccount?.email || 'geral@regrafeliz.pt'} para detetar devoluções e respostas...`
        : 'A consultar o Gmail para detetar emails devolvidos (Mailer-Daemon) e respostas de clientes...'
    );

    try {
      let updates: Map<
        string,
        {
          status: 'delivered' | 'bounced' | 'replied';
          bounceReason?: string;
          replySnippet?: string;
        }
      >;

      if (providerMode === 'smtp') {
        updates = await verifySmtpDeliveries(dispatchItems);
      } else {
        const token = await getAccessToken();
        if (!token) {
          setNeedsGmailAuth(true);
          setAuthError('Sessão Gmail expirada. Volte a ligar a conta Google.');
          setIsCheckingDelivery(false);
          return;
        }
        updates = await verifyDeliveryStatuses(token, dispatchItems);
      }

      const checkedAt = new Date().toISOString();
      let deliveredCount = 0;
      let bouncedCount = 0;
      let repliedCount = 0;

      setDispatchStatusMap((prev) => {
        const next = { ...prev };
        updates.forEach((result, id) => {
          if (result.status === 'delivered') deliveredCount += 1;
          if (result.status === 'bounced') bouncedCount += 1;
          if (result.status === 'replied') repliedCount += 1;

          next[id] = {
            ...(next[id] || {}),
            status: result.status,
            bounceReason: result.bounceReason,
            replySnippet: result.replySnippet,
            checkedAt,
          };
        });
        return next;
      });

      const msg = `Verificação concluída: ${deliveredCount} entregues sem devolução, ${repliedCount} respondidos e ${bouncedCount} devolvidos.`;
      setCurrentActionText(msg);
      appendLog(bouncedCount > 0 ? 'warning' : 'success', msg);
    } catch (err: unknown) {
      const msg =
        err instanceof Error ? err.message : 'Erro ao verificar entregas.';
      setCurrentActionText(msg);
      appendLog('error', msg);
      if (msg.includes('expirada')) {
        if (providerMode === 'smtp') setSmtpAccount(null);
        else setNeedsGmailAuth(true);
        setAuthError(msg);
      }
    } finally {
      setIsCheckingDelivery(false);
    }
  };

  const handleImportContacts = (entries: Array<{ nome: string; email: string }>) => {
    setContacts((prev) => {
      const byNorm = new Map(prev.map((c) => [normalizeName(c.nome), c]));
      const now = new Date().toISOString();
      entries.forEach((entry) => {
        const key = normalizeName(entry.nome);
        const existing = byNorm.get(key);
        if (existing) {
          byNorm.set(key, { ...existing, email: entry.email, updatedAt: now });
        } else {
          byNorm.set(key, {
            id: `c-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
            nome: entry.nome,
            email: entry.email,
            updatedAt: now,
          });
        }
      });
      return Array.from(byNorm.values());
    });
  };

  const handleDeleteContact = (id: string) => {
    setContacts((prev) => prev.filter((c) => c.id !== id));
  };

  const navItems: Array<{
    id: TabId;
    label: string;
    mobileLabel: string;
    icon: typeof FileSpreadsheet;
  }> = [
    { id: 'importar', label: 'Importar', mobileLabel: 'Importar', icon: FileSpreadsheet },
    { id: 'envios', label: 'Envios', mobileLabel: 'Envios', icon: Send },
    { id: 'modelos', label: 'Modelos', mobileLabel: 'Modelos', icon: FileText },
    { id: 'contactos', label: 'Contactos', mobileLabel: 'Contactos', icon: Users },
    { id: 'configuracoes', label: 'Configurações', mobileLabel: 'Config.', icon: Settings },
  ];

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex flex-col">
      {/* Desktop & Mobile Top Navigation Bar (Clean Executive 3-Zone Contract — No Redundant Install Nag) */}
      <header className="sticky top-0 z-30 h-14 md:h-16 bg-white/95 backdrop-blur-sm border-b border-slate-200">
        <div className="max-w-7xl mx-auto h-full px-4 sm:px-6 flex items-center justify-between gap-6">
          <button
            type="button"
            onClick={() => setActiveTab('importar')}
            className="inline-flex items-center gap-2.5 text-lg font-extrabold tracking-tight text-slate-900 whitespace-nowrap shrink-0 cursor-pointer"
            style={{ fontFamily: 'var(--font-display)' }}
          >
            <svg
              width="26"
              height="26"
              viewBox="0 0 32 32"
              fill="none"
              xmlns="http://www.w3.org/2000/svg"
              aria-hidden="true"
              className="shrink-0"
            >
              <rect width="32" height="32" rx="8" fill="#0F172A" />
              <rect x="6" y="10" width="20" height="13" rx="2" fill="#FFFFFF" />
              <path
                d="M7.5 11.5L16 17.5L24.5 11.5"
                stroke="#1D4ED8"
                strokeWidth="2.2"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
            <span>SeguroEnvio</span>
          </button>

          <nav
            aria-label="Navegação principal"
            className="hidden md:flex items-center gap-7 text-sm font-medium"
          >
            {navItems.map((item) => {
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveTab(item.id)}
                  className={`py-1 whitespace-nowrap shrink-0 transition-colors border-b-2 cursor-pointer ${
                    active
                      ? 'text-slate-900 border-blue-700 font-semibold'
                      : 'text-slate-600 border-transparent hover:text-slate-900 hover:border-slate-300'
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </nav>

          <div className="flex items-center shrink-0">
            <button
              type="button"
              onClick={() => setActiveTab(smtpAccount || user ? 'envios' : 'configuracoes')}
              className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 min-h-[38px] text-xs font-medium text-slate-800 hover:bg-slate-100 transition-colors whitespace-nowrap max-w-[190px] cursor-pointer"
            >
              <span className="truncate font-mono">
                {smtpAccount
                  ? smtpAccount.email
                  : user?.email
                    ? user.email
                    : savedSmtpConfig.email}
              </span>
            </button>
          </div>
        </div>
      </header>

      {/* Main Content Viewport */}
      <main className="flex-1 w-full max-w-7xl mx-auto px-4 sm:px-6 py-5 sm:py-8 pb-24 md:pb-12">
        {activeTab === 'importar' && (
          <ImportTab
            records={records}
            fileName={fileName}
            rawPreview={rawPreview}
            columnMapping={columnMapping}
            groupByClient={groupByClient}
            onGroupByClientChange={setGroupByClient}
            onUploadFile={handleUploadFile}
            onLoadSample={handleLoadSample}
            onChangeSheet={handleChangeSheet}
            onChangeMapping={handleChangeMapping}
            onToggleRecord={handleToggleRecord}
            onSelectAllValid={handleSelectAllValid}
            onUpdateEmail={handleUpdateRecordEmail}
            onPreviewRecord={handlePreviewRecord}
            onProceedToDispatch={() => setActiveTab('envios')}
            dispatchCount={validDispatchCount}
            uploadError={uploadError}
          />
        )}

        {activeTab === 'envios' && (
          <DispatchTab
            providerMode={providerMode}
            onChangeProviderMode={(mode) => {
              setProviderMode(mode);
              setAuthError(null);
            }}
            savedSmtpConfig={savedSmtpConfig}
            smtpAccount={smtpAccount}
            isSmtpLoggingIn={isSmtpLoggingIn}
            onSmtpLogin={handleSmtpLogin}
            onSmtpLogout={handleSmtpLogout}
            onGoToSettings={() => setActiveTab('configuracoes')}
            user={user}
            needsGmailAuth={needsGmailAuth}
            isGmailLoggingIn={isGmailLoggingIn}
            onGmailLogin={handleGmailLogin}
            onGmailLogout={handleGmailLogout}
            authError={authError}
            items={dispatchItems}
            isSending={isSending}
            isPaused={isPaused}
            isCheckingDelivery={isCheckingDelivery}
            currentActionText={currentActionText}
            logs={logs}
            onStartDispatch={handleStartDispatch}
            onTogglePause={handleTogglePause}
            onCancelDispatch={handleCancelDispatch}
            onRetrySingle={handleRetrySingle}
            onVerifyDeliveries={handleVerifyDeliveries}
            onPreviewItem={setPreviewItem}
            onGoToImport={() => setActiveTab('importar')}
            antiSpamRules={antiSpamRules}
            quotaUsage={quotaUsage}
            duplicateItemIds={duplicateItemIds}
            blockedItemIds={blockedItemIds}
          />
        )}

        {activeTab === 'modelos' && (
          <TemplatesTab
            templates={templates}
            onChangeTemplates={setTemplates}
            sampleRecords={records}
          />
        )}

        {activeTab === 'contactos' && (
          <ContactsTab
            contacts={contacts}
            onAddContact={upsertContact}
            onImportContacts={handleImportContacts}
            onDeleteContact={handleDeleteContact}
          />
        )}

        {activeTab === 'configuracoes' && (
          <SettingsTab
            savedConfig={savedSmtpConfig}
            onSaveConfig={handleSaveSmtpConfig}
            antiSpamRules={antiSpamRules}
            onChangeAntiSpamRules={setAntiSpamRules}
            quotaUsage={quotaUsage}
            sentHistoryCount={sentHistory.length}
            onClearHistory={() => setSentHistory([])}
            smtpAccount={smtpAccount}
            isSmtpLoggingIn={isSmtpLoggingIn}
            authError={authError}
            onSmtpLogin={handleSmtpLogin}
            onSmtpLogout={handleSmtpLogout}
            onSendTestEmail={handleSendTestEmail}
            onOpenAndroidGuide={() => setShowAndroidModal(true)}
          />
        )}
      </main>

      {/* Mobile Fixed Bottom Navigation Bar */}
      <nav
        aria-label="Navegação móvel"
        className="md:hidden fixed bottom-0 left-0 right-0 z-40 bg-white/95 backdrop-blur-md border-t border-slate-200 pb-safe"
      >
        <div className="grid grid-cols-5 items-center h-14">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`flex flex-col items-center justify-center min-h-[44px] transition-colors cursor-pointer ${
                  active ? 'text-blue-700' : 'text-slate-500'
                }`}
              >
                <Icon className="h-5 w-5" aria-hidden="true" />
                <span className="text-[10px] font-medium mt-0.5 whitespace-nowrap">
                  {item.mobileLabel}
                </span>
              </button>
            );
          })}
        </div>
      </nav>

      {/* Modals & Offline Indicator */}
      <EmailPreviewModal item={previewItem} onClose={() => setPreviewItem(null)} />
      <AndroidInstallModal
        open={showAndroidModal}
        onClose={() => setShowAndroidModal(false)}
      />
      <OfflineIndicator />
    </div>
  );
}
