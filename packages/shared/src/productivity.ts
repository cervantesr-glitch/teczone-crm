import { z } from 'zod';
import { mxMonthStart, todayMx } from './dates';

// Tablero de productividad por vendedor (FR-16). Los indicadores se calculan aquí, sin acceso a la
// base, para poder probarlos con datos conocidos (AC-11); la API solo junta las filas del periodo.
//
// Definiciones (propuestas, por confirmar con la gerencia):
// - Ventas: subtotal sin IVA en MXN de cotizaciones Ganadas (ACEPTADA) o Facturadas cerradas en el periodo
//   (mismo criterio que "Ventas ganadas" del inicio). Ticket promedio = ventas / cotizaciones ganadas.
// - Meta: mensual por vendedor; rige desde su mes hasta que se capture otra. En el acumulado del año
//   se suman las metas de cada mes.
// - Tasa de cierre: oportunidades ganadas / (ganadas + perdidas) cerradas en el periodo.
// - Margen promedio: margen de la última versión enviada de las cotizaciones enviadas en el periodo.
// - Ciclo de venta: días desde que llegó el lead (o se creó la oportunidad, si no vino de un lead)
//   hasta que se ganó la oportunidad, de las ganadas en el periodo.
// - Pipeline ponderado: oportunidades abiertas hoy, monto en MXN × probabilidad. El monto es el subtotal
//   sin IVA de la última cotización enviada de la oportunidad (la versión emitida más reciente, convertida
//   con su propio tipo de cambio); no cuentan las cotizaciones Perdidas ni eliminadas, y una Vencida sí
//   cuenta mientras no se envíe otra. Sin cotización enviada se usa el monto estimado de la oportunidad.
// - Estancada: oportunidad abierta sin movimiento (cambio, actividad o cotización) en 7 días o más.
// - Conversión: de los leads recibidos en el periodo, cuántos se convirtieron en oportunidad y
//   cuántas de esas oportunidades ya tienen cotización.
// - % facturado pagado: importe pagado / importe facturado de lo facturado en el periodo.
// - Ciclo cotización → pago: días desde que se elaboró la cotización hasta su pago, de las pagadas
//   en el periodo (mismo cálculo que el ciclo de ingreso de cobranza).

export const STALE_OPPORTUNITY_DAYS = 7;

export const PRODUCTIVITY_SCOPES = ['mes', 'anio'] as const;
export type ProductivityScope = (typeof PRODUCTIVITY_SCOPES)[number];

// Roles que cuentan como vendedores en el tablero.
export const SELLER_ROLES = ['EJECUTIVO_PYME', 'EJECUTIVO_TECH', 'GERENTE_COMERCIAL', 'SUPERVISOR'] as const;

export const productivityQuerySchema = z.object({
  year: z.coerce.number().int().min(2020).max(2100).optional(),
  month: z.coerce.number().int().min(1).max(12).optional(),
  // mes: el mes elegido; anio: acumulado de enero al mes elegido.
  scope: z.enum(PRODUCTIVITY_SCOPES).default('mes'),
  companyId: z.string().uuid().optional(),
  ownerId: z.string().uuid().optional(),
});
export type ProductivityQuery = z.infer<typeof productivityQuerySchema>;

export const salesTargetSchema = z.object({
  year: z.number().int().min(2020, 'Año inválido').max(2100, 'Año inválido'),
  month: z.number().int().min(1, 'Mes inválido').max(12, 'Mes inválido'),
  // null quita la meta de ese mes; vuelve a regir la anterior.
  amountMxn: z
    .number({ invalid_type_error: 'Escribe la meta en pesos' })
    .min(0, 'La meta no puede ser negativa')
    .max(9_999_999_999, 'La meta es demasiado grande')
    .nullable(),
});
export type SalesTargetInput = z.infer<typeof salesTargetSchema>;

export interface YearMonth {
  year: number;
  month: number;
}

