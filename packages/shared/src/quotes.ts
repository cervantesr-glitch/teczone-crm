import { z } from 'zod';
import { mxPeriodStarts } from './dates';
import { SALES_TAX_RATES } from './companies';
import { CURRENCIES, PRODUCT_CATEGORIES } from './lead-schemas';

// Estados de cotización propuestos en el BRD v1.1 (sección 7.4). "Sustituida" se
// representa con las versiones anteriores a la vigente.
export const QUOTE_STATUSES = [
  'BORRADOR',
  'PENDIENTE_APROBACION',
  'AUTORIZADA',
  'ENVIADA',
  'EN_NEGOCIACION',
  'ACEPTADA',
  'RECHAZADA',
  'VENCIDA',
  'FACTURADO',
] as const;
export type QuoteStatus = (typeof QUOTE_STATUSES)[number];

export const QUOTE_STATUS_LABELS: Record<QuoteStatus, string> = {
  BORRADOR: 'Borrador',
  PENDIENTE_APROBACION: 'Pendiente de autorización',
  AUTORIZADA: 'Autorizada',
  ENVIADA: 'Enviada',
  EN_NEGOCIACION: 'En negociación',
  ACEPTADA: 'Ganada',
  RECHAZADA: 'Perdida',
  VENCIDA: 'Vencida',
  FACTURADO: 'Facturado',
};

// Cotización activa: requiere responsable y próxima acción (RN-05).
export const ACTIVE_QUOTE_STATUSES: readonly QuoteStatus[] = [
  'BORRADOR',
  'PENDIENTE_APROBACION',
  'AUTORIZADA',
  'ENVIADA',
  'EN_NEGOCIACION',
];
// Estados que vencen al pasar la vigencia.
export const SENT_QUOTE_STATUSES: readonly QuoteStatus[] = ['ENVIADA', 'EN_NEGOCIACION'];
// Desde aquí se puede abrir una versión nueva para editar.
export const REVISABLE_QUOTE_STATUSES: readonly QuoteStatus[] = [
  'PENDIENTE_APROBACION',
  'AUTORIZADA',
  'ENVIADA',
  'EN_NEGOCIACION',
  'RECHAZADA',
  'VENCIDA',
];

export const formatQuoteFolio = (n: number, version?: number) =>
  `COT-${String(n).padStart(6, '0')}${version ? ` v${version}` : ''}`;

// El IVA ya no es un parámetro general: cada empresa emisora define el suyo (8% o 16%) como valor
// sugerido, y quien cotiza lo confirma o cambia al crear la cotización. Después ya no cambia: las
// versiones nuevas heredan el IVA de la anterior.
export interface QuoteSettings {
  minMarginPct: number;
  validityDays: number;
  // TC de referencia MXN por USD; cada versión fija el suyo (riesgo "Costos/TC desactualizados").
  usdExchangeRate: number;
  terms: string;
}

export const DEFAULT_QUOTE_SETTINGS: QuoteSettings = {
  minMarginPct: 15,
  validityDays: 15,
  usdExchangeRate: 18.5,
  terms: [
    'Precios sujetos a disponibilidad del fabricante al momento de la orden de compra.',
    'Los precios en dólares se facturan al tipo de cambio del día de facturación.',
    'Tiempo de entrega sujeto a confirmación de existencias.',
    'Forma de pago: 50% anticipo y 50% contra entrega, salvo acuerdo por escrito.',
  ].join('\n'),
};

// ---------- Cálculo (FR-04, FR-05) ----------

export interface QuoteLineInput {
  quantity: number;
  unitCost: number;
  unitPrice: number;
  discountPct: number;
}

const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

export function computeLine(line: QuoteLineInput) {
  const lineTotal = round2(line.quantity * line.unitPrice * (1 - line.discountPct / 100));
  const lineCost = round2(line.quantity * line.unitCost);
  return { lineTotal, lineCost };
}

// Margen = (venta − costo) / venta × 100, sin IVA (BRD, indicador "Margen comercial").
export function computeQuoteTotals(lines: QuoteLineInput[], taxRate: number) {
  let subtotal = 0;
  let totalCost = 0;
  for (const l of lines) {
    const { lineTotal, lineCost } = computeLine(l);
    subtotal += lineTotal;
    totalCost += lineCost;
  }
  subtotal = round2(subtotal);
  totalCost = round2(totalCost);
  const tax = round2((subtotal * taxRate) / 100);
  const marginPct = subtotal > 0 ? round2(((subtotal - totalCost) / subtotal) * 100) : 0;
  return { subtotal, tax, total: round2(subtotal + tax), totalCost, marginPct };
}

// ---------- Precio a partir del margen ----------
// La partida se captura con costo y margen deseado; el precio de venta se calcula con la
// fórmula del cliente: precio = costo / (1 − margen%). Es la misma definición de margen (sobre
// la venta) que se valida contra el mínimo, así que el margen capturado es el que se autoriza.
// No es markup: costo × (1 + margen%) daría un margen real menor al capturado.

