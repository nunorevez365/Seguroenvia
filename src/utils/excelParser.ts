import * as XLSX from 'xlsx';
import {
  ClientContact,
  ColumnMapping,
  DispatchItem,
  InsuranceRecord,
  PaymentMethod,
} from '../types/insurance';

export function normalizeName(name: string): string {
  return name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function isValidEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());
}

export function formatCurrency(value: number): string {
  return new Intl.NumberFormat('pt-PT', {
    style: 'currency',
    currency: 'EUR',
  }).format(value);
}

export function formatReferencia(ref: string): string {
  const digits = ref.replace(/\D/g, '');
  if (digits.length === 9) {
    return `${digits.slice(0, 3)} ${digits.slice(3, 6)} ${digits.slice(6, 9)}`;
  }
  return ref.trim();
}

export function expandRamo(code: string): string {
  const clean = code.trim().toUpperCase();
  if (!clean) return 'Seguro';
  if (clean.startsWith('AUTOM')) return 'Automóvel';
  if (clean.startsWith('MULTI')) return 'Multirriscos';
  if (clean.includes('AC.') || clean.includes('ACID') || clean.startsWith('AT')) {
    return 'Acidentes de Trabalho';
  }
  if (clean.startsWith('VIDA')) return 'Vida';
  if (clean.startsWith('SAUD') || clean.startsWith('SAÚD')) return 'Saúde';
  if (clean.startsWith('RC') || clean.includes('RESP')) return 'Responsabilidade Civil';
  return code.trim();
}

export function expandFracionamento(code: string): string {
  const clean = code.trim().toUpperCase();
  if (clean.startsWith('MEN')) return 'Mensal';
  if (clean.startsWith('TRIM')) return 'Trimestral';
  if (clean.startsWith('SEM')) return 'Semestral';
  if (clean.startsWith('ANU')) return 'Anual';
  return code.trim();
}

export function expandEspecie(code: string): string {
  const clean = code.trim().toUpperCase();
  if (clean.startsWith('CONTI')) return 'Continuação';
  if (clean.startsWith('NOVO')) return 'Novo Seguro';
  if (clean.startsWith('ACERT')) return 'Acerto';
  if (clean.startsWith('ESTOR')) return 'Estorno';
  return code.trim();
}

function parseExcelNumber(raw: unknown): number {
  if (typeof raw === 'number' && !Number.isNaN(raw)) return raw;
  if (raw == null) return 0;
  let str = String(raw).trim().replace(/[€\s]/g, '');
  if (!str) return 0;
  // Handle European format like 1.234,56 or -66,9
  if (str.includes(',') && str.includes('.')) {
    if (str.lastIndexOf(',') > str.lastIndexOf('.')) {
      str = str.replace(/\./g, '').replace(',', '.');
    } else {
      str = str.replace(/,/g, '');
    }
  } else if (str.includes(',')) {
    str = str.replace(',', '.');
  }
  const num = Number.parseFloat(str);
  return Number.isNaN(num) ? 0 : num;
}

function formatExcelDate(raw: unknown): string {
  if (raw == null || raw === '') return '';
  if (typeof raw === 'number' && raw > 25000 && raw < 80000) {
    const parsed = XLSX.SSF.parse_date_code(raw);
    if (parsed) {
      const dd = String(parsed.d).padStart(2, '0');
      const mm = String(parsed.m).padStart(2, '0');
      const yyyy = String(parsed.y);
      return `${dd}-${mm}-${yyyy}`;
    }
  }
  if (raw instanceof Date && !Number.isNaN(raw.getTime())) {
    const dd = String(raw.getDate()).padStart(2, '0');
    const mm = String(raw.getMonth() + 1).padStart(2, '0');
    const yyyy = String(raw.getFullYear());
    return `${dd}-${mm}-${yyyy}`;
  }
  return String(raw).trim();
}

