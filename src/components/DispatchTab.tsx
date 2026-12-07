import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Download,
  Eye,
  Lock,
  MailCheck,
  MessageSquareReply,
  Pause,
  Play,
  RefreshCw,
  RotateCcw,
  Send,
  Square,
  X,
} from 'lucide-react';
import { User } from 'firebase/auth';
import {
  AntiSpamRules,
  DeliveryStatus,
  DispatchItem,
  DispatchLogEntry,
} from '../types/insurance';
import { exportReportExcel, formatCurrency, isValidEmail } from '../utils/excelParser';
import { getSpamContentWarnings, isWithinBusinessHours } from '../utils/antiSpam';
import { SmtpAccountInfo } from '../services/smtpService';
import { SavedSmtpConfig } from './SettingsTab';
import { GoogleSignInButton } from './GoogleSignInButton';

export type MailProviderMode = 'smtp' | 'gmail';

interface DispatchTabProps {
  providerMode: MailProviderMode;
  onChangeProviderMode: (mode: MailProviderMode) => void;
  // SMTP (geral@regrafeliz.pt)
  savedSmtpConfig: SavedSmtpConfig;
  smtpAccount: SmtpAccountInfo | null;
  isSmtpLoggingIn: boolean;
  onSmtpLogin: (params: SavedSmtpConfig & { password: string }) => Promise<void>;
  onSmtpLogout: () => void;
  onGoToSettings: () => void;
  // Gmail
  user: User | null;
  needsGmailAuth: boolean;
  isGmailLoggingIn: boolean;
  onGmailLogin: () => void;
  onGmailLogout: () => void;
  // Shared dispatch state
  authError: string | null;
  items: DispatchItem[];
  isSending: boolean;
  isPaused: boolean;
  isCheckingDelivery: boolean;
  currentActionText: string;
  logs: DispatchLogEntry[];
  onStartDispatch: () => void;
  onTogglePause: () => void;
  onCancelDispatch: () => void;
  onRetrySingle: (itemId: string) => void;
  onVerifyDeliveries: () => void;
  onPreviewItem: (item: DispatchItem) => void;
  onGoToImport: () => void;
  // Anti-spam protection state
  antiSpamRules: AntiSpamRules;
  quotaUsage: { sentLastHour: number; sentToday: number };
  duplicateItemIds: Set<string>;
  blockedItemIds: Set<string>;
}

type StatusFilter = 'todos' | 'pendentes' | 'enviados' | 'problemas' | 'respondidos';

function statusMeta(status: DeliveryStatus): {
  label: string;
  tone: string;
} {
  switch (status) {
    case 'idle':
      return { label: 'Por enviar', tone: 'text-slate-500' };
    case 'queued':
      return { label: 'Na fila', tone: 'text-slate-600' };
    case 'sending':
      return { label: 'A enviar...', tone: 'text-blue-700 font-semibold' };
    case 'sent':
      return { label: 'Enviado (aguarda verificação)', tone: 'text-blue-700' };
    case 'delivered':
      return { label: 'Entregue (sem devolução)', tone: 'text-emerald-700 font-medium' };
    case 'replied':
      return { label: 'Respondido pelo cliente', tone: 'text-emerald-800 font-semibold' };
    case 'bounced':
      return { label: 'Devolvido (Bounce)', tone: 'text-red-700 font-semibold' };
    case 'error':
      return { label: 'Erro no envio', tone: 'text-red-700 font-semibold' };
  }
}

