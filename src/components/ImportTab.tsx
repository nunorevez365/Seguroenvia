import React, { useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  ChevronDown,
  ChevronUp,
  Download,
  Eye,
  FileSpreadsheet,
  Search,
  SlidersHorizontal,
  Upload,
} from 'lucide-react';
import {
  ColumnMapping,
  InsuranceRecord,
  PaymentMethod,
  RawSheetPreview,
} from '../types/insurance';
import {
  downloadTemplateExcel,
  expandRamo,
  formatCurrency,
  formatReferencia,
  isValidEmail,
} from '../utils/excelParser';

interface ImportTabProps {
  records: InsuranceRecord[];
  fileName: string | null;
  rawPreview: RawSheetPreview | null;
  columnMapping: ColumnMapping | null;
  groupByClient: boolean;
  onGroupByClientChange: (val: boolean) => void;
  onUploadFile: (file: File) => void;
  onLoadSample: () => void;
  onChangeSheet: (sheetName: string) => void;
  onChangeMapping: (next: ColumnMapping) => void;
  onToggleRecord: (id: string) => void;
  onSelectAllValid: (selected: boolean) => void;
  onUpdateEmail: (recordId: string, email: string) => void;
  onPreviewRecord: (record: InsuranceRecord) => void;
  onProceedToDispatch: () => void;
  dispatchCount: number;
  uploadError: string | null;
}

type RecordFilter = 'todos' | 'multibanco' | 'debito_direto' | 'sem_email' | 'estorno';

const MAPPING_LABELS: Array<{ key: keyof ColumnMapping; label: string }> = [
  { key: 'cliente', label: 'Cliente / Segurado' },
  { key: 'email', label: 'Email' },
  { key: 'apolice', label: 'Apólice' },
  { key: 'recibo', label: 'Recibo' },
  { key: 'seguradora', label: 'Seguradora / Companhia' },
  { key: 'descricao', label: 'Descrição / Ramo' },
  { key: 'matricula', label: 'Matrícula' },
  { key: 'dataInicio', label: 'Data Início' },
  { key: 'dataFim', label: 'Data Fim' },
  { key: 'fracionamento', label: 'Fracionamento' },
  { key: 'total', label: 'Total (€)' },
  { key: 'sdd', label: 'SDD / Débito' },
  { key: 'entidade', label: 'Entidade MB' },
  { key: 'referencia', label: 'Referência MB' },
  { key: 'especie', label: 'Espécie' },
];

function paymentLabel(method: PaymentMethod): { text: string; tone: string } {
  switch (method) {
    case 'multibanco':
      return { text: 'Multibanco', tone: 'text-blue-700' };
    case 'debito_direto':
      return { text: 'Débito Direto', tone: 'text-slate-700' };
    case 'estorno':
      return { text: 'Estorno', tone: 'text-amber-700' };
    default:
      return { text: 'Outro', tone: 'text-slate-600' };
  }
}