function cleanString(raw: unknown): string {
  if (raw == null) return '';
  return String(raw).trim();
}

export function detectColumnMapping(headers: string[]): ColumnMapping {
  const findHeader = (patterns: RegExp[]): string => {
    for (const pattern of patterns) {
      const match = headers.find((h) => pattern.test(normalizeName(h)));
      if (match) return match;
    }
    return '';
  };

  let cliente = findHeader([
    /^(cliente|nome|segurado|tomador|entidade nome|titular)/,
    /(cliente|segurado|tomador|nome)/,
  ]);

  // If the first column has an empty/generic Excel header like "__EMPTY" (common when exported without title), use it as cliente
  if (!cliente && headers.length > 0 && (headers[0].startsWith('__EMPTY') || headers[0] === 'A')) {
    cliente = headers[0];
  }

  return {
    cliente,
    email: findHeader([/(e ?mail|correio|mail)/]),
    especie: findHeader([/^(espec|especie|tipo)/]),
    descricao: findHeader([/^(descri|ramo|produto|seguro)/]),
    dataInicio: findHeader([/(data ?inicio|inicio|dt ?ini|efeito)/]),
    dataFim: findHeader([/(data ?fim|fim|vencimento|termo|dt ?fim)/]),
    fracionamento: findHeader([/^(frac|fracionamento|periodicidade)/]),
    matricula: findHeader([/(matricula|viatura|placa|registo)/]),
    total: findHeader([/^(total|valor|premio|montante|recibo valor)/, /(total|premio|valor)/]),
    sdd: findHeader([/^(sdd|debito|pagamento|cobranca)/]),
    entidade: findHeader([/(entidade ?mu|entidade|ent ?mb)/]),
    referencia: findHeader([/(referencia|ref ?mb|ref)/]),
    apolice: findHeader([
      /^(n ?|num ?|numero ?)?(apolice|apol|poliza)$/,
      /(n ?apolice|apolice|apol|poliza)/,
    ]),
    recibo: findHeader([
      /^(n ?|num ?|numero ?)?(recibo|rec|documento|doc|fatura|aviso)$/,
      /(n ?recibo|num ?recibo|numero ?recibo|recibo(?! valor)|^rec\b)/,
    ]),
    seguradora: findHeader([/^(seguradora|companhia|cia|entidade seg)/, /(seguradora|companhia)/]),
  };
}

export function matchContactEmail(
  clientName: string,
  contacts: ClientContact[]
): string | null {
  const norm = normalizeName(clientName);
  if (!norm) return null;

  const exact = contacts.find((c) => normalizeName(c.nome) === norm);
  if (exact && isValidEmail(exact.email)) return exact.email;

  // Partial / contains match for truncated broker exports (e.g. "AUGUSTO FIALHO M")
  const partial = contacts.find((c) => {
    const cNorm = normalizeName(c.nome);
    return (
      cNorm.length >= 5 &&
      norm.length >= 5 &&
      (cNorm.includes(norm) || norm.includes(cNorm))
    );
  });
  return partial && isValidEmail(partial.email) ? partial.email : null;
}

export function detectPaymentMethod(
  total: number,
  sdd: string,
  entidade: string,
  referencia: string
): PaymentMethod {
  if (total < 0) return 'estorno';
  const sddClean = normalizeName(sdd);
  if (entidade.replace(/\D/g, '').length >= 4 && referencia.replace(/\D/g, '').length >= 6) {
    return 'multibanco';
  }
  if (
    sddClean.includes('envi') ||
    sddClean.includes('debi') ||
    sddClean.includes('sdd') ||
    sddClean === 'sim'
  ) {
    return 'debito_direto';
  }
  return 'outro';
}

export async function parseExcelFile(file: File): Promise<{
  workbook: XLSX.WorkBook;
  sheetNames: string[];
}> {
  const buffer = await file.arrayBuffer();
  const workbook = XLSX.read(buffer, { type: 'array', cellDates: false });
  return {
    workbook,
    sheetNames: workbook.SheetNames,
  };
}