export interface ProductivityPeriod extends YearMonth {
  scope: ProductivityScope;
  // Instantes en hora de Ciudad de México; end es exclusivo.
  start: Date;
  end: Date;
  // Mismos límites como fechas de solo día (para columnas @db.Date); endDay es exclusivo.
  startDay: Date;
  endDay: Date;
  months: YearMonth[];
}

const dayKey = (y: number, m: number) => new Date(Date.UTC(y, m - 1, 1));

export function productivityPeriod(scope: ProductivityScope, year: number, month: number): ProductivityPeriod {
  const first = scope === 'anio' ? 1 : month;
  const months = Array.from({ length: month - first + 1 }, (_, i) => ({ year, month: first + i }));
  return {
    scope,
    year,
    month,
    start: mxMonthStart(year, first),
    end: mxMonthStart(year, month + 1),
    startDay: dayKey(year, first),
    endDay: dayKey(year, month + 1),
    months,
  };
}

// Año y mes en curso en Ciudad de México.
export function currentYearMonth(now: Date = new Date()): YearMonth {
  const [year, month] = todayMx(now).toISOString().slice(0, 7).split('-').map(Number) as [number, number];
  return { year, month };
}

export interface TargetRow extends YearMonth {
  userId: string;
  amountMxn: number;
}

const ym = (y: number, m: number) => y * 12 + m;

// Meta vigente de un vendedor en un mes: la capturada para ese mes o la anterior más reciente.
export function effectiveTarget(targets: TargetRow[], userId: string, year: number, month: number): number | null {
  let best: TargetRow | null = null;
  for (const t of targets) {
    if (t.userId !== userId || ym(t.year, t.month) > ym(year, month)) continue;
    if (!best || ym(t.year, t.month) > ym(best.year, best.month)) best = t;
  }
  return best ? best.amountMxn : null;
}

// Meta del periodo: suma de las metas vigentes de cada mes; null si no tiene ninguna.
export function periodTarget(targets: TargetRow[], userId: string, months: YearMonth[]): number | null {
  const values = months.map((m) => effectiveTarget(targets, userId, m.year, m.month)).filter((v): v is number => v !== null);
  return values.length ? round2(values.reduce((s, v) => s + v, 0)) : null;
}

// Versión emitida (enviada al cliente) de una cotización de la oportunidad.
export interface SentVersionRow {
  quoteStatus: string;
  issuedAt: Date;
  subtotalMxn: number;
}

// Cotizaciones cuyo monto ya no representa la oferta vigente.
export const PIPELINE_EXCLUDED_QUOTE_STATUSES = ['RECHAZADA'] as const;

// Monto de una oportunidad abierta en el pipeline: subtotal de su última cotización enviada o,
// si no tiene, el monto estimado.
export function pipelineAmount(
  estimatedMxn: number,
  sentVersions: SentVersionRow[],
): { amountMxn: number; fromQuote: boolean } {
  let last: SentVersionRow | null = null;
  for (const v of sentVersions) {
    if ((PIPELINE_EXCLUDED_QUOTE_STATUSES as readonly string[]).includes(v.quoteStatus)) continue;
    if (!last || v.issuedAt.getTime() > last.issuedAt.getTime()) last = v;
  }
  return last ? { amountMxn: round2(last.subtotalMxn), fromQuote: true } : { amountMxn: round2(estimatedMxn), fromQuote: false };
}

// Pipeline abierto de la pantalla de Inicio (GET /opportunities/pipeline): mismo monto que el tablero,
// sin ponderar, en MXN.
export interface OpenPipelineSummary {
  openCount: number;
  openMxn: number;
  quotedCount: number;
  byStage: { stage: string; count: number; amountMxn: number }[];
}

export function summarizeOpenPipeline(rows: { stage: string; amountMxn: number; fromQuote: boolean }[]): OpenPipelineSummary {
  const byStage = new Map<string, { stage: string; count: number; amountMxn: number }>();
  for (const r of rows) {
    const row = byStage.get(r.stage) ?? { stage: r.stage, count: 0, amountMxn: 0 };
    row.count += 1;
    row.amountMxn = round2(row.amountMxn + r.amountMxn);
    byStage.set(r.stage, row);
  }
  return {
    openCount: rows.length,
    openMxn: round2(rows.reduce((s, r) => s + r.amountMxn, 0)),
    quotedCount: rows.filter((r) => r.fromQuote).length,
    byStage: [...byStage.values()].sort((a, b) => b.amountMxn - a.amountMxn),
  };
}

