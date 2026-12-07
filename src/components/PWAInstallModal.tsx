import React, { useState } from 'react';
import { Check, Copy, Download, Smartphone, WifiOff, X } from 'lucide-react';
import { useOnlineStatus, usePWAInstall } from '../hooks/usePWAInstall';

interface PWAInstallButtonProps {
  onOpenGuide: () => void;
}

export const PWAInstallButton: React.FC<PWAInstallButtonProps> = ({ onOpenGuide }) => {
  const { isInstallable, isInstalled, install } = usePWAInstall();

  if (isInstalled) {
    return null;
  }

  const handleClick = async () => {
    if (isInstallable) {
      const accepted = await install();
      if (!accepted) {
        onOpenGuide();
      }
      return;
    }
    onOpenGuide();
  };

  return (
    <button
      type="button"
      onClick={handleClick}
      className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-3.5 py-2 min-h-[40px] text-sm font-medium text-slate-800 hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
    >
      <Smartphone className="h-4 w-4 text-blue-700" aria-hidden="true" />
      <span>Instalar Android</span>
    </button>
  );
};

export const OfflineIndicator: React.FC = () => {
  const isOnline = useOnlineStatus();

  if (isOnline) return null;

  return (
    <div
      role="status"
      className="fixed bottom-20 md:bottom-4 left-4 z-50 flex items-center gap-2 rounded-lg border border-amber-300 bg-amber-50 px-3.5 py-2 text-xs font-medium text-amber-900 shadow-sm"
    >
      <WifiOff className="h-4 w-4 text-amber-700 shrink-0" aria-hidden="true" />
      <span>Sem ligação à internet — os envios por Gmail precisam de rede.</span>
    </div>
  );
};

interface AndroidInstallModalProps {
  open: boolean;
  onClose: () => void;
}

export const AndroidInstallModal: React.FC<AndroidInstallModalProps> = ({
  open,
  onClose,
}) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [copiedUrl, setCopiedUrl] = useState(false);

  if (!open) return null;

  const currentUrl = typeof window !== 'undefined' ? window.location.origin : '';

  const handleCopyUrl = async () => {
    try {
      await navigator.clipboard.writeText(currentUrl);
      setCopiedUrl(true);
      setTimeout(() => setCopiedUrl(false), 2000);
    } catch {
      // Fallback ignored
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-900/50 p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="android-modal-title"
    >
      <div className="w-full max-w-lg rounded-t-2xl sm:rounded-xl bg-white border border-slate-200 max-h-[90vh] overflow-y-auto">
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200">
          <h2 id="android-modal-title" className="text-lg font-bold text-slate-900">
            Instalar no Telemóvel Android (ou Gerar APK)
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar"
            className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-900 cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="p-6 space-y-6">
          {isInstalled ? (
            <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-900">
              A aplicação SeguroEnvio já está instalada neste dispositivo em modo nativo.
            </div>
          ) : (
            <>
              <section className="space-y-3">
                <div className="flex items-baseline justify-between gap-4">
                  <h3 className="text-base font-semibold text-slate-900">
                    1. Instalação direta no Android (Recomendada)
                  </h3>
                  <span className="text-xs font-medium text-blue-700 whitespace-nowrap">
                    10 segundos
                  </span>
                </div>
                <p className="text-sm text-slate-600 leading-relaxed">
                  Funciona como uma aplicação Android normal — fica com ícone no ecrã inicial,
                  abre em ecrã inteiro sem barra do navegador e carrega ficheiros Excel diretamente
                  da pasta Transferências ou WhatsApp.
                </p>

                {isInstallable ? (
                  <button
                    type="button"
                    onClick={async () => {
                      await install();
                    }}
                    className="w-full min-h-[44px] inline-flex items-center justify-center gap-2 rounded-lg bg-blue-700 px-4 py-2.5 text-sm font-medium text-white hover:bg-blue-800 transition-colors cursor-pointer"
                  >
                    <Download className="h-4 w-4" aria-hidden="true" />
                    <span>Instalar SeguroEnvio agora</span>
                  </button>
                ) : isIOS ? (
                  <ol className="text-sm text-slate-700 space-y-1.5 list-decimal list-inside">
                    <li>Abra esta página no Safari do iPhone.</li>
                    <li>
                      Toque no botão <strong>Partilhar</strong> na barra inferior.
                    </li>
                    <li>
                      Escolha <strong>Adicionar ao Ecrã Principal</strong>.
                    </li>
                  </ol>
                ) : (
                  <ol className="text-sm text-slate-700 space-y-1.5 list-decimal list-inside">
                    <li>Abra o link desta aplicação no Google Chrome do telemóvel Android.</li>
                    <li>
                      Toque no menu <strong>⋮</strong> (canto superior direito).
                    </li>
                    <li>
                      Toque em <strong>Instalar aplicação</strong> ou{' '}
                      <strong>Adicionar ao ecrã principal</strong>.
                    </li>
                  </ol>
                )}
              </section>

              <hr className="border-slate-200" />

              <section className="space-y-3">
                <div className="flex items-baseline justify-between gap-4">
                  <h3 className="text-base font-semibold text-slate-900">
                    2. Gerar ficheiro .APK no Codemagic.io
                  </h3>
                  <span className="text-xs font-medium text-emerald-700 whitespace-nowrap">
                    codemagic.yaml incluído
                  </span>
                </div>
                <p className="text-sm text-slate-600 leading-relaxed">
                  Este projeto já inclui os ficheiros <strong>codemagic.yaml</strong> e{' '}
                  <strong>capacitor.config.ts</strong> prontos para compilar um ficheiro{' '}
                  <strong>.apk</strong> Android nativo automaticamente:
                </p>

                <ol className="text-sm text-slate-700 space-y-1.5 list-decimal list-inside">
                  <li>Exporte ou envie o código deste projeto para um repositório GitHub.</li>
                  <li>
                    Aceda a <strong>codemagic.io</strong>, associe o repositório e escolha o
                    workflow <strong>SeguroEnvio Android APK (Instalável Direto)</strong>.
                  </li>
                  <li>
                    Clique em <strong>Start new build</strong> e descarregue o ficheiro{' '}
                    <strong>app-debug.apk</strong> gerado nos Artifacts para instalar no telemóvel.
                  </li>
                </ol>

                <div className="flex items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2">
                  <span className="font-mono text-xs text-slate-700 truncate flex-1">
                    {currentUrl}
                  </span>
                  <button
                    type="button"
                    onClick={handleCopyUrl}
                    className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    {copiedUrl ? (
                      <>
                        <Check className="h-3.5 w-3.5 text-emerald-700" />
                        <span>Copiado</span>
                      </>
                    ) : (
                      <>
                        <Copy className="h-3.5 w-3.5" />
                        <span>Copiar URL servidor</span>
                      </>
                    )}
                  </button>
                </div>
              </section>
            </>
          )}
        </div>

        <div className="px-6 py-4 border-t border-slate-200 flex justify-end">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[42px] rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-800 hover:bg-slate-50 cursor-pointer"
          >
            Fechar
          </button>
        </div>
      </div>
    </div>
  );
};