export function extractSheetRows(
  workbook: XLSX.WorkBook,
  sheetName: string
): { headers: string[]; rawRows: Record<string, unknown>[] } {
  const sheet = workbook.Sheets[sheetName];
  if (!sheet) return { headers: [], rawRows: [] };

  // Find header row automatically (some insurance reports have 1-3 title rows before headers)
  const matrix = XLSX.utils.sheet_to_json<unknown[]>(sheet, {
    header: 1,
    defval: '',
    blankrows: false,
  });

  if (matrix.length === 0) return { headers: [], rawRows: [] };

  let headerRowIdx = 0;
  const headerKeywords = [
    'data inicio',
    'data fim',
    'matricula',
    'total',
    'referencia',
    'entidade',
    'espec',
    'descri',
    'cliente',
    'segurado',
    'email',
    'apolice',
    'recibo',
    'seguradora',
    'companhia',
  ];

  for (let i = 0; i < Math.min(matrix.length, 10); i++) {
    const rowStrings = (matrix[i] || []).map((cell) => normalizeName(String(cell ?? '')));
    const hits = rowStrings.filter((cell) =>
      headerKeywords.some((kw) => cell.includes(kw))
    ).length;
    if (hits >= 2) {
      headerRowIdx = i;
      break;
    }
  }

  const rawHeaderRow = matrix[headerRowIdx] || [];
  const headers: string[] = rawHeaderRow.map((h, idx) => {
    const label = cleanString(h);
    return label || `Coluna ${idx + 1}`;
  });

  const rawRows: Record<string, unknown>[] = [];
  for (let r = headerRowIdx + 1; r < matrix.length; r++) {
    const rowArr = matrix[r] || [];
    const hasAnyValue = rowArr.some((cell) => cleanString(cell) !== '');
    if (!hasAnyValue) continue;
    const obj: Record<string, unknown> = {};
    headers.forEach((header, idx) => {
      obj[header] = rowArr[idx] ?? '';
    });
    rawRows.push(obj);
  }

  return { headers, rawRows };
}

export function buildRecordsFromRows(
  rawRows: Record<string, unknown>[],
  mapping: ColumnMapping,
  contacts: ClientContact[]
): InsuranceRecord[] {
  const records: InsuranceRecord[] = [];

  rawRows.forEach((row, index) => {
    const cliente = mapping.cliente ? cleanString(row[mapping.cliente]) : '';
    const total = mapping.total ? parseExcelNumber(row[mapping.total]) : 0;
    const matricula = mapping.matricula ? cleanString(row[mapping.matricula]) : '';
    const entidade = mapping.entidade ? cleanString(row[mapping.entidade]) : '';
    const referencia = mapping.referencia ? cleanString(row[mapping.referencia]) : '';
    const sdd = mapping.sdd ? cleanString(row[mapping.sdd]) : '';

    // Skip summary/total footer rows at bottom of Excel sheets
    if (!cliente && !matricula && !referencia && total === 0) return;
    if (normalizeName(cliente).startsWith('total')) return;

    const excelEmail = mapping.email ? cleanString(row[mapping.email]) : '';
    let email = '';
    let emailSource: InsuranceRecord['emailSource'] = 'none';

    if (isValidEmail(excelEmail)) {
      email = excelEmail.trim();
      emailSource = 'excel';
    } else {
      const matched = matchContactEmail(cliente, contacts);
      if (matched) {
        email = matched;
        emailSource = 'contactos';
      }
    }

    const paymentMethod = detectPaymentMethod(total, sdd, entidade, referencia);

    const rawFields: Record<string, string> = {};
    for (const [colName, val] of Object.entries(row)) {
      const cleanedVal = cleanString(val);
      if (!cleanedVal) continue;
      const normKey = normalizeName(colName).replace(/\s+/g, '_');
      if (normKey) {
        rawFields[normKey] = cleanedVal;
      }
      const compactKey = normKey.replace(/_/g, '');
      if (compactKey) {
        rawFields[compactKey] = cleanedVal;
      }
    }

    records.push({
      id: `rec-${index + 1}-${Date.now()}`,
      rowNumber: index + 2,
      cliente: cliente || `Cliente Linha ${index + 2}`,
      email,
      emailSource,
      especie: mapping.especie ? cleanString(row[mapping.especie]) : '',
      descricao: mapping.descricao ? cleanString(row[mapping.descricao]) : '',
      dataInicio: mapping.dataInicio ? formatExcelDate(row[mapping.dataInicio]) : '',
      dataFim: mapping.dataFim ? formatExcelDate(row[mapping.dataFim]) : '',
      fracionamento: mapping.fracionamento ? cleanString(row[mapping.fracionamento]) : '',
      matricula,
      total,
      sdd,
      entidade,
      referencia,
      apolice: mapping.apolice ? cleanString(row[mapping.apolice]) : undefined,
      recibo: mapping.recibo ? cleanString(row[mapping.recibo]) : undefined,
      seguradora: mapping.seguradora ? cleanString(row[mapping.seguradora]) : undefined,
      rawFields,
      paymentMethod,
      // Auto-select valid payable records; leave negative estornos unselected by default for safety
      selected: paymentMethod !== 'estorno',
    });
  });

  return records;
}

