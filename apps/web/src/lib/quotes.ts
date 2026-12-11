import type { CompanyProfile, QuoteStatus } from '@teczone/shared';
import type { Contact } from './crm';
import type { Activity, NextAction, Ref } from './leads';

export interface Product {
  id: string;
  sku: string | null;
  name: string;
  description: string | null;
  category: 'HARDWARE' | 'SOFTWARE' | 'SERVICIOS';
  brand: string | null;
  unit: string;
  unitCost: string;
  listPrice: string;
  currency: 'MXN' | 'USD';
  active: boolean;
}

export interface QuoteItem {
  id: string;
  position: number;
  productId: string | null;
  sku: string | null;
  description: string;
  supplierSku: string | null;
  supplierDescription: string | null;
  quantity: string;
  unitCost: string;
  unitPrice: string;
  discountPct: string;
  lineTotal: string;
  lineCost: string;
  // Imagen de la partida libre: /api/quotes/:id/images/:imageId.
  imageId: string | null;
}

export interface QuoteVersion {
  id: string;
  number: number;
  currency: 'MXN' | 'USD';
  exchangeRate: string;
  taxRate: string;
  validUntil: string;
  terms: string | null;
  notes: string | null;
  subtotal: string;
  tax: string;
  total: string;
  totalCost: string;
  marginPct: string;
  minMarginPct: string;
  approvedAt: string | null;
  approvalComment: string | null;
  approvedBy: Ref | null;
  issuedAt: string | null;
  // Datos de la empresa al enviar esta versión.
  companySnapshot: CompanyProfile | null;
  createdAt: string;
  createdBy: Ref;
  items: QuoteItem[];
}

export interface QuoteListItem {
  id: string;
  folio: string;
  status: QuoteStatus;
  currentVersion: number;
  updatedAt: string;
  owner: Ref;
  company: Ref;
  opportunity: Ref & { account: Ref };
  version: { number: number; currency: 'MXN' | 'USD'; total: string; marginPct: string; validUntil: string };
  nextAction: NextAction | null;
}

export interface QuoteDetail {
  id: string;
  folio: string;
  status: QuoteStatus;
  currentVersion: number;
  companyId: string;
  company: Ref & { legalName: string; rfc: string; active: boolean; salesTaxRate: string };
  contactId: string | null;
  contact: Contact | null;
  ownerId: string;
  owner: Ref & { jobTitle: string | null; hasSignature: boolean };
  sentAt: string | null;
  closedAt: string | null;
  invoiceNumber: string | null;
  invoicedAt: string | null;
  paidAt: string | null;
  paymentRegisteredBy: Ref | null;
  rejectedReason: string | null;
  opportunity: Ref & { folio: string; pipeline: string; closedAt: string | null; account: Ref & { contacts: Contact[] } };
  versions: QuoteVersion[];
  statusHistory: {
    id: string;
    fromStatus: QuoteStatus | null;
    toStatus: QuoteStatus;
    versionNumber: number;
    comment: string | null;
    createdAt: string;
    user: Ref | null;
  }[];
  activities: Activity[];
  nextAction: NextAction | null;
}

export interface OpportunityQuote {
  id: string;
  folio: string;
  status: QuoteStatus;
  version: { number: number; currency: 'MXN' | 'USD'; total: string; marginPct: string };
}

export const QUOTE_STATUS_STYLES: Record<QuoteStatus, string> = {
  BORRADOR: 'bg-slate-100 text-slate-700',
  PENDIENTE_APROBACION: 'bg-amber-100 text-amber-800',
  AUTORIZADA: 'bg-sky-100 text-sky-800',
  ENVIADA: 'bg-indigo-100 text-indigo-800',
  EN_NEGOCIACION: 'bg-violet-100 text-violet-800',
  ACEPTADA: 'bg-emerald-100 text-emerald-800',
  RECHAZADA: 'bg-red-100 text-red-700',
  VENCIDA: 'bg-slate-200 text-slate-700',
  FACTURADO: 'bg-teal-100 text-teal-800',
};

// Herramienta de cobranza y comisiones.
export interface CommissionRow {
  id: string;
  folio: string;
  account: Ref;
  opportunity: Ref;
  company: Ref;
  owner: Ref;
  invoiceNumber: string | null;
  invoicedAt: string | null;
  createdAt: string;
  paidAt: string | null;
  paymentRegisteredBy: Ref | null;
  currency: 'MXN' | 'USD';
  subtotal: number;
  total: number;
  baseMxn: number;
  commissionPct: number;
  commission: number;
  cycleDays: number | null;
  daysSinceInvoice: number | null;
}

export interface CommissionReport {
  settings: { defaultPct: number };
  items: CommissionRow[];
  summary: {
    paidCount: number;
    paidBaseMxn: number;
    commissionPayable: number;
    pendingCount: number;
    pendingBaseMxn: number;
    commissionProjected: number;
    avgCycleDays: number | null;
    bySeller: {
      owner: Ref;
      paidCount: number;
      paidBaseMxn: number;
      commissionPayable: number;
      pendingCount: number;
      commissionProjected: number;
      avgCycleDays: number | null;
    }[];
  };
}

export interface CommissionSeller {
  id: string;
  name: string;
  email: string;
  roles: string[];
  commissionPct: number | null;
}
