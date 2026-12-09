import React, { useMemo, useState } from 'react';
import { RotateCcw } from 'lucide-react';
import { EmailTemplateConfig, InsuranceRecord } from '../types/insurance';
import {
  DEFAULT_TEMPLATES,
  renderGroupedRecordsEmail,
  renderSingleRecordEmail,
} from '../utils/templates';

interface TemplatesTabProps {
  templates: EmailTemplateConfig;
  onChangeTemplates: (next: EmailTemplateConfig) => void;
  sampleRecords: InsuranceRecord[];
}

type TemplateKind = 'multibanco' | 'debito' | 'estorno' | 'agrupado';

const VARIABLES_SINGLE = [
  '{cliente}',
  '{apolice}',
  '{recibo}',
  '{ramo}',
  '{seguradora}',
  '{matricula}',
  '{data_inicio}',
  '{data_fim}',
  '{fracionamento}',
  '{valor}',
  '{entidade}',
  '{referencia}',
  '{assinatura}',
];

const VARIABLES_GROUPED = [
  '{cliente}',
  '{quantidade}',
  '{apolice}',
  '{recibo}',
  '{valor}',
  '{lista_recibos}',
  '{assinatura}',
];

export const TemplatesTab: React.FC<TemplatesTabProps> = ({
  templates,
  onChangeTemplates,
  sampleRecords,
}) => {
  const [activeKind, setActiveKind] = useState<TemplateKind>('multibanco');

  const previewEmail = useMemo(() => {
    const fallbackMb: InsuranceRecord = {
      id: 'pv-mb',
      rowNumber: 2,
      cliente: 'AUGUSTO FIALHO MENDES',
      email: 'augusto.fialho@exemplo.pt',
      emailSource: 'excel',
      especie: 'CONTI',
      descricao: 'AUTOM',
      dataInicio: '02-02-2026',
      dataFim: '01-05-2026',
      fracionamento: 'Trim',
      matricula: '37-95-XG',
      total: 71.64,
      sdd: '',
      entidade: '20809',
      referencia: '689376657',
      apolice: 'AP-2026-1042',
      recibo: 'REC-88403',
      seguradora: 'Fidelidade',
      paymentMethod: 'multibanco',
      selected: true,
    };

    const fallbackDd: InsuranceRecord = {
      ...fallbackMb,
      id: 'pv-dd',
      cliente: 'CONCEIÇÃO PEDRO SILVA',
      matricula: '02-53-SZ',
      total: 379.99,
      sdd: 'Débi',
      entidade: '',
      referencia: '',
      paymentMethod: 'debito_direto',
    };

    const fallbackEst: InsuranceRecord = {
      ...fallbackMb,
      id: 'pv-est',
      cliente: 'PARENTE UNIPESSOAL LDA',
      matricula: '70-UH-31',
      total: -66.9,
      entidade: '',
      referencia: '',
      paymentMethod: 'estorno',
    };

    if (activeKind === 'multibanco') {
      const rec =
        sampleRecords.find((r) => r.paymentMethod === 'multibanco') || fallbackMb;
      return renderSingleRecordEmail(rec, templates);
    }
    if (activeKind === 'debito') {
      const rec =
        sampleRecords.find((r) => r.paymentMethod === 'debito_direto') || fallbackDd;
      return renderSingleRecordEmail(rec, templates);
    }
    if (activeKind === 'estorno') {
      const rec =
        sampleRecords.find((r) => r.paymentMethod === 'estorno') || fallbackEst;
      return renderSingleRecordEmail(rec, templates);
    }
    return renderGroupedRecordsEmail([fallbackMb, fallbackDd], templates);
  }, [activeKind, sampleRecords, templates]);

  const subjectField: keyof EmailTemplateConfig =
    activeKind === 'multibanco'
      ? 'multibancoSubject'
      : activeKind === 'debito'
        ? 'debitoSubject'
        : activeKind === 'estorno'
          ? 'estornoSubject'
          : 'groupedSubject';

  const bodyField: keyof EmailTemplateConfig =
    activeKind === 'multibanco'
      ? 'multibancoBody'
      : activeKind === 'debito'
        ? 'debitoBody'
        : activeKind === 'estorno'
          ? 'estornoBody'
          : 'groupedBody';

  const insertVariable = (token: string) => {
    const current = String(templates[bodyField]);
    onChangeTemplates({
      ...templates,
      [bodyField]: `${current}${current.endsWith(' ') || current.endsWith('\n') ? '' : ' '}${token}`,
    });
  };

  const variables = activeKind === 'agrupado' ? VARIABLES_GROUPED : VARIABLES_SINGLE;

  return (
    <div className="space-y-6">
      <section className="rounded-xl border border-slate-200 bg-white p-5 sm:p-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-slate-900">
              Modelos de Email e Assinatura
            </h1>
            <p className="text-sm text-slate-600">
              Personalize o texto enviado para cada tipo de recibo. Os campos entre chavetas são
              preenchidos automaticamente com os dados de cada linha do Excel.
            </p>
          </div>
          <button
            type="button"
            onClick={() => onChangeTemplates(DEFAULT_TEMPLATES)}
            className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-3.5 py-2 min-h-[42px] text-sm font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap self-start cursor-pointer"
          >
            <RotateCcw className="h-4 w-4 text-slate-500" aria-hidden="true" />
            <span>Repor Originais</span>
          </button>
        </div>

        <div className="mt-5 flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-lg w-fit">
          {(
            [
              { id: 'multibanco', label: 'Multibanco' },
              { id: 'debito', label: 'Débito Direto (SDD)' },
              { id: 'agrupado', label: 'Vários Recibos' },
              { id: 'estorno', label: 'Estorno / Crédito' },
            ] as Array<{ id: TemplateKind; label: string }>
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveKind(tab.id)}
              className={`px-3.5 py-2 min-h-[38px] text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                activeKind === tab.id
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="mt-6 grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
          {/* Editor Column */}
          <div className="space-y-4">
            <label className="block space-y-1.5">
              <span className="text-xs font-semibold text-slate-700">Assunto do Email</span>
              <input
                type="text"
                value={String(templates[subjectField])}
                onChange={(e) =>
                  onChangeTemplates({
                    ...templates,
                    [subjectField]: e.target.value,
                  })
                }
                className="w-full min-h-[42px] rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
              />
            </label>

            <div className="space-y-1.5">
              <span className="text-xs font-semibold text-slate-700 block">
                Campos automáticos (toque para inserir no texto)
              </span>
              <div className="flex flex-wrap gap-1.5">
                {variables.map((token) => (
                  <button
                    key={token}
                    type="button"
                    onClick={() => insertVariable(token)}
                    className="rounded-md border border-slate-300 bg-slate-50 px-2.5 py-1.5 text-xs font-mono text-slate-700 hover:border-blue-500 hover:text-blue-700 cursor-pointer"
                  >
                    {token}
                  </button>
                ))}
              </div>
            </div>

            <label className="block space-y-1.5">
              <span className="text-xs font-semibold text-slate-700">Corpo da Mensagem</span>
              <textarea
                rows={11}
                value={String(templates[bodyField])}
                onChange={(e) =>
                  onChangeTemplates({
                    ...templates,
                    [bodyField]: e.target.value,
                  })
                }
                className="w-full rounded-lg border border-slate-300 bg-white p-3 text-sm text-slate-900 leading-relaxed focus:border-blue-600 focus:outline-none"
              />
            </label>

            <div className="pt-2 border-t border-slate-200">
              <label className="block space-y-1.5">
                <span className="text-xs font-semibold text-slate-700">
                  Assinatura do Mediador
                </span>
                <textarea
                  rows={3}
                  value={templates.assinatura}
                  onChange={(e) =>
                    onChangeTemplates({
                      ...templates,
                      assinatura: e.target.value,
                    })
                  }
                  className="w-full rounded-lg border border-slate-300 bg-white p-2.5 text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
                />
              </label>
            </div>
          </div>

          {/* Live Preview Column — Zero Nested Padding on Mobile so Email Fits Cleanly */}
          <div className="-mx-5 sm:mx-0 border-y sm:border border-slate-200 sm:rounded-xl bg-slate-50 overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-200 bg-white">
              <p className="text-xs font-semibold text-slate-500">Pré-visualização em direto</p>
              <p className="text-sm font-semibold text-slate-900 mt-0.5 break-words">
                {previewEmail.subject}
              </p>
            </div>
            <iframe
              title="Pré-visualização do modelo de email"
              srcDoc={previewEmail.htmlBody}
              sandbox=""
              className="w-full h-[500px] bg-slate-50 block"
            />
          </div>
        </div>
      </section>
    </div>
  );
};
