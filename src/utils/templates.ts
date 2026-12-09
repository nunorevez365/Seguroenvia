import { DispatchItem, EmailTemplateConfig, InsuranceRecord } from '../types/insurance';
import {
  expandEspecie,
  expandFracionamento,
  expandRamo,
  formatCurrency,
  formatReferencia,
  normalizeName,
} from './excelParser';

export const DEFAULT_TEMPLATES: EmailTemplateConfig = {
  multibancoSubject: 'Aviso de Pagamento — Seguro {ramo}{matricula_sufixo} ({valor})',
  multibancoBody: `Exmo(a). Sr(a). {cliente},

Informamos que se encontra disponível para pagamento o recibo do seu seguro {ramo}{matricula_texto}, referente ao período de {data_inicio} a {data_fim} ({fracionamento}).

Dados para pagamento por Multibanco:
Entidade: {entidade}
Referência: {referencia}
Valor: {valor}

Após efetuar o pagamento, agradecemos que guarde o respetivo comprovativo. Caso já tenha procedido à liquidação, por favor desconsidere este aviso.

Com os melhores cumprimentos,
{assinatura}`,

  debitoSubject: 'Aviso de Débito Direto — Seguro {ramo}{matricula_sufixo} ({valor})',
  debitoBody: `Exmo(a). Sr(a). {cliente},

Informamos que o recibo do seu seguro {ramo}{matricula_texto}, referente ao período de {data_inicio} a {data_fim} ({fracionamento}), no valor de {valor}, será cobrado automaticamente por Débito Direto (SDD).

Não é necessário efetuar qualquer pagamento adicional — pedimos apenas que assegure provisão na conta associada.

Com os melhores cumprimentos,
{assinatura}`,

  estornoSubject: 'Nota de Crédito / Estorno — Seguro {ramo}{matricula_sufixo}',
  estornoBody: `Exmo(a). Sr(a). {cliente},

Informamos que foi emitido um estorno referente ao seu seguro {ramo}{matricula_texto} (período {data_inicio} a {data_fim}), no valor de {valor}.

Para qualquer esclarecimento adicional, estamos inteiramente ao dispor.

Com os melhores cumprimentos,
{assinatura}`,

  groupedSubject: 'Aviso de Recibos de Seguros ({quantidade} apólices — {valor})',
  groupedBody: `Exmo(a). Sr(a). {cliente},

Enviamos o resumo dos seus {quantidade} recibos de seguro atualmente emitidos, no valor global de {valor}:

{lista_recibos}

Caso já tenha efetuado o pagamento ou necessite de algum esclarecimento, basta responder a este email.

Com os melhores cumprimentos,
{assinatura}`,

  assinatura: 'Regra Feliz — Mediação de Seguros\ngeral@regrafeliz.pt',
  delaySeconds: 1.5,
};

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function normalizeVarKey(key: string): string {
  return key
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
}

function replaceVariables(
  template: string,
  vars: Record<string, string>,
  rawFields?: Record<string, string>
): string {
  const normalizedLookup: Record<string, string> = {};
  if (rawFields) {
    for (const [k, v] of Object.entries(rawFields)) {
      normalizedLookup[normalizeVarKey(k)] = v;
      normalizedLookup[normalizeVarKey(k).replace(/_/g, '')] = v;
    }
  }
  for (const [k, v] of Object.entries(vars)) {
    const norm = normalizeVarKey(k);
    normalizedLookup[norm] = v;
    normalizedLookup[norm.replace(/_/g, '')] = v;
  }

  return template.replace(/\{([^{}]+)\}/g, (match, rawKey: string) => {
    const norm = normalizeVarKey(rawKey);
    if (norm in normalizedLookup) return normalizedLookup[norm];
    const compact = norm.replace(/_/g, '');
    if (compact in normalizedLookup) return normalizedLookup[compact];
    return match;
  });
}