export function generateSampleRecords(contacts: ClientContact[]): InsuranceRecord[] {
  const rawSample: Array<{
    cliente: string;
    email: string;
    especie: string;
    descricao: string;
    dataInicio: string;
    dataFim: string;
    fracionamento: string;
    matricula: string;
    total: number;
    sdd: string;
    entidade: string;
    referencia: string;
  }> = [
    {
      cliente: 'PARENTE UNIPESSOAL LDA',
      email: 'geral@parente-exemplo.pt',
      especie: '',
      descricao: 'AUTOM',
      dataInicio: '15-03-2025',
      dataFim: '22-04-2025',
      fracionamento: 'Trim',
      matricula: '70-UH-31',
      total: -66.9,
      sdd: '',
      entidade: '',
      referencia: '',
    },
    {
      cliente: 'RAHMAN ARIF',
      email: 'rahman.arif@exemplo.pt',
      especie: 'NOVO',
      descricao: 'AUTOM',
      dataInicio: '31-01-2026',
      dataFim: '29-04-2026',
      fracionamento: 'Trim',
      matricula: 'AL-28-ZH',
      total: 280.45,
      sdd: 'Envi',
      entidade: '',
      referencia: '',
    },
    {
      cliente: 'AUGUSTO FIALHO MENDES',
      email: 'augusto.fialho@exemplo.pt',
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
    },
    {
      cliente: 'ANA MONTEIRO MOURA',
      email: 'ana.monteiro@exemplo.pt',
      especie: 'CONTI',
      descricao: 'AUTOM',
      dataInicio: '01-02-2026',
      dataFim: '30-04-2026',
      fracionamento: 'Trim',
      matricula: '03-SX-77',
      total: 138.9,
      sdd: '',
      entidade: '20809',
      referencia: '689532503',
    },
    {
      cliente: 'TORRES BORDONHO LDA',
      email: 'financeiro@torresbordonho-exemplo.pt',
      especie: 'CONTI',
      descricao: 'MULTI',
      dataInicio: '01-02-2026',
      dataFim: '31-07-2026',
      fracionamento: 'Sem',
      matricula: '',
      total: 19.68,
      sdd: 'Envi',
      entidade: '',
      referencia: '',
    },
    {
      cliente: 'TORRES BORDONHO LDA',
      email: 'financeiro@torresbordonho-exemplo.pt',
      especie: 'CONTI',
      descricao: 'AUTOM',
      dataInicio: '01-02-2026',
      dataFim: '28-02-2026',
      fracionamento: 'Men',
      matricula: '09-NC-92',
      total: 20.83,
      sdd: 'Envi',
      entidade: '',
      referencia: '',
    },
    {
      cliente: 'TORRES BORDONHO LDA',
      email: 'financeiro@torresbordonho-exemplo.pt',
      especie: 'CONTI',
      descricao: 'AUTOM',
      dataInicio: '01-02-2026',
      dataFim: '28-02-2026',
      fracionamento: 'Men',
      matricula: '73-69-LU',
      total: 20.83,
      sdd: 'Envi',
      entidade: '',
      referencia: '',
    },
    {
      cliente: 'MARIA TOMAZ BEZERRA',
      email: 'maria.bezerra@exemplo.pt',
      especie: 'CONTI',
      descricao: 'AUTOM',
      dataInicio: '12-02-2026',
      dataFim: '11-02-2027',
      fracionamento: 'Anu',
      matricula: 'AC-91-UN',
      total: 283.18,
      sdd: '',
      entidade: '20809',
      referencia: '693348459',
    },
    {
      cliente: 'MANUEL CARVALHO ALMEIDA',
      email: '',
      especie: 'CONTI',
      descricao: 'AUTOM',
      dataInicio: '14-02-2026',
      dataFim: '13-08-2026',
      fracionamento: 'Sem',
      matricula: '74-45-SE',
      total: 135.94,
      sdd: '',
      entidade: '20809',
      referencia: '693373320',
    },
    {
      cliente: 'CONCEIÇÃO PEDRO SILVA',
      email: 'conceicao.pedro@exemplo.pt',
      especie: 'CONTI',
      descricao: 'AUTOM',
      dataInicio: '12-02-2026',
      dataFim: '11-02-2027',
      fracionamento: 'Anu',
      matricula: '02-53-SZ',
      total: 379.99,
      sdd: 'Débi',
      entidade: '',
      referencia: '',
    },
    {
      cliente: 'MARISA LUCAS MARTINS',
      email: 'marisa.lucas@exemplo.pt',
      especie: 'CONTI',
      descricao: 'AUTOM',
      dataInicio: '28-02-2026',
      dataFim: '27-02-2027',
      fracionamento: 'Anu',
      matricula: '44-MS-27',
      total: 165.87,
      sdd: '',
      entidade: '20809',
      referencia: '697706277',
    },
  ];

  return rawSample.map((item, idx) => {
    const matched = !item.email ? matchContactEmail(item.cliente, contacts) : null;
    const finalEmail = item.email || matched || '';
    const paymentMethod = detectPaymentMethod(
      item.total,
      item.sdd,
      item.entidade,
      item.referencia
    );

    return {
      id: `sample-${idx + 1}`,
      rowNumber: idx + 2,
      cliente: item.cliente,
      email: finalEmail,
      emailSource: item.email ? 'excel' : matched ? 'contactos' : 'none',
      especie: item.especie,
      descricao: item.descricao,
      dataInicio: item.dataInicio,
      dataFim: item.dataFim,
      fracionamento: item.fracionamento,
      matricula: item.matricula,
      total: item.total,
      sdd: item.sdd,
      entidade: item.entidade,
      referencia: item.referencia,
      apolice: `AP-2026-${String(1040 + idx)}`,
      recibo: `REC-${String(88401 + idx)}`,
      paymentMethod,
      selected: paymentMethod !== 'estorno',
    };
  });
}

