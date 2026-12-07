import React, { useState } from 'react';
import {
  CheckCircle2,
  Lock,
  MailCheck,
  Plus,
  Save,
  Send,
  ShieldCheck,
  Smartphone,
  Trash2,
  X,
} from 'lucide-react';
import { AntiSpamRules } from '../types/insurance';
import { SmtpAccountInfo, SmtpDefaults } from '../services/smtpService';
import { DEFAULT_ANTI_SPAM_RULES } from '../utils/antiSpam';
import { isValidEmail } from '../utils/excelParser';

export interface SavedSmtpConfig {
  email: string;
  fromName: string;
  smtpHost: string;
  smtpPort: number;
  imapHost: string;
  imapPort: number;
}

interface SettingsTabProps {
  savedConfig: SavedSmtpConfig;
  onSaveConfig: (next: SavedSmtpConfig) => void;
  antiSpamRules: AntiSpamRules;
  onChangeAntiSpamRules: (next: AntiSpamRules) => void;
  quotaUsage: { sentLastHour: number; sentToday: number };
  sentHistoryCount: number;
  onClearHistory: () => void;
  smtpAccount: SmtpAccountInfo | null;
  isSmtpLoggingIn: boolean;
  authError: string | null;
  onSmtpLogin: (params: SavedSmtpConfig & { password: string }) => Promise<void>;
  onSmtpLogout: () => void;
  onSendTestEmail: (toEmail: string) => Promise<void>;
  onOpenAndroidGuide: () => void;
}

interface ServerPreset {
  id: string;
  label: string;
  smtpHost: string;
  smtpPort: number;
  imapHost: string;
  imapPort: number;
}

const SERVER_PRESETS: ServerPreset[] = [
  {
    id: 'regrafeliz',
    label: 'Regra Feliz / cPanel (SSL 465)',
    smtpHost: 'mail.regrafeliz.pt',
    smtpPort: 465,
    imapHost: 'mail.regrafeliz.pt',
    imapPort: 993,
  },
  {
    id: 'regrafeliz_tls',
    label: 'Regra Feliz / cPanel (STARTTLS 587)',
    smtpHost: 'mail.regrafeliz.pt',
    smtpPort: 587,
    imapHost: 'mail.regrafeliz.pt',
    imapPort: 993,
  },
  {
    id: 'office365',
    label: 'Microsoft 365 / Outlook',
    smtpHost: 'smtp.office365.com',
    smtpPort: 587,
    imapHost: 'outlook.office365.com',
    imapPort: 993,
  },
  {
    id: 'google',
    label: 'Google Workspace (SMTP)',
    smtpHost: 'smtp.gmail.com',
    smtpPort: 465,
    imapHost: 'imap.gmail.com',
    imapPort: 993,
  },
];