function buildHtmlEmail(
  subject: string,
  textBody: string,
  records: InsuranceRecord[]
): string {
  const paragraphs = textBody
    .split('\n\n')
    .map((block) => {
      const escaped = escapeHtml(block).replace(/\n/g, '<br/>');
      return `<p style="margin:0 0 14px 0;font-size:14px;line-height:1.6;">${escaped}</p>`;
    })
    .join('');

  const mbRecords = records.filter(
    (r) => r.paymentMethod === 'multibanco' && r.entidade && r.referencia
  );

  // Only include a subtle summary block for grouped multi-policy Multibanco emails;
  // single emails already carry the exact Entidade/Referência/Valor in the body text,
  // keeping text/plain and text/html closely aligned for maximum inbox deliverability.
  const paymentBox =
    mbRecords.length > 1
      ? `<div style="margin:16px 0 4px 0;padding:12px 14px;border:1px solid #cbd5e1;border-radius:6px;">
          <div style="font-size:12px;font-weight:700;margin-bottom:8px;">Resumo Multibanco</div>
          ${mbRecords
            .map(
              (r, idx) => `
            <div style="${idx > 0 ? 'margin-top:10px;padding-top:10px;border-top:1px solid #e2e8f0;' : ''}font-size:13px;line-height:1.5;">
              <div><strong>${escapeHtml(expandRamo(r.descricao))}${r.matricula ? ` (${escapeHtml(r.matricula)})` : ''}</strong> — ${escapeHtml(r.dataInicio)} a ${escapeHtml(r.dataFim)}</div>
              <div>Entidade: <strong>${escapeHtml(r.entidade)}</strong> | Referência: <strong>${escapeHtml(formatReferencia(r.referencia))}</strong> | Valor: <strong>${escapeHtml(formatCurrency(r.total))}</strong></div>
            </div>`
            )
            .join('')}
        </div>`
      : '';

  return `<!DOCTYPE html>
<html lang="pt">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeHtml(subject)}</title>
</head>
<body style="margin:0;padding:16px;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#111827;">
  <div style="max-width:600px;">
    ${paragraphs}
    ${paymentBox}
  </div>
</body>
</html>`;
}

export function renderSingleRecordEmail(
  record: InsuranceRecord,
  templates: EmailTemplateConfig
): { subject: string; textBody: string; htmlBody: string } {
  const ramo = expandRamo(record.descricao);
  const fracionamento = expandFracionamento(record.fracionamento) || 'N/D';
  const especie = expandEspecie(record.especie) || 'Recibo';
  const matriculaSufixo = record.matricula ? ` · ${record.matricula}` : '';
  const matriculaTexto = record.matricula ? ` (Matrícula ${record.matricula})` : '';

  const apoliceVal = record.apolice?.trim() || '';
  const reciboVal = record.recibo?.trim() || '';
  const seguradoraVal = record.seguradora?.trim() || '';

  const vars: Record<string, string> = {
    cliente: record.cliente,
    ramo,
    apolice: apoliceVal || '—',
    n_apolice: apoliceVal || '—',
    recibo: reciboVal || '—',
    n_recibo: reciboVal || '—',
    seguradora: seguradoraVal || '—',
    companhia: seguradoraVal || '—',
    matricula: record.matricula || 'N/D',
    matricula_sufixo: matriculaSufixo,
    matricula_texto: matriculaTexto,
    data_inicio: record.dataInicio || 'N/D',
    data_fim: record.dataFim || 'N/D',
    fracionamento,
    especie,
    valor: formatCurrency(record.total),
    entidade: record.entidade || '—',
    referencia: record.referencia ? formatReferencia(record.referencia) : '—',
    assinatura: templates.assinatura,
  };

  let subjectTpl = templates.multibancoSubject;
  let bodyTpl = templates.multibancoBody;

  if (record.paymentMethod === 'debito_direto') {
    subjectTpl = templates.debitoSubject;
    bodyTpl = templates.debitoBody;
  } else if (record.paymentMethod === 'estorno') {
    subjectTpl = templates.estornoSubject;
    bodyTpl = templates.estornoBody;
  }

  const subject = replaceVariables(subjectTpl, vars, record.rawFields);
  const textBody = replaceVariables(bodyTpl, vars, record.rawFields);
  const htmlBody = buildHtmlEmail(subject, textBody, [record]);
  return { subject, textBody, htmlBody };
}