export function downloadTemplateExcel(): void {
  const rows = [
    {
      Cliente: 'AUGUSTO FIALHO MENDES',
      Email: 'augusto.fialho@exemplo.pt',
      Apolice: 'AP-2026-1042',
      Recibo: 'REC-88403',
      Espec: 'CONTI',
      Descri: 'AUTOM',
      'Data Inicio': '02-02-2026',
      'Data Fim': '01-05-2026',
      Frac: 'Trim',
      Matricula: '37-95-XG',
      Total: 71.64,
      SDD: '',
      'Entidade Multibanco': '20809',
      Referencia: '689376657',
    },
    {
      Cliente: 'CONCEIÇÃO PEDRO SILVA',
      Email: 'conceicao.pedro@exemplo.pt',
      Apolice: 'AP-2026-1049',
      Recibo: 'REC-88410',
      Espec: 'CONTI',
      Descri: 'AUTOM',
      'Data Inicio': '12-02-2026',
      'Data Fim': '11-02-2027',
      Frac: 'Anu',
      Matricula: '02-53-SZ',
      Total: 379.99,
      SDD: 'Débi',
      'Entidade Multibanco': '',
      Referencia: '',
    },
  ];
  const ws = XLSX.utils.json_to_sheet(rows);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Seguros');
  XLSX.writeFile(wb, 'modelo-seguros-envio.xlsx');
}