export interface OpenOpportunityRow {
  id: string;
  name: string;
  accountName: string;
  ownerId: string;
  amountMxn: number;
  // true: el monto viene de la última cotización enviada; false: del monto estimado.
  fromQuote: boolean;
  probability: number;
  lastMovementAt: Date;
}

export interface ProductivityInput {
  now: Date;
  months: YearMonth[];
  sellers: { id: string; name: string }[];
  targets: TargetRow[];
  wonQuotes: { ownerId: string; amountMxn: number }[];
  sentQuotes: { ownerId: string; marginPct: number }[];
  closedOpportunities: { ownerId: string; won: boolean; startedAt: Date; closedAt: Date }[];
  openOpportunities: OpenOpportunityRow[];
  leads: { ownerId: string | null; converted: boolean; quoted: boolean }[];
  invoiced: { ownerId: string; amountMxn: number; paid: boolean }[];
  paidQuotes: { ownerId: string; cycleDays: number }[];
}

export interface ProductivityKpis {
  sales: { amountMxn: number; count: number; targetMxn: number | null; attainmentPct: number | null };
  avgTicketMxn: number | null;
  closeRate: { won: number; lost: number; pct: number | null };
  margin: { avgPct: number | null; quotesSent: number };
  salesCycleDays: number | null;
  pipeline: { openCount: number; openMxn: number; weightedMxn: number; quotedCount: number };
  staleCount: number;
  funnel: { leads: number; opportunities: number; quoted: number; leadToOpportunityPct: number | null; opportunityToQuotePct: number | null };
  invoicedPaid: { invoicedCount: number; invoicedMxn: number; paidCount: number; paidMxn: number; pct: number | null };
  quoteToPaymentDays: number | null;
}

export interface SellerProductivity extends ProductivityKpis {
  seller: { id: string; name: string };
}

export interface StaleOpportunity {
  id: string;
  name: string;
  accountName: string;
  owner: { id: string; name: string };
  amountMxn: number;
  fromQuote: boolean;
  lastMovementAt: Date;
  idleDays: number;
}

export interface ProductivityResult {
  team: ProductivityKpis;
  sellers: SellerProductivity[];
  staleOpportunities: StaleOpportunity[];
}

const round1 = (n: number) => Math.round((n + Number.EPSILON) * 10) / 10;
const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
const pct = (num: number, den: number) => (den > 0 ? round1((num / den) * 100) : null);
const avg = (values: number[]) => (values.length ? round1(values.reduce((s, v) => s + v, 0) / values.length) : null);
const sum = (values: number[]) => round2(values.reduce((s, v) => s + v, 0));

// Días naturales entre dos instantes, por día de Ciudad de México.
export function calendarDaysMx(from: Date, to: Date) {
  return Math.max(0, Math.round((todayMx(to).getTime() - todayMx(from).getTime()) / 86_400_000));
}

// Días completos sin movimiento.
export const idleDays = (lastMovementAt: Date, now: Date) => Math.max(0, Math.floor((now.getTime() - lastMovementAt.getTime()) / 86_400_000));