export const ImportTab: React.FC<ImportTabProps> = ({
  records,
  fileName,
  rawPreview,
  columnMapping,
  groupByClient,
  onGroupByClientChange,
  onUploadFile,
  onLoadSample,
  onChangeSheet,
  onChangeMapping,
  onToggleRecord,
  onSelectAllValid,
  onUpdateEmail,
  onPreviewRecord,
  onProceedToDispatch,
  dispatchCount,
  uploadError,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [filter, setFilter] = useState<RecordFilter>('todos');
  const [search, setSearch] = useState('');
  const [showMapping, setShowMapping] = useState(false);

  const stats = useMemo(() => {
    const total = records.length;
    const ready = records.filter((r) => r.selected && isValidEmail(r.email)).length;
    const missingEmail = records.filter((r) => !isValidEmail(r.email)).length;
    const selectedAmount = records
      .filter((r) => r.selected)
      .reduce((acc, r) => acc + r.total, 0);
    return { total, ready, missingEmail, selectedAmount };
  }, [records]);

  const filteredRecords = useMemo(() => {
    const q = search.trim().toLowerCase();
    return records.filter((r) => {
      if (filter === 'multibanco' && r.paymentMethod !== 'multibanco') return false;
      if (filter === 'debito_direto' && r.paymentMethod !== 'debito_direto') return false;
      if (filter === 'sem_email' && isValidEmail(r.email)) return false;
      if (filter === 'estorno' && r.paymentMethod !== 'estorno') return false;

      if (!q) return true;
      return (
        r.cliente.toLowerCase().includes(q) ||
        r.email.toLowerCase().includes(q) ||
        r.matricula.toLowerCase().includes(q) ||
        r.referencia.toLowerCase().includes(q) ||
        (r.apolice || '').toLowerCase().includes(q) ||
        (r.recibo || '').toLowerCase().includes(q)
      );
    });
  }, [records, filter, search]);

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      onUploadFile(file);
      e.target.value = '';
    }
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (file) {
      onUploadFile(file);
    }
  };

  return (
    <div className="space-y-6">
      {/* Upload & File Header */}
      <section className="rounded-xl border border-slate-200 bg-white p-5 sm:p-6">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="space-y-1">
            <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-slate-900">
              Importar Excel de Seguros
            </h1>
            <p className="text-sm text-slate-600 max-w-2xl">
              Carregue o ficheiro da seguradora (.xlsx, .xls ou .csv). A aplicação identifica
              automaticamente Cliente, Ramo, Matrícula, Datas, Valor, Débito Direto e Referência
              Multibanco.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={downloadTemplateExcel}
              className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-3.5 py-2 min-h-[42px] text-sm font-medium text-slate-700 hover:bg-slate-50 transition-colors whitespace-nowrap cursor-pointer"
            >
              <Download className="h-4 w-4 text-slate-500" aria-hidden="true" />
              <span>Modelo Excel</span>
            </button>
            <button
              type="button"
              onClick={onLoadSample}
              className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-3.5 py-2 min-h-[42px] text-sm font-medium text-slate-700 hover:bg-slate-50 transition-colors whitespace-nowrap cursor-pointer"
            >
              <FileSpreadsheet className="h-4 w-4 text-blue-700" aria-hidden="true" />
              <span>Carregar Exemplo</span>
            </button>
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center gap-2 rounded-lg bg-blue-700 px-4 py-2 min-h-[42px] text-sm font-medium text-white hover:bg-blue-800 transition-colors whitespace-nowrap cursor-pointer"
            >
              <Upload className="h-4 w-4" aria-hidden="true" />
              <span>Escolher Excel</span>
            </button>
          </div>
        </div>

        <input
          ref={fileInputRef}
          type="file"
          accept=".xlsx,.xls,.csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel,text/csv"
          onChange={handleFileChange}
          className="hidden"
        />

        {uploadError && (
          <div className="mt-4 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
            {uploadError}
          </div>
        )}

        {records.length === 0 ? (
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setIsDragging(true);
            }}
            onDragLeave={() => setIsDragging(false)}
            onDrop={handleDrop}
            onClick={() => fileInputRef.current?.click()}
            role="button"
            tabIndex={0}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                fileInputRef.current?.click();
              }
            }}
            className={`mt-5 flex flex-col items-center justify-center rounded-xl border-2 border-dashed px-6 py-12 text-center transition-colors cursor-pointer ${
              isDragging
                ? 'border-blue-600 bg-blue-50/50'
                : 'border-slate-300 bg-slate-50/60 hover:border-blue-500 hover:bg-slate-50'
            }`}
          >
            <FileSpreadsheet className="h-10 w-10 text-blue-700 mb-3" aria-hidden="true" />
            <p className="text-base font-semibold text-slate-900">
              Toque para selecionar o ficheiro Excel ou arraste-o para aqui
            </p>
            <p className="mt-1.5 text-sm text-slate-500 max-w-md">
              Se o seu Excel não tiver a coluna de Email, os endereços são preenchidos
              automaticamente a partir da sua lista de Contactos ou pode escrevê-los uma única vez
              na tabela.
            </p>
          </div>
        ) : (
          <div className="mt-5 pt-4 border-t border-slate-200 flex flex-wrap items-center justify-between gap-3 text-sm">
            <div className="flex flex-wrap items-center gap-2 text-slate-600">
              <span className="font-medium text-slate-900">{fileName || 'Exemplo carregado'}</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono tabular-nums">{records.length} linhas detetadas</span>
              {rawPreview && rawPreview.sheetNames.length > 1 && (
                <>
                  <span aria-hidden="true">·</span>
                  <label className="inline-flex items-center gap-1.5">
                    <span>Folha:</span>
                    <select
                      value={rawPreview.activeSheet}
                      onChange={(e) => onChangeSheet(e.target.value)}
                      className="rounded-md border border-slate-300 bg-white px-2 py-1 text-xs font-medium text-slate-800"
                    >
                      {rawPreview.sheetNames.map((name) => (
                        <option key={name} value={name}>
                          {name}
                        </option>
                      ))}
                    </select>
                  </label>
                </>
              )}
            </div>

            {rawPreview && columnMapping && (
              <button
                type="button"
                onClick={() => setShowMapping((prev) => !prev)}
                className="inline-flex items-center gap-1.5 text-xs font-medium text-blue-700 hover:text-blue-900 cursor-pointer"
              >
                <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Ajustar colunas do Excel</span>
                {showMapping ? (
                  <ChevronUp className="h-3.5 w-3.5" />
                ) : (
                  <ChevronDown className="h-3.5 w-3.5" />
                )}
              </button>
            )}
          </div>
        )}

        {/* Collapsible Column Mapper */}
        {showMapping && rawPreview && columnMapping && (
          <div className="mt-4 pt-4 border-t border-slate-200 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            {MAPPING_LABELS.map(({ key, label }) => (
              <label key={key} className="block text-xs">
                <span className="font-medium text-slate-700 block mb-1">{label}</span>
                <select
                  value={columnMapping[key]}
                  onChange={(e) =>
                    onChangeMapping({
                      ...columnMapping,
                      [key]: e.target.value,
                    })
                  }
                  className="w-full min-h-[38px] rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900"
                >
                  <option value="">— Não associada —</option>
                  {rawPreview.headers.map((header) => (
                    <option key={header} value={header}>
                      {header}
                    </option>
                  ))}
                </select>
              </label>
            ))}
          </div>
        )}
      </section>

      {records.length > 0 && (
        <>
          {/* 4-Column Flat Metric Strip */}
          <section className="grid grid-cols-2 lg:grid-cols-4 rounded-xl border border-slate-200 bg-white divide-y lg:divide-y-0 lg:divide-x divide-slate-200">
            <div className="p-4 sm:p-5">
              <p className="text-xs font-medium text-slate-500">Total de recibos</p>
              <p className="mt-1 text-2xl font-bold font-mono tabular-nums text-slate-900">
                {stats.total}
              </p>
            </div>
            <div className="p-4 sm:p-5">
              <p className="text-xs font-medium text-slate-500">Prontos a enviar</p>
              <p className="mt-1 text-2xl font-bold font-mono tabular-nums text-emerald-700">
                {stats.ready}
              </p>
            </div>
            <div className="p-4 sm:p-5">
              <p className="text-xs font-medium text-slate-500">Sem email preenchido</p>
              <p
                className={`mt-1 text-2xl font-bold font-mono tabular-nums ${
                  stats.missingEmail > 0 ? 'text-amber-700' : 'text-slate-900'
                }`}
              >
                {stats.missingEmail}
              </p>
            </div>
            <div className="p-4 sm:p-5">
              <p className="text-xs font-medium text-slate-500">Valor selecionado</p>
              <p className="mt-1 text-2xl font-bold font-mono tabular-nums text-slate-900">
                {formatCurrency(stats.selectedAmount)}
              </p>
            </div>
          </section>

          {/* Controls + Table */}
          <section className="rounded-xl border border-slate-200 bg-white overflow-hidden">
            <div className="p-4 sm:p-5 border-b border-slate-200 space-y-4">
              <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-lg self-start">
                  {(
                    [
                      { id: 'todos', label: 'Todos' },
                      { id: 'multibanco', label: 'Multibanco' },
                      { id: 'debito_direto', label: 'Débito Direto' },
                      { id: 'sem_email', label: 'Sem Email' },
                      { id: 'estorno', label: 'Estornos' },
                    ] as Array<{ id: RecordFilter; label: string }>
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

                <div className="relative w-full md:w-72">
                  <Search
                    className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                    aria-hidden="true"
                  />
                  <input
                    type="search"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Procurar cliente, matrícula, ref..."
                    className="w-full min-h-[40px] rounded-lg border border-slate-300 bg-white pl-9 pr-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none"
                  />
                </div>
              </div>

              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-1 text-sm">
                <label className="inline-flex items-center gap-2.5 text-slate-700 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={groupByClient}
                    onChange={(e) => onGroupByClientChange(e.target.checked)}
                    className="h-4 w-4 rounded border-slate-300 text-blue-700 focus:ring-blue-600"
                  />
                  <span>
                    Agrupar vários recibos do mesmo cliente num único email (ex: 3 seguros = 1
                    email)
                  </span>
                </label>

                <div className="flex items-center gap-3 text-xs font-medium">
                  <button
                    type="button"
                    onClick={() => onSelectAllValid(true)}
                    className="text-blue-700 hover:text-blue-900 cursor-pointer whitespace-nowrap"
                  >
                    Selecionar válidos
                  </button>
                  <span className="text-slate-300" aria-hidden="true">
                    |
                  </span>
                  <button
                    type="button"
                    onClick={() => onSelectAllValid(false)}
                    className="text-slate-600 hover:text-slate-900 cursor-pointer whitespace-nowrap"
                  >
                    Limpar seleção
                  </button>
                </div>
              </div>
            </div>

            {/* Desktop High-Density Table */}
            <div className="hidden lg:block overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                    <th className="py-3 pl-4 pr-2 w-10">Enviar</th>
                    <th className="py-3 px-3">Cliente</th>
                    <th className="py-3 px-3 w-64">Email do Cliente</th>
                    <th className="py-3 px-3">Ramo / Matrícula</th>
                    <th className="py-3 px-3">Período</th>
                    <th className="py-3 px-3">Pagamento / MB</th>
                    <th className="py-3 px-3 text-right">Total</th>
                    <th className="py-3 pl-2 pr-4 text-right">Ver</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-sm">
                  {filteredRecords.map((rec) => {
                    const validEmail = isValidEmail(rec.email);
                    const pm = paymentLabel(rec.paymentMethod);
                    return (
                      <tr
                        key={rec.id}
                        className={`transition-colors hover:bg-slate-50/80 ${
                          !rec.selected ? 'opacity-60' : ''
                        }`}
                      >
                        <td className="py-2.5 pl-4 pr-2 align-middle">
                          <input
                            type="checkbox"
                            checked={rec.selected}
                            onChange={() => onToggleRecord(rec.id)}
                            aria-label={`Selecionar ${rec.cliente}`}
                            className="h-4 w-4 rounded border-slate-300 text-blue-700 focus:ring-blue-600 cursor-pointer"
                          />
                        </td>
                        <td className="py-2.5 px-3 align-middle">
                          <div className="font-medium text-slate-900 max-w-[220px] truncate">
                            {rec.cliente}
                          </div>
                          {rec.especie && (
                            <div className="text-xs text-slate-500">
                              {rec.especie}
                              {rec.fracionamento ? ` · ${rec.fracionamento}` : ''}
                            </div>
                          )}
                        </td>
                        <td className="py-2.5 px-3 align-middle">
                          <input
                            type="email"
                            value={rec.email}
                            onChange={(e) => onUpdateEmail(rec.id, e.target.value)}
                            placeholder="Escrever email do cliente..."
                            className={`w-full rounded-md border px-2.5 py-1.5 text-xs font-mono focus:outline-none ${
                              validEmail
                                ? 'border-slate-200 bg-white text-slate-800 focus:border-blue-600'
                                : 'border-amber-300 bg-amber-50/60 text-amber-950 placeholder:text-amber-700/70 focus:border-amber-600'
                            }`}
                          />
                          {rec.emailSource === 'contactos' && validEmail && (
                            <div className="text-[11px] text-emerald-700 mt-0.5">
                              Preenchido pelos Contactos
                            </div>
                          )}
                        </td>
                        <td className="py-2.5 px-3 align-middle whitespace-nowrap">
                          <div className="text-slate-900 font-medium">
                            {expandRamo(rec.descricao)}
                          </div>
                          <div className="font-mono text-xs text-slate-500 tabular-nums">
                            {rec.matricula || 'Sem matrícula'}
                          </div>
                          {(rec.apolice || rec.recibo) && (
                            <div className="font-mono text-[11px] text-slate-500 tabular-nums">
                              {rec.apolice ? `Ap: ${rec.apolice}` : ''}
                              {rec.apolice && rec.recibo ? ' · ' : ''}
                              {rec.recibo ? `Rec: ${rec.recibo}` : ''}
                            </div>
                          )}
                        </td>
                        <td className="py-2.5 px-3 align-middle whitespace-nowrap font-mono text-xs tabular-nums text-slate-600">
                          <div>{rec.dataInicio || '—'}</div>
                          <div className="text-slate-400">a {rec.dataFim || '—'}</div>
                        </td>
                        <td className="py-2.5 px-3 align-middle whitespace-nowrap">
                          <div className={`text-xs font-semibold ${pm.tone}`}>{pm.text}</div>
                          {rec.paymentMethod === 'multibanco' ? (
                            <div className="font-mono text-xs tabular-nums text-slate-600">
                              {rec.entidade} · {formatReferencia(rec.referencia)}
                            </div>
                          ) : rec.sdd ? (
                            <div className="text-xs text-slate-500">SDD: {rec.sdd}</div>
                          ) : null}
                        </td>
                        <td
                          className={`py-2.5 px-3 align-middle text-right font-mono font-semibold tabular-nums whitespace-nowrap ${
                            rec.total < 0 ? 'text-amber-700' : 'text-slate-900'
                          }`}
                        >
                          {formatCurrency(rec.total)}
                        </td>
                        <td className="py-2.5 pl-2 pr-4 align-middle text-right">
                          <button
                            type="button"
                            onClick={() => onPreviewRecord(rec)}
                            aria-label={`Pré-visualizar email de ${rec.cliente}`}
                            className="min-h-[36px] min-w-[36px] inline-flex items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-blue-700 cursor-pointer"
                          >
                            <Eye className="h-4 w-4" />
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Mobile Touch-First List View */}
            <div className="lg:hidden divide-y divide-slate-200">
              {filteredRecords.map((rec) => {
                const validEmail = isValidEmail(rec.email);
                const pm = paymentLabel(rec.paymentMethod);
                return (
                  <div
                    key={rec.id}
                    className={`p-4 space-y-3 ${!rec.selected ? 'bg-slate-50/70 opacity-75' : ''}`}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <label className="flex items-start gap-3 flex-1 min-w-0 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={rec.selected}
                          onChange={() => onToggleRecord(rec.id)}
                          className="mt-1 h-5 w-5 rounded border-slate-300 text-blue-700 shrink-0"
                        />
                        <div className="min-w-0">
                          <div className="font-semibold text-slate-900 text-sm leading-snug">
                            {rec.cliente}
                          </div>
                          <div className="text-xs text-slate-600 mt-0.5">
                            {expandRamo(rec.descricao)}
                            {rec.matricula ? ` · ${rec.matricula}` : ''}
                            {' · '}
                            <span className={`font-medium ${pm.tone}`}>{pm.text}</span>
                          </div>
                          {(rec.apolice || rec.recibo) && (
                            <div className="text-[11px] font-mono text-slate-500 mt-0.5">
                              {rec.apolice ? `Apólice: ${rec.apolice}` : ''}
                              {rec.apolice && rec.recibo ? ' · ' : ''}
                              {rec.recibo ? `Recibo: ${rec.recibo}` : ''}
                            </div>
                          )}
                        </div>
                      </label>
                      <div className="text-right shrink-0">
                        <div
                          className={`font-mono font-bold text-sm tabular-nums ${
                            rec.total < 0 ? 'text-amber-700' : 'text-slate-900'
                          }`}
                        >
                          {formatCurrency(rec.total)}
                        </div>
                        <div className="font-mono text-[11px] text-slate-500 tabular-nums">
                          {rec.dataInicio}
                        </div>
                      </div>
                    </div>

                    {rec.paymentMethod === 'multibanco' && (
                      <div className="text-xs font-mono tabular-nums text-slate-600 pl-8">
                        Ent: {rec.entidade} · Ref: {formatReferencia(rec.referencia)}
                      </div>
                    )}

                    <div className="flex items-center gap-2 pl-8">
                      <input
                        type="email"
                        value={rec.email}
                        onChange={(e) => onUpdateEmail(rec.id, e.target.value)}
                        placeholder="Escrever email do cliente..."
                        className={`flex-1 min-h-[42px] rounded-lg border px-3 py-2 text-xs font-mono focus:outline-none ${
                          validEmail
                            ? 'border-slate-300 bg-white text-slate-900 focus:border-blue-600'
                            : 'border-amber-300 bg-amber-50 text-amber-950 placeholder:text-amber-700'
                        }`}
                      />
                      <button
                        type="button"
                        onClick={() => onPreviewRecord(rec)}
                        aria-label={`Ver email de ${rec.cliente}`}
                        className="min-h-[42px] min-w-[42px] flex items-center justify-center rounded-lg border border-slate-300 bg-white text-slate-700 hover:bg-slate-50 shrink-0 cursor-pointer"
                      >
                        <Eye className="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>

            {filteredRecords.length === 0 && (
              <div className="p-8 text-center text-sm text-slate-500">
                Nenhum registo corresponde aos filtros aplicados.
              </div>
            )}

            {/* Footer Action Bar */}
            <div className="p-4 sm:p-5 border-t border-slate-200 bg-slate-50 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="text-sm text-slate-600">
                <strong className="text-slate-900 font-mono tabular-nums">{dispatchCount}</strong>{' '}
                {dispatchCount === 1 ? 'email pronto' : 'emails prontos'} para a fila de envio
                {stats.missingEmail > 0 && (
                  <span className="text-amber-700">
                    {' '}
                    · {stats.missingEmail} sem email (serão ignorados)
                  </span>
                )}
              </div>
              <button
                type="button"
                disabled={dispatchCount === 0}
                onClick={onProceedToDispatch}
                className="inline-flex items-center justify-center gap-2 rounded-lg bg-blue-700 px-5 py-2.5 min-h-[44px] text-sm font-medium text-white hover:bg-blue-800 disabled:opacity-40 disabled:cursor-not-allowed transition-colors whitespace-nowrap cursor-pointer"
              >
                <span>Avançar para Envios ({dispatchCount})</span>
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
          </section>
        </>
      )}
    </div>
  );
};