export const DispatchTab: React.FC<DispatchTabProps> = ({
  providerMode,
  onChangeProviderMode,
  savedSmtpConfig,
  smtpAccount,
  isSmtpLoggingIn,
  onSmtpLogin,
  onSmtpLogout,
  onGoToSettings,
  user,
  needsGmailAuth,
  isGmailLoggingIn,
  onGmailLogin,
  onGmailLogout,
  authError,
  items,
  isSending,
  isPaused,
  isCheckingDelivery,
  currentActionText,
  logs,
  onStartDispatch,
  onTogglePause,
  onCancelDispatch,
  onRetrySingle,
  onVerifyDeliveries,
  onPreviewItem,
  onGoToImport,
  antiSpamRules,
  quotaUsage,
  duplicateItemIds,
  blockedItemIds,
}) => {
  const [filter, setFilter] = useState<StatusFilter>('todos');
  const [showConfirmModal, setShowConfirmModal] = useState(false);
  const [confirmRetryItem, setConfirmRetryItem] = useState<DispatchItem | null>(null);
  const [showLog, setShowLog] = useState(false);
  const [smtpPassword, setSmtpPassword] = useState('');

  const isConnected =
    providerMode === 'smtp' ? Boolean(smtpAccount) : !needsGmailAuth && Boolean(user);

  const activeSenderEmail =
    providerMode === 'smtp' ? smtpAccount?.email || '' : user?.email || '';

  const validItems = useMemo(
    () => items.filter((item) => isValidEmail(item.email)),
    [items]
  );

  const summary = useMemo(() => {
    const skippedAntiSpam = validItems.filter(
      (i) =>
        (duplicateItemIds.has(i.id) || blockedItemIds.has(i.id)) &&
        (i.status === 'idle' || i.status === 'queued')
    ).length;
    const pending = validItems.filter(
      (i) =>
        (i.status === 'idle' || i.status === 'queued' || i.status === 'error') &&
        !duplicateItemIds.has(i.id) &&
        !blockedItemIds.has(i.id)
    ).length;
    const sentOrDelivered = validItems.filter(
      (i) => i.status === 'sent' || i.status === 'delivered' || i.status === 'replied'
    ).length;
    const bouncedOrErr = validItems.filter(
      (i) => i.status === 'bounced' || i.status === 'error'
    ).length;
    const replied = validItems.filter((i) => i.status === 'replied').length;
    const completed = validItems.filter(
      (i) =>
        i.status === 'sent' ||
        i.status === 'delivered' ||
        i.status === 'replied' ||
        i.status === 'bounced' ||
        i.status === 'error'
    ).length;
    return {
      total: validItems.length,
      pending,
      skippedAntiSpam,
      sentOrDelivered,
      bouncedOrErr,
      replied,
      completed,
    };
  }, [validItems, duplicateItemIds, blockedItemIds]);

  const contentWarnings = useMemo(() => {
    const sample = validItems[0];
    if (!sample) return [];
    return getSpamContentWarnings(sample.subject, sample.textBody);
  }, [validItems]);

  const outsideHours = !isWithinBusinessHours(antiSpamRules);
  const remainingHour = Math.max(0, antiSpamRules.maxPerHour - quotaUsage.sentLastHour);
  const remainingDay = Math.max(0, antiSpamRules.maxPerDay - quotaUsage.sentToday);
  const quotaReached = remainingHour === 0 || remainingDay === 0;

  const filteredItems = useMemo(() => {
    return validItems.filter((item) => {
      if (filter === 'pendentes') {
        return item.status === 'idle' || item.status === 'queued' || item.status === 'sending';
      }
      if (filter === 'enviados') {
        return item.status === 'sent' || item.status === 'delivered' || item.status === 'replied';
      }
      if (filter === 'problemas') {
        return item.status === 'bounced' || item.status === 'error';
      }
      if (filter === 'respondidos') {
        return item.status === 'replied';
      }
      return true;
    });
  }, [validItems, filter]);

  const progressPct =
    summary.total > 0 ? Math.round((summary.completed / summary.total) * 100) : 0;

  const handleSmtpSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    await onSmtpLogin({
      ...savedSmtpConfig,
      password: smtpPassword,
    });
    setSmtpPassword('');
  };

  if (items.length === 0) {
    return (
      <section className="rounded-xl border border-slate-200 bg-white p-8 sm:p-12 text-center space-y-4">
        <Send className="h-10 w-10 text-slate-400 mx-auto" aria-hidden="true" />
        <div className="space-y-1">
          <h2 className="text-lg font-bold text-slate-900">Nenhum email na fila de envio</h2>
          <p className="text-sm text-slate-600 max-w-md mx-auto">
            Importe primeiro o ficheiro Excel na aba Importar e certifique-se de que os clientes
            selecionados têm um endereço de email válido.
          </p>
        </div>
        <button
          type="button"
          onClick={onGoToImport}
          className="inline-flex items-center justify-center rounded-lg bg-blue-700 px-5 py-2.5 min-h-[44px] text-sm font-medium text-white hover:bg-blue-800 cursor-pointer"
        >
          Ir para Importar Excel
        </button>
      </section>
    );
  }

  return (
    <div className="space-y-6">
      {/* Mail Account Connection Card */}
      <section className="rounded-xl border border-slate-200 bg-white p-5 sm:p-6 space-y-5">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="space-y-1">
            <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-slate-900">
              Central de Envios e Entregas
            </h1>
            <p className="text-sm text-slate-600">
              Envie diretamente através da conta profissional{' '}
              <strong className="font-mono text-slate-900">geral@regrafeliz.pt</strong> (SMTP/IMAP)
              ou ligue via Google Workspace / Gmail.
            </p>
          </div>

          <div className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-lg self-start shrink-0">
            <button
              type="button"
              disabled={isSending}
              onClick={() => onChangeProviderMode('smtp')}
              className={`px-3 py-1.5 min-h-[36px] text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                providerMode === 'smtp'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Email geral@regrafeliz.pt
            </button>
            <button
              type="button"
              disabled={isSending}
              onClick={() => onChangeProviderMode('gmail')}
              className={`px-3 py-1.5 min-h-[36px] text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                providerMode === 'gmail'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Google / Gmail
            </button>
          </div>
        </div>

        {/* Provider Login / Connected Status */}
        {providerMode === 'smtp' && !smtpAccount && (
          <form
            onSubmit={handleSmtpSubmit}
            className="pt-4 border-t border-slate-200 space-y-4"
          >
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-sm">
              <div className="text-slate-600">
                Servidor gravado:{' '}
                <strong className="font-mono text-slate-900">{savedSmtpConfig.email}</strong>
                {' · '}
                <span className="font-mono text-xs text-slate-500">
                  {savedSmtpConfig.smtpHost}:{savedSmtpConfig.smtpPort}
                </span>
              </div>
              <button
                type="button"
                onClick={onGoToSettings}
                className="text-xs font-medium text-blue-700 hover:underline self-start sm:self-auto cursor-pointer"
              >
                Alterar SMTP em Configurações
              </button>
            </div>

            <div className="flex flex-col sm:flex-row items-stretch sm:items-end gap-3">
              <label className="flex-1 space-y-1">
                <span className="text-xs font-semibold text-slate-700">
                  Palavra-passe de {savedSmtpConfig.email}
                </span>
                <input
                  type="password"
                  required
                  value={smtpPassword}
                  onChange={(e) => setSmtpPassword(e.target.value)}
                  placeholder={`Palavra-passe de ${savedSmtpConfig.email}`}
                  autoComplete="current-password"
                  className="w-full min-h-[44px] rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
                />
              </label>

              <button
                type="submit"
                disabled={isSmtpLoggingIn || !smtpPassword}
                className="inline-flex items-center justify-center gap-2 rounded-lg bg-blue-700 px-5 py-2.5 min-h-[44px] text-sm font-medium text-white hover:bg-blue-800 disabled:opacity-40 whitespace-nowrap cursor-pointer"
              >
                <Lock className="h-4 w-4" aria-hidden="true" />
                <span>
                  {isSmtpLoggingIn ? 'A ligar...' : `Ligar ${savedSmtpConfig.email}`}
                </span>
              </button>
            </div>

            <p className="text-xs text-slate-500">
              As definições do servidor SMTP/IMAP ficam gravadas na aba Configurações. A
              palavra-passe fica apenas em memória segura durante a sessão.
            </p>
          </form>
        )}

        {providerMode === 'gmail' && (needsGmailAuth || !user) && (
          <div className="pt-4 border-t border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <p className="text-sm text-slate-600 max-w-xl">
              Use esta opção se a conta <strong>geral@regrafeliz.pt</strong> estiver alojada no
              Google Workspace ou se quiser enviar a partir da sua conta Google.
            </p>
            <GoogleSignInButton onClick={onGmailLogin} loading={isGmailLoggingIn} />
          </div>
        )}

        {/* Connected Actions Bar */}
        {isConnected && (
          <div className="pt-4 border-t border-slate-200 flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div className="text-sm text-slate-600 space-y-0.5">
              <div>
                Ligado como:{' '}
                <strong className="font-mono text-slate-900">{activeSenderEmail}</strong>
                {providerMode === 'smtp' && smtpAccount && (
                  <>
                    {' · '}
                    <span className="font-mono text-xs text-slate-500">
                      {smtpAccount.smtpHost}:{smtpAccount.smtpPort}
                    </span>
                    {' · '}
                    <span
                      className={`text-xs font-medium ${
                        smtpAccount.imapVerified ? 'text-emerald-700' : 'text-amber-700'
                      }`}
                    >
                      {smtpAccount.imapVerified
                        ? 'IMAP ativo (verificação de devoluções pronta)'
                        : 'SMTP ativo'}
                    </span>
                  </>
                )}
              </div>
              <button
                type="button"
                disabled={isSending}
                onClick={providerMode === 'smtp' ? onSmtpLogout : onGmailLogout}
                className="text-xs font-medium text-blue-700 hover:underline disabled:opacity-50 cursor-pointer"
              >
                Terminar sessão / Trocar conta
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-2.5 shrink-0">
              {!isSending ? (
                <button
                  type="button"
                  disabled={summary.pending === 0 || quotaReached || outsideHours}
                  onClick={() => setShowConfirmModal(true)}
                  className="inline-flex items-center gap-2 rounded-lg bg-slate-900 px-4 py-2.5 min-h-[44px] text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-40 disabled:cursor-not-allowed transition-colors whitespace-nowrap cursor-pointer"
                >
                  <Send className="h-4 w-4" aria-hidden="true" />
                  <span>
                    Enviar {summary.pending} {summary.pending === 1 ? 'Email' : 'Emails'}
                  </span>
                </button>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={onTogglePause}
                    className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2.5 min-h-[44px] text-sm font-medium text-slate-800 hover:bg-slate-50 whitespace-nowrap cursor-pointer"
                  >
                    {isPaused ? (
                      <>
                        <Play className="h-4 w-4 text-blue-700" aria-hidden="true" />
                        <span>Retomar</span>
                      </>
                    ) : (
                      <>
                        <Pause className="h-4 w-4 text-amber-700" aria-hidden="true" />
                        <span>Pausar</span>
                      </>
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={onCancelDispatch}
                    className="inline-flex items-center gap-2 rounded-lg border border-red-300 bg-white px-4 py-2.5 min-h-[44px] text-sm font-medium text-red-700 hover:bg-red-50 whitespace-nowrap cursor-pointer"
                  >
                    <Square className="h-4 w-4" aria-hidden="true" />
                    <span>Parar</span>
                  </button>
                </>
              )}

              <button
                type="button"
                disabled={isSending || isCheckingDelivery || summary.sentOrDelivered === 0}
                onClick={onVerifyDeliveries}
                className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2.5 min-h-[44px] text-sm font-medium text-slate-800 hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed transition-colors whitespace-nowrap cursor-pointer"
              >
                <RefreshCw
                  className={`h-4 w-4 text-blue-700 ${isCheckingDelivery ? 'animate-spin' : ''}`}
                  aria-hidden="true"
                />
                <span>
                  {isCheckingDelivery ? 'A verificar caixa...' : 'Verificar Entregas'}
                </span>
              </button>

              <button
                type="button"
                disabled={validItems.length === 0}
                onClick={() => exportReportExcel(validItems)}
                className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 min-h-[44px] text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-40 whitespace-nowrap cursor-pointer"
              >
                <Download className="h-4 w-4 text-slate-500" aria-hidden="true" />
                <span>Relatório Excel</span>
              </button>
            </div>
          </div>
        )}

        {/* Quiet Anti-Spam Protection Summary Bar */}
        <div className="pt-4 border-t border-slate-200 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <span className="font-semibold text-emerald-800">Proteção Anti-Spam ativa</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono tabular-nums">
              Cadência {antiSpamRules.minDelaySeconds}–{antiSpamRules.maxDelaySeconds}s
            </span>
            <span aria-hidden="true">·</span>
            <span className="font-mono tabular-nums">
              Hora {quotaUsage.sentLastHour}/{antiSpamRules.maxPerHour}
            </span>
            <span aria-hidden="true">·</span>
            <span className="font-mono tabular-nums">
              Hoje {quotaUsage.sentToday}/{antiSpamRules.maxPerDay}
            </span>
            {summary.skippedAntiSpam > 0 && (
              <>
                <span aria-hidden="true">·</span>
                <span className="text-amber-700 font-medium">
                  {summary.skippedAntiSpam} ignorado(s) (duplicado/bloqueado)
                </span>
              </>
            )}
          </div>
          <button
            type="button"
            onClick={onGoToSettings}
            className="text-blue-700 hover:underline font-medium whitespace-nowrap cursor-pointer"
          >
            Ajustar regras
          </button>
        </div>

        {(quotaReached || outsideHours || contentWarnings.length > 0) && (
          <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-900 space-y-1">
            {quotaReached && (
              <p>
                <strong>Limite anti-spam atingido:</strong> aguarde antes de enviar mais emails
                para proteger a reputação de {savedSmtpConfig.email}.
              </p>
            )}
            {outsideHours && (
              <p>
                <strong>Fora do horário comercial</strong> ({antiSpamRules.businessStartHour}h–
                {antiSpamRules.businessEndHour}h): os envios estão bloqueados nas Configurações.
              </p>
            )}
            {contentWarnings.map((w) => (
              <p key={w}>{w}</p>
            ))}
          </div>
        )}

        {authError && (
          <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
            {authError}
          </div>
        )}

        {/* Live Progress & What The App Is Doing Right Now */}
        {(isSending || currentActionText) && (
          <div className="pt-4 border-t border-slate-200 space-y-2.5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-sm">
              <div className="font-medium text-slate-900">
                {currentActionText || 'Pronto para iniciar envios.'}
              </div>
              <div className="font-mono text-xs tabular-nums text-slate-600 shrink-0">
                {summary.completed} / {summary.total} ({progressPct}%)
              </div>
            </div>
            <div className="w-full h-2 rounded-full bg-slate-100 overflow-hidden">
              <div
                className="h-full bg-blue-700 transition-transform duration-300 origin-left"
                style={{ transform: `scaleX(${progressPct / 100})` }}
              />
            </div>
            {logs.length > 0 && (
              <div className="pt-1">
                <button
                  type="button"
                  onClick={() => setShowLog((prev) => !prev)}
                  className="text-xs font-medium text-blue-700 hover:underline cursor-pointer"
                >
                  {showLog
                    ? 'Ocultar registo detalhado de atividade'
                    : `Ver registo detalhado (${logs.length} eventos)`}
                </button>
                {showLog && (
                  <div className="mt-2 max-h-44 overflow-y-auto rounded-lg border border-slate-200 bg-slate-50 p-3 space-y-1.5 font-mono text-xs">
                    {logs.map((entry) => (
                      <div key={entry.id} className="flex items-start gap-2">
                        <span className="text-slate-400 shrink-0 tabular-nums">
                          {entry.timestamp}
                        </span>
                        <span
                          className={
                            entry.type === 'error'
                              ? 'text-red-700'
                              : entry.type === 'success'
                                ? 'text-emerald-700'
                                : entry.type === 'warning'
                                  ? 'text-amber-700'
                                  : 'text-slate-700'
                          }
                        >
                          {entry.message}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </section>

      {/* 4-Column Flat Metrics */}
      <section className="grid grid-cols-2 lg:grid-cols-4 rounded-xl border border-slate-200 bg-white divide-y lg:divide-y-0 lg:divide-x divide-slate-200">
        <div className="p-4 sm:p-5">
          <p className="text-xs font-medium text-slate-500">Por enviar</p>
          <p className="mt-1 text-2xl font-bold font-mono tabular-nums text-slate-900">
            {summary.pending}
          </p>
        </div>
        <div className="p-4 sm:p-5">
          <p className="text-xs font-medium text-slate-500">Enviados / Entregues</p>
          <p className="mt-1 text-2xl font-bold font-mono tabular-nums text-emerald-700">
            {summary.sentOrDelivered}
          </p>
        </div>
        <div className="p-4 sm:p-5">
          <p className="text-xs font-medium text-slate-500">Devolvidos ou Erro</p>
          <p
            className={`mt-1 text-2xl font-bold font-mono tabular-nums ${
              summary.bouncedOrErr > 0 ? 'text-red-700' : 'text-slate-900'
            }`}
          >
            {summary.bouncedOrErr}
          </p>
        </div>
        <div className="p-4 sm:p-5">
          <p className="text-xs font-medium text-slate-500">Respondidos</p>
          <p className="mt-1 text-2xl font-bold font-mono tabular-nums text-blue-700">
            {summary.replied}
          </p>
        </div>
      </section>

      {/* Queue List */}
      <section className="rounded-xl border border-slate-200 bg-white overflow-hidden">
        <div className="p-4 sm:p-5 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-lg self-start">
            {(
              [
                { id: 'todos', label: `Todos (${summary.total})` },
                { id: 'pendentes', label: `Por enviar (${summary.pending})` },
                { id: 'enviados', label: `Enviados (${summary.sentOrDelivered})` },
                { id: 'problemas', label: `Devolvidos (${summary.bouncedOrErr})` },
                { id: 'respondidos', label: `Respondidos (${summary.replied})` },
              ] as Array<{ id: StatusFilter; label: string }>
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setFilter(tab.id)}
                className={`px-3 py-1.5 min-h-[36px] text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                  filter === tab.id
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <p className="text-xs text-slate-500">
            A verificação consulta a caixa de entrada para detetar devoluções (Mailer-Daemon) e
            respostas dos clientes.
          </p>
        </div>

        <div className="divide-y divide-slate-100">
          {filteredItems.map((item) => {
            const isDup =
              duplicateItemIds.has(item.id) &&
              (item.status === 'idle' || item.status === 'queued');
            const isBlocked =
              blockedItemIds.has(item.id) &&
              (item.status === 'idle' || item.status === 'queued');
            const meta = isBlocked
              ? { label: 'Bloqueado (Lista de Exclusão)', tone: 'text-amber-700 font-medium' }
              : isDup
                ? {
                    label: `Já enviado (últimos ${antiSpamRules.duplicateWindowDays} dias)`,
                    tone: 'text-amber-700 font-medium',
                  }
                : statusMeta(item.status);
            return (
              <div
                key={item.id}
                className="p-4 sm:px-5 sm:py-3.5 flex flex-col md:flex-row md:items-center justify-between gap-3 hover:bg-slate-50/70 transition-colors"
              >
                <div className="min-w-0 space-y-1 flex-1">
                  <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                    <span className="font-semibold text-sm text-slate-900">{item.cliente}</span>
                    <span className="text-slate-300" aria-hidden="true">
                      ·
                    </span>
                    <span className="font-mono text-xs text-slate-600 truncate">{item.email}</span>
                  </div>
                  <div className="text-xs text-slate-500 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                    <span>{item.subject}</span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono tabular-nums font-medium text-slate-700">
                      {formatCurrency(item.totalAmount)}
                    </span>
                    {item.records.length > 1 && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>{item.records.length} recibos agrupados</span>
                      </>
                    )}
                  </div>
                  {(item.errorMessage || item.bounceReason || item.replySnippet) && (
                    <div
                      className={`text-xs pt-0.5 ${
                        item.status === 'replied' ? 'text-emerald-800' : 'text-red-700'
                      }`}
                    >
                      {item.bounceReason || item.errorMessage || item.replySnippet}
                    </div>
                  )}
                </div>

                <div className="flex items-center justify-between md:justify-end gap-4 shrink-0">
                  <div className="text-left md:text-right">
                    <div className={`inline-flex items-center gap-1.5 text-xs ${meta.tone}`}>
                      {item.status === 'delivered' && (
                        <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      )}
                      {item.status === 'replied' && (
                        <MessageSquareReply className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      )}
                      {item.status === 'sent' && (
                        <MailCheck className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      )}
                      {(item.status === 'bounced' || item.status === 'error') && (
                        <AlertCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      )}
                      <span>{meta.label}</span>
                    </div>
                    {item.sentAt && (
                      <div className="font-mono text-[11px] tabular-nums text-slate-400">
                        {new Date(item.sentAt).toLocaleTimeString('pt-PT', {
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                      </div>
                    )}
                  </div>

                  <div className="flex items-center gap-1.5">
                    {(item.status === 'error' || item.status === 'bounced') &&
                      isConnected &&
                      !isSending && (
                        <button
                          type="button"
                          onClick={() => setConfirmRetryItem(item)}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 min-h-[38px] text-xs font-medium text-slate-800 hover:bg-slate-100 cursor-pointer"
                        >
                          <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Reenviar</span>
                        </button>
                      )}
                    <button
                      type="button"
                      onClick={() => onPreviewItem(item)}
                      aria-label={`Pré-visualizar email para ${item.cliente}`}
                      className="min-h-[38px] min-w-[38px] inline-flex items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 hover:text-blue-700 hover:bg-slate-50 cursor-pointer"
                    >
                      <Eye className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>

        {filteredItems.length === 0 && (
          <div className="p-8 text-center text-sm text-slate-500">
            Nenhum envio nesta categoria.
          </div>
        )}
      </section>

      {/* Mandatory Explicit Confirmation Dialog Before Bulk Sending */}
      {showConfirmModal && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-900/50 p-0 sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="confirm-send-title"
        >
          <div className="w-full max-w-md rounded-t-2xl sm:rounded-xl bg-white border border-slate-200 overflow-hidden">
            <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200">
              <h2 id="confirm-send-title" className="text-base font-bold text-slate-900">
                Confirmar Envio de Emails
              </h2>
              <button
                type="button"
                onClick={() => setShowConfirmModal(false)}
                aria-label="Cancelar"
                className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="p-6 space-y-4 text-sm text-slate-700">
              <p>
                Vai enviar{' '}
                <strong className="font-mono text-slate-900">
                  {summary.pending} {summary.pending === 1 ? 'email' : 'emails'}
                </strong>{' '}
                diretamente a partir da conta{' '}
                <strong className="font-mono text-slate-900">{activeSenderEmail}</strong>.
              </p>

              <div className="rounded-lg border border-slate-200 bg-slate-50 p-3.5 space-y-1.5 max-h-40 overflow-y-auto">
                <p className="text-xs font-semibold text-slate-500">
                  Destinatários a enviar agora:
                </p>
                {validItems
                  .filter(
                    (i) => i.status === 'idle' || i.status === 'queued' || i.status === 'error'
                  )
                  .slice(0, 8)
                  .map((i) => (
                    <div
                      key={i.id}
                      className="flex items-center justify-between gap-2 text-xs text-slate-700"
                    >
                      <span className="truncate font-medium">{i.cliente}</span>
                      <span className="font-mono text-slate-500 truncate max-w-[180px]">
                        {i.email}
                      </span>
                    </div>
                  ))}
                {summary.pending > 8 && (
                  <p className="text-xs text-slate-500 pt-1">
                    ...e mais {summary.pending - 8} destinatários.
                  </p>
                )}
              </div>

              <p className="text-xs text-slate-500">
                Cadência anti-spam ativa ({antiSpamRules.minDelaySeconds}–
                {antiSpamRules.maxDelaySeconds}s entre emails, pausa de{' '}
                {antiSpamRules.cooldownSeconds}s a cada {antiSpamRules.cooldownEvery} envios). Pode
                pausar ou parar a qualquer momento.
              </p>
            </div>
            <div className="px-6 py-4 border-t border-slate-200 flex items-center justify-end gap-2.5">
              <button
                type="button"
                onClick={() => setShowConfirmModal(false)}
                className="min-h-[42px] rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={() => {
                  setShowConfirmModal(false);
                  onStartDispatch();
                }}
                className="min-h-[42px] inline-flex items-center gap-2 rounded-lg bg-blue-700 px-4 py-2 text-sm font-medium text-white hover:bg-blue-800 cursor-pointer"
              >
                <Send className="h-4 w-4" aria-hidden="true" />
                <span>Confirmar e Enviar</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Mandatory Explicit Confirmation Dialog for Single Retry */}
      {confirmRetryItem && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-900/50 p-0 sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="confirm-retry-title"
        >
          <div className="w-full max-w-md rounded-t-2xl sm:rounded-xl bg-white border border-slate-200 overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200">
              <h2 id="confirm-retry-title" className="text-base font-bold text-slate-900">
                Confirmar Reenvio de Email
              </h2>
            </div>
            <div className="p-6 space-y-3 text-sm text-slate-700">
              <p>
                Pretende reenviar o email de aviso para{' '}
                <strong className="text-slate-900">{confirmRetryItem.cliente}</strong> (
                <span className="font-mono text-xs">{confirmRetryItem.email}</span>) através da
                conta <strong className="font-mono text-xs">{activeSenderEmail}</strong>?
              </p>
            </div>
            <div className="px-6 py-4 border-t border-slate-200 flex items-center justify-end gap-2.5">
              <button
                type="button"
                onClick={() => setConfirmRetryItem(null)}
                className="min-h-[42px] rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={() => {
                  const id = confirmRetryItem.id;
                  setConfirmRetryItem(null);
                  onRetrySingle(id);
                }}
                className="min-h-[42px] rounded-lg bg-blue-700 px-4 py-2 text-sm font-medium text-white hover:bg-blue-800 cursor-pointer"
              >
                Confirmar Reenvio
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