export const SettingsTab: React.FC<SettingsTabProps> = ({
  savedConfig,
  onSaveConfig,
  antiSpamRules,
  onChangeAntiSpamRules,
  quotaUsage,
  sentHistoryCount,
  onClearHistory,
  smtpAccount,
  isSmtpLoggingIn,
  authError,
  onSmtpLogin,
  onSmtpLogout,
  onSendTestEmail,
  onOpenAndroidGuide,
}) => {
  const [form, setForm] = useState<SavedSmtpConfig>(savedConfig);
  const [password, setPassword] = useState('');
  const [savedFeedback, setSavedFeedback] = useState<string | null>(null);
  const [blockedInput, setBlockedInput] = useState('');

  // Test email state
  const [testRecipient, setTestRecipient] = useState(
    savedConfig.email || 'geral@regrafeliz.pt'
  );
  const [confirmTestOpen, setConfirmTestOpen] = useState(false);
  const [isSendingTest, setIsSendingTest] = useState(false);
  const [testFeedback, setTestFeedback] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);

  const applyPreset = (preset: ServerPreset) => {
    setForm((prev) => ({
      ...prev,
      smtpHost: preset.smtpHost,
      smtpPort: preset.smtpPort,
      imapHost: preset.imapHost,
      imapPort: preset.imapPort,
    }));
    setSavedFeedback(null);
  };

  const handleSaveOnly = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned: SavedSmtpConfig = {
      email: form.email.trim(),
      fromName: form.fromName.trim() || 'Regra Feliz — Mediação de Seguros',
      smtpHost: form.smtpHost.trim(),
      smtpPort: Number(form.smtpPort) || 465,
      imapHost: form.imapHost.trim() || form.smtpHost.trim(),
      imapPort: Number(form.imapPort) || 993,
    };
    setForm(cleaned);
    onSaveConfig(cleaned);
    if (!testRecipient) setTestRecipient(cleaned.email);
    setSavedFeedback('Configurações SMTP/IMAP gravadas neste dispositivo.');
  };

  const handleConnectAndSave = async () => {
    const cleaned: SavedSmtpConfig = {
      email: form.email.trim(),
      fromName: form.fromName.trim() || 'Regra Feliz — Mediação de Seguros',
      smtpHost: form.smtpHost.trim(),
      smtpPort: Number(form.smtpPort) || 465,
      imapHost: form.imapHost.trim() || form.smtpHost.trim(),
      imapPort: Number(form.imapPort) || 993,
    };
    setForm(cleaned);
    onSaveConfig(cleaned);
    await onSmtpLogin({ ...cleaned, password });
    setPassword('');
  };

  const handleConfirmSendTest = async () => {
    setConfirmTestOpen(false);
    setIsSendingTest(true);
    setTestFeedback(null);
    try {
      await onSendTestEmail(testRecipient.trim());
      setTestFeedback({
        type: 'success',
        message: `Email de teste enviado com sucesso para ${testRecipient.trim()}.`,
      });
    } catch (err: unknown) {
      setTestFeedback({
        type: 'error',
        message:
          err instanceof Error
            ? err.message
            : 'Não foi possível enviar o email de teste.',
      });
    } finally {
      setIsSendingTest(false);
    }
  };

  const handleAddBlocked = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = blockedInput.trim().toLowerCase();
    if (!isValidEmail(clean)) return;
    if (antiSpamRules.blockedEmails.includes(clean)) {
      setBlockedInput('');
      return;
    }
    onChangeAntiSpamRules({
      ...antiSpamRules,
      blockedEmails: [clean, ...antiSpamRules.blockedEmails],
    });
    setBlockedInput('');
  };

  const handleRemoveBlocked = (emailToRemove: string) => {
    onChangeAntiSpamRules({
      ...antiSpamRules,
      blockedEmails: antiSpamRules.blockedEmails.filter((e) => e !== emailToRemove),
    });
  };

  const pacingPreset =
    antiSpamRules.minDelaySeconds >= 15
      ? 'lento'
      : antiSpamRules.minDelaySeconds >= 8
        ? 'seguro'
        : 'moderado';

  const setPacingPreset = (mode: 'moderado' | 'seguro' | 'lento') => {
    if (mode === 'moderado') {
      onChangeAntiSpamRules({ ...antiSpamRules, minDelaySeconds: 4, maxDelaySeconds: 8 });
    } else if (mode === 'seguro') {
      onChangeAntiSpamRules({ ...antiSpamRules, minDelaySeconds: 8, maxDelaySeconds: 15 });
    } else {
      onChangeAntiSpamRules({ ...antiSpamRules, minDelaySeconds: 15, maxDelaySeconds: 30 });
    }
  };

  return (
    <div className="space-y-6">
      {/* 1. Anti-Spam & Domain Reputation Rules */}
      <section className="rounded-xl border border-slate-200 bg-white p-5 sm:p-6 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <ShieldCheck className="h-5 w-5 text-emerald-700 shrink-0" aria-hidden="true" />
              <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-slate-900">
                Regras Anti-Spam e Proteção de Domínio
              </h1>
            </div>
            <p className="text-sm text-slate-600 max-w-2xl">
              Estas regras protegem a reputação de{' '}
              <strong className="font-mono text-slate-900">{savedConfig.email}</strong> para que os
              avisos cheguem sempre à caixa principal dos clientes e nunca sejam marcados como
              spam.
            </p>
          </div>
          <button
            type="button"
            onClick={() =>
              onChangeAntiSpamRules({
                ...DEFAULT_ANTI_SPAM_RULES,
                blockedEmails: antiSpamRules.blockedEmails,
              })
            }
            className="text-xs font-medium text-blue-700 hover:underline self-start whitespace-nowrap cursor-pointer"
          >
            Repor regras recomendadas
          </button>
        </div>

        {/* Quota Usage Strip */}
        <div className="grid grid-cols-1 sm:grid-cols-3 rounded-lg border border-slate-200 bg-slate-50/70 divide-y sm:divide-y-0 sm:divide-x divide-slate-200">
          <div className="p-3.5">
            <p className="text-xs text-slate-500">Enviados na última hora</p>
            <p className="mt-0.5 text-lg font-bold font-mono tabular-nums text-slate-900">
              {quotaUsage.sentLastHour} / {antiSpamRules.maxPerHour}
            </p>
          </div>
          <div className="p-3.5">
            <p className="text-xs text-slate-500">Enviados hoje</p>
            <p className="mt-0.5 text-lg font-bold font-mono tabular-nums text-slate-900">
              {quotaUsage.sentToday} / {antiSpamRules.maxPerDay}
            </p>
          </div>
          <div className="p-3.5 flex items-center justify-between gap-2">
            <div>
              <p className="text-xs text-slate-500">Histórico anti-duplicados</p>
              <p className="mt-0.5 text-lg font-bold font-mono tabular-nums text-slate-900">
                {sentHistoryCount} registos
              </p>
            </div>
            {sentHistoryCount > 0 && (
              <button
                type="button"
                onClick={onClearHistory}
                className="text-xs font-medium text-slate-600 hover:text-red-700 cursor-pointer"
              >
                Limpar
              </button>
            )}
          </div>
        </div>

        {/* Cadence & Limits Controls */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <label className="block space-y-1.5">
            <span className="text-xs font-semibold text-slate-700">
              Ritmo humano entre emails
            </span>
            <select
              value={pacingPreset}
              onChange={(e) =>
                setPacingPreset(e.target.value as 'moderado' | 'seguro' | 'lento')
              }
              className="w-full min-h-[44px] rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
            >
              <option value="seguro">Seguro: 8 a 15 seg (Recomendado)</option>
              <option value="lento">Ultra-seguro: 15 a 30 seg</option>
              <option value="moderado">Moderado: 4 a 8 seg</option>
            </select>
          </label>

          <label className="block space-y-1.5">
            <span className="text-xs font-semibold text-slate-700">Limite por hora</span>
            <select
              value={antiSpamRules.maxPerHour}
              onChange={(e) =>
                onChangeAntiSpamRules({
                  ...antiSpamRules,
                  maxPerHour: Number(e.target.value),
                })
              }
              className="w-full min-h-[44px] rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-mono text-slate-900"
            >
              <option value={25}>25 emails / hora</option>
              <option value={40}>40 emails / hora (Recomendado)</option>
              <option value={60}>60 emails / hora</option>
              <option value={100}>100 emails / hora</option>
            </select>
          </label>

          <label className="block space-y-1.5">
            <span className="text-xs font-semibold text-slate-700">Limite por dia</span>
            <select
              value={antiSpamRules.maxPerDay}
              onChange={(e) =>
                onChangeAntiSpamRules({
                  ...antiSpamRules,
                  maxPerDay: Number(e.target.value),
                })
              }
              className="w-full min-h-[44px] rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-mono text-slate-900"
            >
              <option value={100}>100 emails / dia</option>
              <option value={150}>150 emails / dia (Recomendado)</option>
              <option value={250}>250 emails / dia</option>
              <option value={400}>400 emails / dia</option>
            </select>
          </label>

          <label className="block space-y-1.5">
            <span className="text-xs font-semibold text-slate-700">
              Bloquear recibo duplicado
            </span>
            <select
              value={antiSpamRules.duplicateWindowDays}
              onChange={(e) =>
                onChangeAntiSpamRules({
                  ...antiSpamRules,
                  duplicateWindowDays: Number(e.target.value),
                })
              }
              className="w-full min-h-[44px] rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
            >
              <option value={1}>Últimas 24 horas</option>
              <option value={7}>Últimos 7 dias (Recomendado)</option>
              <option value={15}>Últimos 15 dias</option>
              <option value={30}>Últimos 30 dias</option>
              <option value={0}>Desativado</option>
            </select>
          </label>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2 border-t border-slate-200 text-sm">
          <label className="flex items-start gap-2.5 text-slate-700 cursor-pointer">
            <input
              type="checkbox"
              checked={antiSpamRules.businessHoursOnly}
              onChange={(e) =>
                onChangeAntiSpamRules({
                  ...antiSpamRules,
                  businessHoursOnly: e.target.checked,
                })
              }
              className="mt-1 h-4 w-4 rounded border-slate-300 text-blue-700"
            />
            <span>
              <strong>Restringir ao horário comercial</strong> (08:00 às 20:00) para evitar enviar
              avisos de madrugada aos clientes.
            </span>
          </label>

          <div className="text-xs text-slate-600 space-y-1">
            <p>
              <strong>Pausa de arrefecimento automática:</strong> pausa de{' '}
              <span className="font-mono">{antiSpamRules.cooldownSeconds}s</span> a cada{' '}
              <span className="font-mono">{antiSpamRules.cooldownEvery}</span> emails enviados.
            </p>
            <p>
              <strong>Proteção contra bloqueio:</strong> pausa o lote automaticamente se ocorrerem{' '}
              <span className="font-mono">{antiSpamRules.autoPauseOnErrors}</span> erros seguidos
              no servidor.
            </p>
          </div>
        </div>

        {/* Opt-out / Suppression List */}
        <div className="pt-4 border-t border-slate-200 space-y-3">
          <div className="space-y-0.5">
            <h2 className="text-sm font-semibold text-slate-900">
              Lista de Exclusão (Não Enviar / RGPD)
            </h2>
            <p className="text-xs text-slate-500">
              Clientes que peçam para não receber avisos por email ficam bloqueados automaticamente
              mesmo que voltem a aparecer no Excel.
            </p>
          </div>
          <form onSubmit={handleAddBlocked} className="flex flex-col sm:flex-row gap-2">
            <input
              type="email"
              value={blockedInput}
              onChange={(e) => setBlockedInput(e.target.value)}
              placeholder="cliente-sem-email@exemplo.pt"
              className="flex-1 min-h-[42px] rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-mono text-slate-900 focus:border-blue-600 focus:outline-none"
            />
            <button
              type="submit"
              disabled={!isValidEmail(blockedInput)}
              className="min-h-[42px] inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-800 hover:bg-slate-50 disabled:opacity-40 whitespace-nowrap cursor-pointer"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              <span>Bloquear endereço</span>
            </button>
          </form>

          {antiSpamRules.blockedEmails.length > 0 && (
            <div className="divide-y divide-slate-100 rounded-lg border border-slate-200">
              {antiSpamRules.blockedEmails.map((email) => (
                <div
                  key={email}
                  className="px-3.5 py-2 flex items-center justify-between gap-2 text-xs"
                >
                  <span className="font-mono text-slate-700 truncate">{email}</span>
                  <button
                    type="button"
                    onClick={() => handleRemoveBlocked(email)}
                    aria-label={`Remover ${email} da lista de exclusão`}
                    className="min-h-[34px] min-w-[34px] inline-flex items-center justify-center rounded-md text-slate-400 hover:text-red-700 hover:bg-red-50 cursor-pointer"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      </section>

      {/* 2. SMTP/IMAP Settings Card */}
      <section className="rounded-xl border border-slate-200 bg-white p-5 sm:p-6 space-y-6">
        <div className="space-y-1">
          <h2 className="text-lg sm:text-xl font-bold tracking-tight text-slate-900">
            Conta SMTP / IMAP ({savedConfig.email})
          </h2>
          <p className="text-sm text-slate-600 max-w-2xl">
            Grave aqui os dados do servidor de email. Ficam guardados permanentemente neste
            dispositivo.
          </p>
        </div>

        <div className="space-y-2">
          <span className="text-xs font-semibold text-slate-600 block">
            Perfis rápidos de servidor
          </span>
          <div className="flex flex-wrap gap-2">
            {SERVER_PRESETS.map((preset) => (
              <button
                key={preset.id}
                type="button"
                onClick={() => applyPreset(preset)}
                className="min-h-[38px] rounded-lg border border-slate-300 bg-slate-50 px-3 py-1.5 text-xs font-medium text-slate-700 hover:border-blue-500 hover:text-blue-700 hover:bg-white transition-colors cursor-pointer"
              >
                {preset.label}
              </button>
            ))}
          </div>
        </div>

        <form onSubmit={handleSaveOnly} className="space-y-5">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <label className="block space-y-1.5">
              <span className="text-xs font-semibold text-slate-700">
                Endereço de Email (Remetente)
              </span>
              <input
                type="email"
                required
                value={form.email}
                onChange={(e) => {
                  setForm({ ...form, email: e.target.value });
                  setSavedFeedback(null);
                }}
                placeholder="geral@regrafeliz.pt"
                className="w-full min-h-[44px] rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-mono text-slate-900 focus:border-blue-600 focus:outline-none"
              />
            </label>

            <label className="block space-y-1.5">
              <span className="text-xs font-semibold text-slate-700">
                Nome Apresentado aos Clientes
              </span>
              <input
                type="text"
                required
                value={form.fromName}
                onChange={(e) => {
                  setForm({ ...form, fromName: e.target.value });
                  setSavedFeedback(null);
                }}
                placeholder="Regra Feliz — Mediação de Seguros"
                className="w-full min-h-[44px] rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
              />
            </label>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 pt-2 border-t border-slate-200">
            <label className="block space-y-1.5">
              <span className="text-xs font-semibold text-slate-700">
                Servidor de Saída (SMTP)
              </span>
              <input
                type="text"
                required
                value={form.smtpHost}
                onChange={(e) => {
                  setForm({ ...form, smtpHost: e.target.value });
                  setSavedFeedback(null);
                }}
                placeholder="mail.regrafeliz.pt"
                className="w-full min-h-[44px] rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-mono text-slate-900 focus:border-blue-600 focus:outline-none"
              />
            </label>

            <label className="block space-y-1.5">
              <span className="text-xs font-semibold text-slate-700">Porta SMTP</span>
              <select
                value={form.smtpPort}
                onChange={(e) => {
                  setForm({ ...form, smtpPort: Number(e.target.value) });
                  setSavedFeedback(null);
                }}
                className="w-full min-h-[44px] rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-mono text-slate-900 focus:border-blue-600 focus:outline-none"
              >
                <option value={465}>465 (SSL/TLS)</option>
                <option value={587}>587 (STARTTLS)</option>
                <option value={25}>25 (Padrão)</option>
                <option value={2525}>2525 (Alternativa)</option>
              </select>
            </label>

            <label className="block space-y-1.5">
              <span className="text-xs font-semibold text-slate-700">
                Servidor de Entrada (IMAP)
              </span>
              <input
                type="text"
                required
                value={form.imapHost}
                onChange={(e) => {
                  setForm({ ...form, imapHost: e.target.value });
                  setSavedFeedback(null);
                }}
                placeholder="mail.regrafeliz.pt"
                className="w-full min-h-[44px] rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-mono text-slate-900 focus:border-blue-600 focus:outline-none"
              />
            </label>

            <label className="block space-y-1.5">
              <span className="text-xs font-semibold text-slate-700">Porta IMAP</span>
              <select
                value={form.imapPort}
                onChange={(e) => {
                  setForm({ ...form, imapPort: Number(e.target.value) });
                  setSavedFeedback(null);
                }}
                className="w-full min-h-[44px] rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-mono text-slate-900 focus:border-blue-600 focus:outline-none"
              >
                <option value={993}>993 (SSL/TLS)</option>
                <option value={143}>143 (STARTTLS)</option>
              </select>
            </label>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
            <button
              type="submit"
              className="inline-flex items-center justify-center gap-2 rounded-lg bg-slate-900 px-4 py-2.5 min-h-[44px] text-sm font-medium text-white hover:bg-slate-800 transition-colors cursor-pointer"
            >
              <Save className="h-4 w-4" aria-hidden="true" />
              <span>Gravar Configurações SMTP</span>
            </button>

            {savedFeedback && (
              <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-700">
                <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{savedFeedback}</span>
              </span>
            )}
          </div>
        </form>
      </section>

      {/* 3. Session Activation & Test Email Card */}
      <section className="rounded-xl border border-slate-200 bg-white p-5 sm:p-6 space-y-4">
        <div className="space-y-1">
          <h2 className="text-lg font-bold text-slate-900">
            Testar Ligação e Ativar Envio
          </h2>
          <p className="text-sm text-slate-600">
            Por segurança, a palavra-passe não fica gravada em texto no dispositivo — mantém-se
            ativa em memória durante 4 horas após iniciar sessão.
          </p>
        </div>

        {!smtpAccount ? (
          <div className="flex flex-col sm:flex-row items-stretch sm:items-end gap-3">
            <label className="flex-1 space-y-1.5">
              <span className="text-xs font-semibold text-slate-700">
                Palavra-passe de {form.email || 'geral@regrafeliz.pt'}
              </span>
              <input
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Introduza a palavra-passe da conta de email"
                autoComplete="current-password"
                className="w-full min-h-[44px] rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
              />
            </label>
            <button
              type="button"
              disabled={isSmtpLoggingIn || !form.email || !form.smtpHost || !password}
              onClick={handleConnectAndSave}
              className="min-h-[44px] inline-flex items-center justify-center gap-2 rounded-lg bg-blue-700 px-5 py-2.5 text-sm font-medium text-white hover:bg-blue-800 disabled:opacity-40 whitespace-nowrap cursor-pointer"
            >
              <Lock className="h-4 w-4" aria-hidden="true" />
              <span>
                {isSmtpLoggingIn ? 'A testar servidor...' : 'Gravar e Ligar SMTP'}
              </span>
            </button>
          </div>
        ) : (
          <div className="space-y-4">
            <div className="rounded-lg border border-emerald-200 bg-emerald-50/70 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="space-y-0.5 text-sm">
                <div className="inline-flex items-center gap-2 font-semibold text-emerald-900">
                  <MailCheck className="h-4 w-4 text-emerald-700" aria-hidden="true" />
                  <span>Conta SMTP ligada: {smtpAccount.email}</span>
                </div>
                <div className="text-xs text-emerald-800 font-mono">
                  {smtpAccount.smtpHost}:{smtpAccount.smtpPort} ·{' '}
                  {smtpAccount.imapVerified
                    ? 'IMAP ativo (deteta devoluções e respostas)'
                    : 'SMTP pronto para envio'}
                </div>
              </div>
              <button
                type="button"
                onClick={onSmtpLogout}
                className="min-h-[40px] rounded-lg border border-emerald-300 bg-white px-3.5 py-1.5 text-xs font-medium text-emerald-900 hover:bg-emerald-50 whitespace-nowrap self-start sm:self-center cursor-pointer"
              >
                Desligar sessão
              </button>
            </div>

            <div className="pt-2 border-t border-slate-200 flex flex-col sm:flex-row items-stretch sm:items-end gap-3">
              <label className="flex-1 space-y-1.5">
                <span className="text-xs font-semibold text-slate-700">
                  Enviar email de teste para confirmar entrega
                </span>
                <input
                  type="email"
                  value={testRecipient}
                  onChange={(e) => setTestRecipient(e.target.value)}
                  placeholder="geral@regrafeliz.pt"
                  className="w-full min-h-[44px] rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-mono text-slate-900 focus:border-blue-600 focus:outline-none"
                />
              </label>
              <button
                type="button"
                disabled={isSendingTest || !testRecipient.includes('@')}
                onClick={() => setConfirmTestOpen(true)}
                className="min-h-[44px] inline-flex items-center justify-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-sm font-medium text-slate-800 hover:bg-slate-50 disabled:opacity-40 whitespace-nowrap cursor-pointer"
              >
                <Send className="h-4 w-4 text-blue-700" aria-hidden="true" />
                <span>{isSendingTest ? 'A enviar teste...' : 'Enviar Email de Teste'}</span>
              </button>
            </div>

            {testFeedback && (
              <div
                className={`rounded-lg border px-4 py-3 text-sm ${
                  testFeedback.type === 'success'
                    ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
                    : 'border-red-200 bg-red-50 text-red-800'
                }`}
              >
                {testFeedback.message}
              </div>
            )}
          </div>
        )}

        {authError && (
          <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
            {authError}
          </div>
        )}
      </section>

      {/* 4. Android / APK Packaging (kept cleanly here, NOT cluttering the top header) */}
      <section className="rounded-xl border border-slate-200 bg-white p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-1">
          <h2 className="text-base font-bold text-slate-900">
            Versão Android e Compilação APK (Codemagic.io)
          </h2>
          <p className="text-sm text-slate-600 max-w-2xl">
            Compatível com todos os telemóveis Android (Android 7.0 a 15). Consulte aqui as
            instruções de instalação direta ou de compilação do ficheiro <strong>.apk</strong> no{' '}
            <strong>codemagic.io</strong>.
          </p>
        </div>
        <button
          type="button"
          onClick={onOpenAndroidGuide}
          className="min-h-[44px] inline-flex items-center justify-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-sm font-medium text-slate-800 hover:bg-slate-50 whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Smartphone className="h-4 w-4 text-blue-700" aria-hidden="true" />
          <span>Ver Guia Android / APK</span>
        </button>
      </section>

      {/* Explicit Confirmation Modal for Test Email */}
      {confirmTestOpen && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-900/50 p-0 sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="confirm-test-email-title"
        >
          <div className="w-full max-w-md rounded-t-2xl sm:rounded-xl bg-white border border-slate-200 overflow-hidden">
            <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200">
              <h3 id="confirm-test-email-title" className="text-base font-bold text-slate-900">
                Confirmar Email de Teste
              </h3>
              <button
                type="button"
                onClick={() => setConfirmTestOpen(false)}
                aria-label="Cancelar"
                className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="p-6 text-sm text-slate-700">
              Vai enviar um email de teste a partir de{' '}
              <strong className="font-mono text-slate-900">{smtpAccount?.email}</strong> para{' '}
              <strong className="font-mono text-slate-900">{testRecipient.trim()}</strong>.
            </div>
            <div className="px-6 py-4 border-t border-slate-200 flex justify-end gap-2.5">
              <button
                type="button"
                onClick={() => setConfirmTestOpen(false)}
                className="min-h-[42px] rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={handleConfirmSendTest}
                className="min-h-[42px] rounded-lg bg-blue-700 px-4 py-2 text-sm font-medium text-white hover:bg-blue-800 cursor-pointer"
              >
                Enviar Teste
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export function defaultsToSavedConfig(defaults: SmtpDefaults): SavedSmtpConfig {
  return {
    email: defaults.defaultEmail,
    fromName: defaults.defaultFromName,
    smtpHost: defaults.defaultSmtpHost,
    smtpPort: defaults.defaultSmtpPort,
    imapHost: defaults.defaultImapHost,
    imapPort: defaults.defaultImapPort,
  };
}
