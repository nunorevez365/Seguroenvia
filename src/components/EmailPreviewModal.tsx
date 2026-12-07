import React, { useState } from 'react';
import { X } from 'lucide-react';
import { DispatchItem } from '../types/insurance';
import { formatCurrency } from '../utils/excelParser';

interface EmailPreviewModalProps {
  item: DispatchItem | null;
  onClose: () => void;
}

export const EmailPreviewModal: React.FC<EmailPreviewModalProps> = ({
  item,
  onClose,
}) => {
  const [viewMode, setViewMode] = useState<'visual' | 'texto'>('visual');

  if (!item) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-900/50 p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="preview-modal-title"
    >
      <div className="w-full max-w-2xl rounded-t-2xl sm:rounded-xl bg-white border border-slate-200 max-h-[90vh] flex flex-col">
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200 shrink-0">
          <div className="min-w-0 pr-4">
            <h2 id="preview-modal-title" className="text-base font-bold text-slate-900 truncate">
              Pré-visualização do Email
            </h2>
            <p className="text-xs text-slate-500 mt-0.5 truncate">
              {item.cliente} · {item.records.length}{' '}
              {item.records.length === 1 ? 'recibo' : 'recibos'} ·{' '}
              <span className="font-mono tabular-nums">{formatCurrency(item.totalAmount)}</span>
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar pré-visualização"
            className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-900 shrink-0 cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="px-6 py-3 bg-slate-50 border-b border-slate-200 space-y-1.5 text-sm shrink-0">
          <div className="flex items-baseline gap-2">
            <span className="text-xs font-medium text-slate-500 w-16 shrink-0">Para:</span>
            <span className="font-mono text-xs text-slate-900 truncate">
              {item.email || 'Sem endereço de email'}
            </span>
          </div>
          <div className="flex items-baseline gap-2">
            <span className="text-xs font-medium text-slate-500 w-16 shrink-0">Assunto:</span>
            <span className="font-medium text-slate-900 text-sm">{item.subject}</span>
          </div>
          <div className="pt-2 flex items-center gap-1">
            <div className="inline-flex items-center gap-1 p-1 bg-slate-200/70 rounded-lg">
              <button
                type="button"
                onClick={() => setViewMode('visual')}
                className={`px-3 py-1 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                  viewMode === 'visual'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Formato Email (HTML)
              </button>
              <button
                type="button"
                onClick={() => setViewMode('texto')}
                className={`px-3 py-1 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                  viewMode === 'texto'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Texto Simples
              </button>
            </div>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto bg-slate-50">
          {viewMode === 'visual' ? (
            <iframe
              title="Pré-visualização HTML do email"
              srcDoc={item.htmlBody}
              sandbox=""
              className="w-full h-[440px] bg-slate-50 block"
            />
          ) : (
            <div className="p-4 sm:p-6">
              <pre className="whitespace-pre-wrap font-sans text-sm text-slate-800 leading-relaxed bg-white p-4 rounded-lg border border-slate-200">
                {item.textBody}
              </pre>
            </div>
          )}
        </div>

        <div className="px-6 py-3.5 border-t border-slate-200 flex justify-end shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[42px] rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800 cursor-pointer"
          >
            Fechar
          </button>
        </div>
      </div>
    </div>
  );
};
