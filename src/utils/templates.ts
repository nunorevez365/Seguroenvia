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

function replaceVariables(template: string, vars: Record<string, string>): string {
  let result = template;
  for (const [key, val] of Object.entries(vars)) {
    result = result.split(`{${key}}`).join(val);
  }
  return result;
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
      return `<p style="margin:0 0 12px 0;color:#1e293b;font-size:14px;line-height:1.6;">${escaped}</p>`;
    })
    .join('');

  const mbRecords = records.filter(
    (r) => r.paymentMethod === 'multibanco' && r.entidade && r.referencia
  );

  const paymentBox =
    mbRecords.length > 0
      ? `<div style="margin:18px 0 4px 0;padding:14px 16px;background-color:#f8fafc;border:1px solid #e2e8f0;border-radius:8px;">
          <div style="font-size:11px;font-weight:700;color:#1e3a8a;text-transform:uppercase;letter-spacing:0.05em;margin-bottom:10px;">Dados Multibanco</div>
          ${mbRecords
            .map(
              (r, idx) => `
            <div style="${idx > 0 ? 'margin-top:12px;padding-top:12px;border-top:1px solid #e2e8f0;' : ''}">
              <div style="font-size:13px;font-weight:700;color:#0f172a;margin-bottom:2px;">
                ${escapeHtml(expandRamo(r.descricao))}${r.matricula ? ` · ${escapeHtml(r.matricula)}` : ''}
              </div>
              <div style="font-size:12px;color:#64748b;margin-bottom:10px;">
                Período: ${escapeHtml(r.dataInicio)} a ${escapeHtml(r.dataFim)}
              </div>
              <table role="presentation" style="width:100%;border-collapse:collapse;font-size:13px;color:#0f172a;">
                <tr>
                  <td style="padding:3px 0;color:#475569;">Entidade</td>
                  <td style="padding:3px 0;text-align:right;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-weight:700;color:#0f172a;">${escapeHtml(r.entidade)}</td>
                </tr>
                <tr>
                  <td style="padding:3px 0;color:#475569;">Referência</td>
                  <td style="padding:3px 0;text-align:right;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-weight:700;color:#0f172a;">${escapeHtml(formatReferencia(r.referencia))}</td>
                </tr>
                <tr>
                  <td style="padding:3px 0;color:#475569;">Valor</td>
                  <td style="padding:3px 0;text-align:right;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-weight:700;color:#1e3a8a;">${escapeHtml(formatCurrency(r.total))}</td>
                </tr>
              </table>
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
<body style="margin:0;padding:12px;background-color:#f8fafc;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;-webkit-text-size-adjust:100%;">
  <div style="max-width:560px;margin:0 auto;background-color:#ffffff;border:1px solid #e2e8f0;border-radius:10px;overflow:hidden;">
    <div style="padding:16px 20px;background-color:#0f172a;color:#ffffff;">
      <div style="font-size:15px;font-weight:700;letter-spacing:-0.01em;">Regra Feliz — Mediação de Seguros</div>
      <div style="font-size:12px;color:#cbd5e1;margin-top:2px;">geral@regrafeliz.pt</div>
    </div>
    <div style="padding:20px;">
      ${paragraphs}
      ${paymentBox}
    </div>
    <div style="padding:12px 20px;background-color:#f8fafc;border-top:1px solid #e2e8f0;font-size:11px;color:#64748b;line-height:1.5;">
      Aviso informativo referente à sua apólice de seguro. Para qualquer questão ou atualização de contacto, responda diretamente a este email.
    </div>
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

  const vars: Record<string, string> = {
    cliente: record.cliente,
    ramo,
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

  const subject = replaceVariables(subjectTpl, vars);
  const textBody = replaceVariables(bodyTpl, vars);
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
      return `${idx + 1}. ${ramo}${mat}\n   Período: ${period} | Valor: ${formatCurrency(r.total)}\n   ${payInfo}`;
    })
    .join('\n\n');

  const vars: Record<string, string> = {
    cliente: records[0].cliente,
    quantidade: String(records.length),
    valor: formatCurrency(totalAmount),
    lista_recibos: listaRecibos,
    assinatura: templates.assinatura,
  };

  const subject = replaceVariables(templates.groupedSubject, vars);
  const textBody = replaceVariables(templates.groupedBody, vars);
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
