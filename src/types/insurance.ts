export type PaymentMethod = 'multibanco' | 'debito_direto' | 'estorno' | 'outro';

export type DeliveryStatus =
  | 'idle'
  | 'queued'
  | 'sending'
  | 'sent'
  | 'delivered'
  | 'bounced'
  | 'replied'
  | 'error';

export interface InsuranceRecord {
  id: string;
  rowNumber: number;
  cliente: string;
  email: string;
  emailSource: 'excel' | 'contactos' | 'manual' | 'none';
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
  apolice?: string;
  recibo?: string;
  seguradora?: string;
  rawFields?: Record<string, string>;
  paymentMethod: PaymentMethod;
  selected: boolean;
}

export interface DispatchItem {
  id: string;
  cliente: string;
  email: string;
  records: InsuranceRecord[];
  paymentMethod: PaymentMethod;
  totalAmount: number;
  subject: string;
  textBody: string;
  htmlBody: string;
  status: DeliveryStatus;
  gmailMessageId?: string;
  gmailThreadId?: string;
  sentAt?: string;
  checkedAt?: string;
  errorMessage?: string;
  bounceReason?: string;
  replySnippet?: string;
}

export interface ClientContact {
  id: string;
  nome: string;
  email: string;
  updatedAt: string;
}

export interface EmailTemplateConfig {
  multibancoSubject: string;
  multibancoBody: string;
  debitoSubject: string;
  debitoBody: string;
  estornoSubject: string;
  estornoBody: string;
  groupedSubject: string;
  groupedBody: string;
  assinatura: string;
  delaySeconds: number;
}

export interface DispatchLogEntry {
  id: string;
  timestamp: string;
  type: 'info' | 'success' | 'warning' | 'error';
  message: string;
}

export interface RawSheetPreview {
  fileName: string;
  sheetNames: string[];
  activeSheet: string;
  headers: string[];
  rawRows: Record<string, unknown>[];
}

export interface ColumnMapping {
  cliente: string;
  email: string;
  especie: string;
  descricao: string;
  dataInicio: string;
  dataFim: string;
  fracionamento: string;
  matricula: string;
  total: string;
  sdd: string;
  entidade: string;
  referencia: string;
  apolice: string;
  recibo: string;
  seguradora: string;
}

export interface AntiSpamRules {
  minDelaySeconds: number;
  maxDelaySeconds: number;
  maxPerHour: number;
  maxPerDay: number;
  cooldownEvery: number;
  cooldownSeconds: number;
  duplicateWindowDays: number;
  businessHoursOnly: boolean;
  businessStartHour: number;
  businessEndHour: number;
  autoPauseOnErrors: number;
  blockedEmails: string[];
}

export interface SentHistoryEntry {
  id: string;
  fingerprint: string;
  email: string;
  cliente: string;
  sentAt: string;
}