export function exportReportExcel(items: DispatchItem[]): void {
  const statusLabels: Record<DispatchItem['status'], string> = {
    idle: 'Por enviar',
    queued: 'Na fila',
    sending: 'A enviar',
    sent: 'Enviado',
    delivered: 'Entregue (sem devolução)',
    bounced: 'Devolvido (Bounce)',
    replied: 'Respondido pelo cliente',
    error: 'Erro no envio',
  };

  const rows = items.map((item) => ({
    Cliente: item.cliente,
    Email: item.email,
    'Nº Recibos': item.records.length,
    'Matrículas / Ramos': item.records
      .map((r) => (r.matricula ? `${r.matricula} (${expandRamo(r.descricao)})` : expandRamo(r.descricao)))
      .join('; '),
    'Total (€)': item.totalAmount,
    Estado: statusLabels[item.status],
    'Data / Hora Envio': item.sentAt ? new Date(item.sentAt).toLocaleString('pt-PT') : '',
    'Última Verificação': item.checkedAt ? new Date(item.checkedAt).toLocaleString('pt-PT') : '',
    'ID Gmail': item.gmailMessageId || '',
    Observações: item.bounceReason || item.errorMessage || item.replySnippet || '',
  }));

  const ws = XLSX.utils.json_to_sheet(rows);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Relatorio_Envios');
  const stamp = new Date().toISOString().slice(0, 10);
  XLSX.writeFile(wb, `relatorio-envios-${stamp}.xlsx`);
}

export function exportContactsExcel(contacts: ClientContact[]): void {
  const rows = contacts.map((c) => ({
    Cliente: c.nome,
    Email: c.email,
  }));
  const ws = XLSX.utils.json_to_sheet(rows);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Contactos');
  XLSX.writeFile(wb, 'contactos-clientes-seguros.xlsx');
}

export async function importContactsExcel(file: File): Promise<Array<{ nome: string; email: string }>> {
  const buffer = await file.arrayBuffer();
  const wb = XLSX.read(buffer, { type: 'array' });
  const firstSheet = wb.SheetNames[0];
  if (!firstSheet) return [];

  const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(wb.Sheets[firstSheet], {
    defval: '',
  });
  if (rows.length === 0) return [];

  const headers = Object.keys(rows[0]);
  const nameCol =
    headers.find((h) => /(cliente|nome|segurado|tomador)/i.test(normalizeName(h))) || headers[0];
  const emailCol =
    headers.find((h) => /(email|e mail|correio|mail)/i.test(normalizeName(h))) || headers[1];

  if (!nameCol || !emailCol) return [];

  const imported: Array<{ nome: string; email: string }> = [];
  for (const row of rows) {
    const nome = cleanString(row[nameCol]);
    const email = cleanString(row[emailCol]);
    if (nome && isValidEmail(email)) {
      imported.push({ nome, email });
    }
  }
  return imported;
}