export function renderGroupedRecordsEmail(
  records: InsuranceRecord[],
  templates: EmailTemplateConfig
): { subject: string; textBody: string; htmlBody: string } {
  if (records.length === 1) {
    return renderSingleRecordEmail(records[0], templates);
  }

  const totalAmount = records.reduce((acc, r) => acc + r.total, 0);
  const listaRecibos = records
    .map((r, idx) => {
      const ramo = expandRamo(r.descricao);
      const apol = r.apolice ? ` | Apólice: ${r.apolice}` : '';
      const recNum = r.recibo ? ` | Recibo: ${r.recibo}` : '';
      const mat = r.matricula ? ` | Matrícula: ${r.matricula}` : '';
      const period = `${r.dataInicio || '?'} a ${r.dataFim || '?'}`;
      const payInfo =
        r.paymentMethod === 'multibanco'
          ? `Multibanco — Ent: ${r.entidade} | Ref: ${formatReferencia(r.referencia)}`
          : r.paymentMethod === 'debito_direto'
            ? 'Débito Direto (SDD)'
            : r.paymentMethod === 'estorno'
              ? 'Estorno / Crédito'
              : 'Pagamento direto';
      return `${idx + 1}. ${ramo}${apol}${recNum}${mat}\n   Período: ${period} | Valor: ${formatCurrency(r.total)}\n   ${payInfo}`;
    })
    .join('\n\n');

  const apolicesList = records
    .map((r) => r.apolice?.trim())
    .filter((v): v is string => Boolean(v))
    .join(', ');
  const recibosList = records
    .map((r) => r.recibo?.trim())
    .filter((v): v is string => Boolean(v))
    .join(', ');

  const vars: Record<string, string> = {
    cliente: records[0].cliente,
    quantidade: String(records.length),
    valor: formatCurrency(totalAmount),
    apolice: apolicesList || '—',
    recibo: recibosList || '—',
    lista_recibos: listaRecibos,
    assinatura: templates.assinatura,
  };

  const subject = replaceVariables(templates.groupedSubject, vars, records[0].rawFields);
  const textBody = replaceVariables(templates.groupedBody, vars, records[0].rawFields);
  const htmlBody = buildHtmlEmail(subject, textBody, records);
  return { subject, textBody, htmlBody };
}

export function buildDispatchQueue(
  records: InsuranceRecord[],
  templates: EmailTemplateConfig,
  groupByClient: boolean,
  previousItems: DispatchItem[] = []
): DispatchItem[] {
  const prevById = new Map(previousItems.map((i) => [i.id, i]));
  const selected = records.filter((r) => r.selected);

  if (!groupByClient) {
    return selected.map((rec) => {
      const id = `single-${rec.id}`;
      const prev = prevById.get(id);
      const rendered = renderSingleRecordEmail(rec, templates);
      return {
        id,
        cliente: rec.cliente,
        email: rec.email,
        records: [rec],
        paymentMethod: rec.paymentMethod,
        totalAmount: rec.total,
        subject: rendered.subject,
        textBody: rendered.textBody,
        htmlBody: rendered.htmlBody,
        status: prev?.status || 'idle',
        gmailMessageId: prev?.gmailMessageId,
        gmailThreadId: prev?.gmailThreadId,
        sentAt: prev?.sentAt,
        checkedAt: prev?.checkedAt,
        errorMessage: prev?.errorMessage,
        bounceReason: prev?.bounceReason,
        replySnippet: prev?.replySnippet,
      };
    });
  }

  // Group by normalized client name + email
  const groups = new Map<string, InsuranceRecord[]>();
  for (const rec of selected) {
    const key = `${normalizeName(rec.cliente)}__${rec.email.trim().toLowerCase()}`;
    const list = groups.get(key) || [];
    list.push(rec);
    groups.set(key, list);
  }

  const items: DispatchItem[] = [];
  for (const [key, groupRecords] of groups.entries()) {
    const id = `group-${key}`;
    const prev = prevById.get(id);
    const rendered = renderGroupedRecordsEmail(groupRecords, templates);
    const hasMb = groupRecords.some((r) => r.paymentMethod === 'multibanco');
    const hasDd = groupRecords.some((r) => r.paymentMethod === 'debito_direto');
    const paymentMethod = hasMb
      ? 'multibanco'
      : hasDd
        ? 'debito_direto'
        : groupRecords[0].paymentMethod;

    items.push({
      id,
      cliente: groupRecords[0].cliente,
      email: groupRecords[0].email,
      records: groupRecords,
      paymentMethod,
      totalAmount: groupRecords.reduce((sum, r) => sum + r.total, 0),
      subject: rendered.subject,
      textBody: rendered.textBody,
      htmlBody: rendered.htmlBody,
      status: prev?.status || 'idle',
      gmailMessageId: prev?.gmailMessageId,
      gmailThreadId: prev?.gmailThreadId,
      sentAt: prev?.sentAt,
      checkedAt: prev?.checkedAt,
      errorMessage: prev?.errorMessage,
      bounceReason: prev?.bounceReason,
      replySnippet: prev?.replySnippet,
    });
  }

  return items;
}