function kpis(input: ProductivityInput, match: (ownerId: string | null) => boolean, targetMxn: number | null): ProductivityKpis {
  const won = input.wonQuotes.filter((r) => match(r.ownerId));
  const sent = input.sentQuotes.filter((r) => match(r.ownerId));
  const closed = input.closedOpportunities.filter((r) => match(r.ownerId));
  const open = input.openOpportunities.filter((r) => match(r.ownerId));
  const leads = input.leads.filter((r) => match(r.ownerId));
  const invoiced = input.invoiced.filter((r) => match(r.ownerId));
  const paid = input.paidQuotes.filter((r) => match(r.ownerId));

  const salesMxn = sum(won.map((r) => r.amountMxn));
  const wonOpps = closed.filter((r) => r.won);
  const converted = leads.filter((r) => r.converted);
  const quoted = converted.filter((r) => r.quoted);
  const paidInvoices = invoiced.filter((r) => r.paid);
  const invoicedMxn = sum(invoiced.map((r) => r.amountMxn));
  const paidMxn = sum(paidInvoices.map((r) => r.amountMxn));

  return {
    sales: {
      amountMxn: salesMxn,
      count: won.length,
      targetMxn,
      attainmentPct: targetMxn ? pct(salesMxn, targetMxn) : null,
    },
    avgTicketMxn: won.length ? round2(salesMxn / won.length) : null,
    closeRate: { won: wonOpps.length, lost: closed.length - wonOpps.length, pct: pct(wonOpps.length, closed.length) },
    margin: { avgPct: avg(sent.map((r) => r.marginPct)), quotesSent: sent.length },
    salesCycleDays: avg(wonOpps.map((r) => calendarDaysMx(r.startedAt, r.closedAt))),
    pipeline: {
      openCount: open.length,
      openMxn: sum(open.map((r) => r.amountMxn)),
      weightedMxn: sum(open.map((r) => (r.amountMxn * r.probability) / 100)),
      quotedCount: open.filter((r) => r.fromQuote).length,
    },
    staleCount: open.filter((r) => idleDays(r.lastMovementAt, input.now) >= STALE_OPPORTUNITY_DAYS).length,
    funnel: {
      leads: leads.length,
      opportunities: converted.length,
      quoted: quoted.length,
      leadToOpportunityPct: pct(converted.length, leads.length),
      opportunityToQuotePct: pct(quoted.length, converted.length),
    },
    invoicedPaid: {
      invoicedCount: invoiced.length,
      invoicedMxn,
      paidCount: paidInvoices.length,
      paidMxn,
      pct: pct(paidMxn, invoicedMxn),
    },
    quoteToPaymentDays: avg(paid.map((r) => r.cycleDays)),
  };
}

export function computeProductivity(input: ProductivityInput): ProductivityResult {
  const names = new Map(input.sellers.map((s) => [s.id, s.name]));
  const sellers = input.sellers.map((s) => {
    const target = periodTarget(input.targets, s.id, input.months);
    return { seller: s, ...kpis(input, (id) => id === s.id, target) };
  });
  const targets = sellers.map((s) => s.sales.targetMxn).filter((v): v is number => v !== null);
  const ids = new Set(input.sellers.map((s) => s.id));
  // El equipo suma a los vendedores listados (los leads sin responsable no cuentan).
  const team = kpis(input, (id) => id !== null && ids.has(id), targets.length ? sum(targets) : null);

  const staleOpportunities = input.openOpportunities
    .filter((o) => ids.has(o.ownerId))
    .map((o) => ({
      id: o.id,
      name: o.name,
      accountName: o.accountName,
      owner: { id: o.ownerId, name: names.get(o.ownerId) ?? '—' },
      amountMxn: o.amountMxn,
      fromQuote: o.fromQuote,
      lastMovementAt: o.lastMovementAt,
      idleDays: idleDays(o.lastMovementAt, input.now),
    }))
    .filter((o) => o.idleDays >= STALE_OPPORTUNITY_DAYS)
    .sort((a, b) => b.idleDays - a.idleDays || b.amountMxn - a.amountMxn);

  return {
    team,
    sellers: sellers.sort(
      (a, b) => b.sales.amountMxn - a.sales.amountMxn || a.seller.name.localeCompare(b.seller.name, 'es'),
    ),
    staleOpportunities,
  };
}

// Respuesta completa de GET /productivity.
export interface ProductivityReport extends ProductivityResult {
  period: { scope: ProductivityScope; year: number; month: number; months: YearMonth[] };
  companyId: string | null;
  // true: gerencia, supervisión o dirección (ven al equipo); false: solo lo propio.
  seesTeam: boolean;
  canEditTargets: boolean;
  staleDays: number;
}