// Margen máximo capturable: con 100% o más el precio sería infinito o negativo.
export const MAX_LINE_MARGIN_PCT = 99.99;

// Redondea hacia arriba al centavo para que el margen real nunca quede por debajo del capturado.
export function priceFromMargin(unitCost: number, marginPct: number) {
  if (!(marginPct < 100)) return NaN;
  const cents = (unitCost / (1 - marginPct / 100)) * 100;
  // La tolerancia evita subir un centavo por ruido de punto flotante (p. ej. 40000.000000001).
  return Math.ceil(cents - 1e-6) / 100;
}

export function marginFromPrice(unitCost: number, unitPrice: number) {
  return unitPrice > 0 ? round2(((unitPrice - unitCost) / unitPrice) * 100) : 0;
}

// ---------- Esquemas ----------

const text = (max = 191) =>
  z
    .string()
    .trim()
    .max(max)
    .optional()
    .nullable()
    .transform((v) => (v ? v : null));

const money = z.number({ invalid_type_error: 'Escribe un importe' }).nonnegative('No puede ser negativo').max(1e11);

export const productSchema = z.object({
  sku: text(64),
  name: z.string().trim().min(1, 'Escribe el nombre del producto').max(191),
  description: text(5000),
  category: z.enum(PRODUCT_CATEGORIES),
  brand: text(),
  unit: z.string().trim().min(1).max(30).default('pieza'),
  unitCost: money,
  listPrice: money,
  currency: z.enum(CURRENCIES),
  active: z.boolean().optional(),
});
export const updateProductSchema = productSchema.partial();

export const productListQuerySchema = z.object({
  q: z.string().trim().max(100).optional(),
  category: z.enum(PRODUCT_CATEGORIES).optional(),
  active: z.enum(['true', 'false', 'all']).default('true'),
});

export const quoteItemSchema = z.object({
  productId: z.string().uuid().optional().nullable(),
  sku: text(64),
  description: z.string().trim().min(1, 'Describe la partida').max(2000),
  // Datos internos del proveedor; no se imprimen.
  supplierSku: text(64),
  supplierDescription: text(2000),
  quantity: z.number().positive('La cantidad debe ser mayor a cero').max(1e7),
  unitCost: money,
  unitPrice: money,
  discountPct: z.number().min(0).max(100).default(0),
  // Imagen opcional de la partida libre (se sube antes con POST /quotes/:id/images).
  imageId: z.string().uuid().optional().nullable(),
});

export const quoteDraftSchema = z.object({
  // Solo gerencia puede cambiar la empresa emisora; el resto cotiza con la asignada.
  companyId: z.string().uuid().optional(),
  contactId: z.string().uuid().optional().nullable(),
  currency: z.enum(CURRENCIES),
  exchangeRate: z.number().positive('El tipo de cambio debe ser mayor a cero').max(1000),
  validUntil: z.coerce.date(),
  terms: text(10000),
  notes: text(5000),
  items: z.array(quoteItemSchema).max(200),
});

const salesTaxRate = z
  .number({ invalid_type_error: 'Elige el IVA' })
  .refine((v) => (SALES_TAX_RATES as readonly number[]).includes(v), 'El IVA debe ser 8% o 16%');

export const createQuoteSchema = z.object({
  opportunityId: z.string().uuid(),
  companyId: z.string().uuid().optional(),
  // IVA de la cotización; sin él se usa el de la empresa. No se puede cambiar después.
  taxRate: salesTaxRate.optional(),
});

export const newQuoteDefaultsQuerySchema = z.object({ opportunityId: z.string().uuid() });

// Imagen de la partida libre: PNG o JPG hasta 1 MB. La web la reduce antes de subirla.
export const QUOTE_ITEM_IMAGE_MAX_BYTES = 1_000_000;
export const QUOTE_ITEM_IMAGE_MAX_PX = 1200;
export const quoteItemImageSchema = z.object({
  dataUrl: z
    .string()
    .max(Math.ceil((QUOTE_ITEM_IMAGE_MAX_BYTES * 4) / 3) + 100, 'La imagen debe pesar menos de 1 MB')
    .regex(/^data:image\/(png|jpeg);base64,[A-Za-z0-9+/=]+$/, 'La imagen debe ser PNG o JPG'),
});

export const quoteCommentSchema = z.object({ comment: text(2000) });

export const rejectApprovalSchema = z.object({
  comment: z.string().trim().min(1, 'Explica qué hay que corregir').max(2000),
});

// Enviar exige programar el seguimiento (RN-05).
export const sendQuoteSchema = z.object({
  channel: z.enum(['CORREO', 'WHATSAPP', 'REUNION', 'OTRO']).default('CORREO'),
  comment: text(2000),
  followUp: z.object({
    subject: z.string().trim().min(1, 'Escribe el seguimiento').max(191),
    dueAt: z.coerce.date(),
  }),
});

export const quoteOutcomeSchema = z
  .object({
    status: z.enum(['EN_NEGOCIACION', 'ACEPTADA', 'RECHAZADA']),
    comment: text(2000),
    // Al aceptar, marca la oportunidad como ganada.
    winOpportunity: z.boolean().optional(),
  })
  .refine((v) => v.status !== 'RECHAZADA' || v.comment, {
    message: 'Indica el motivo del rechazo',
    path: ['comment'],
  });

export const quoteSettingsSchema = z.object({
  minMarginPct: z.number().min(0).max(100),
  validityDays: z.number().int().min(1).max(365),
  usdExchangeRate: z.number().positive().max(1000),
  terms: z.string().trim().max(10000),
});

// Facturado: exige el número de factura del sistema de facturación (trazabilidad).
export const INVOICEABLE_QUOTE_STATUSES: readonly QuoteStatus[] = ['ACEPTADA'];
export const invoiceQuoteSchema = z.object({
  invoiceNumber: z
    .string({ required_error: 'Escribe el número de factura' })
    .trim()
    .min(1, 'Escribe el número de factura')
    .max(40, 'El número de factura admite hasta 40 caracteres'),
  comment: text(2000),
});

export const quoteListQuerySchema = z.object({
  q: z.string().trim().max(100).optional(),
  status: z.enum(QUOTE_STATUSES).optional(),
  opportunityId: z.string().uuid().optional(),
  ownerId: z.string().uuid().optional(),
  companyId: z.string().uuid().optional(),
  active: z.enum(['true', 'false']).optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(200).default(50),
});

export type ProductInput = z.infer<typeof productSchema>;
export type UpdateProductInput = z.infer<typeof updateProductSchema>;
export type ProductListQuery = z.infer<typeof productListQuerySchema>;
export type QuoteItemInput = z.infer<typeof quoteItemSchema>;
export type QuoteDraftInput = z.infer<typeof quoteDraftSchema>;
export type CreateQuoteInput = z.infer<typeof createQuoteSchema>;
export type QuoteItemImageInput = z.infer<typeof quoteItemImageSchema>;
export type SendQuoteInput = z.infer<typeof sendQuoteSchema>;
export type QuoteOutcomeInput = z.infer<typeof quoteOutcomeSchema>;
export type QuoteListQuery = z.infer<typeof quoteListQuerySchema>;
export type InvoiceQuoteInput = z.infer<typeof invoiceQuoteSchema>;

// Resultado de cotizaciones para el tablero de inicio (FR-10, RN-10; fórmulas por confirmar en D15).
// Ganada = cotización Ganada (ACEPTADA) o Facturada; perdida = Perdida (RECHAZADA). Las vencidas no cuentan como perdidas y una
// versión nueva reabre la cotización, así que deja de contar. El periodo se toma de la fecha de
// cierre real (closedAt) en hora de Ciudad de México. El importe es el subtotal sin IVA de la
// versión vigente; las de USD se convierten a MXN con el tipo de cambio guardado en esa versión.
export const WON_QUOTE_STATUSES: readonly QuoteStatus[] = ['ACEPTADA', 'FACTURADO'];
export const LOST_QUOTE_STATUS = 'RECHAZADA' satisfies QuoteStatus;

export interface ClosedQuoteRow {
  status: QuoteStatus;
  closedAt: Date;
  currency: (typeof CURRENCIES)[number];
  exchangeRate: number;
  subtotal: number;
}

export interface PeriodTotals {
  count: number;
  amountMxn: number;
}

export interface QuoteResultsSummary {
  year: number;
  month: number;
  won: { year: PeriodTotals; month: PeriodTotals };
  lost: { year: PeriodTotals; month: PeriodTotals };
}

export function summarizeQuoteResults(rows: ClosedQuoteRow[], now: Date = new Date()): QuoteResultsSummary {
  const { year, month, yearStart, monthStart, nextYearStart } = mxPeriodStarts(now);
  const empty = () => ({ year: { count: 0, amountMxn: 0 }, month: { count: 0, amountMxn: 0 } });
  const summary: QuoteResultsSummary = { year, month, won: empty(), lost: empty() };
  for (const r of rows) {
    const bucket = WON_QUOTE_STATUSES.includes(r.status) ? summary.won : r.status === LOST_QUOTE_STATUS ? summary.lost : null;
    if (!bucket || r.closedAt < yearStart || r.closedAt >= nextYearStart) continue;
    const amount = r.currency === 'USD' ? r.subtotal * r.exchangeRate : r.subtotal;
    const periods = r.closedAt >= monthStart ? [bucket.year, bucket.month] : [bucket.year];
    for (const p of periods) {
      p.count += 1;
      p.amountMxn += amount;
    }
  }
  for (const b of [summary.won, summary.lost]) {
    b.year.amountMxn = round2(b.year.amountMxn);
    b.month.amountMxn = round2(b.month.amountMxn);
  }
  return summary;
}
