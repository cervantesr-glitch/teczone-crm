import { describe, expect, it } from 'vitest';
import {
  computeProductivity,
  effectiveTarget,
  periodTarget,
  pipelineAmount,
  summarizeOpenPipeline,
  productivityPeriod,
  type ProductivityInput,
  type TargetRow,
} from './productivity';

const targets: TargetRow[] = [
  { userId: 'a', year: 2026, month: 3, amountMxn: 100_000 },
  { userId: 'a', year: 2026, month: 6, amountMxn: 150_000 },
  { userId: 'b', year: 2025, month: 12, amountMxn: 80_000 },
];

describe('metas de venta', () => {
  it('usa la meta del mes o la anterior más reciente', () => {
    expect(effectiveTarget(targets, 'a', 2026, 2)).toBeNull();
    expect(effectiveTarget(targets, 'a', 2026, 3)).toBe(100_000);
    expect(effectiveTarget(targets, 'a', 2026, 5)).toBe(100_000);
    expect(effectiveTarget(targets, 'a', 2026, 11)).toBe(150_000);
    expect(effectiveTarget(targets, 'b', 2026, 1)).toBe(80_000);
  });

  it('suma las metas de cada mes en el acumulado del año', () => {
    const p = productivityPeriod('anio', 2026, 7);
    expect(p.months).toHaveLength(7);
    // ene-feb sin meta, mar-may 100k, jun-jul 150k.
    expect(periodTarget(targets, 'a', p.months)).toBe(600_000);
    expect(periodTarget(targets, 'c', p.months)).toBeNull();
  });

  it('calcula los límites del periodo en hora de Ciudad de México', () => {
    const p = productivityPeriod('mes', 2026, 12);
    expect(p.start.toISOString()).toBe('2026-12-01T06:00:00.000Z');
    expect(p.end.toISOString()).toBe('2027-01-01T06:00:00.000Z');
    expect(p.startDay.toISOString()).toBe('2026-12-01T00:00:00.000Z');
    expect(p.endDay.toISOString()).toBe('2027-01-01T00:00:00.000Z');
  });
});

describe('indicadores por vendedor (conjunto conocido, AC-11)', () => {
  const now = new Date('2026-11-30T18:00:00.000Z');
  const days = (n: number) => new Date(now.getTime() - n * 86_400_000);
  const input: ProductivityInput = {
    now,
    months: [{ year: 2026, month: 11 }],
    sellers: [
      { id: 'a', name: 'Ana' },
      { id: 'b', name: 'Beto' },
    ],
    targets: [{ userId: 'a', year: 2026, month: 1, amountMxn: 200_000 }],
    wonQuotes: [
      { ownerId: 'a', amountMxn: 100_000 },
      { ownerId: 'a', amountMxn: 50_000 },
      { ownerId: 'b', amountMxn: 30_000 },
    ],
    sentQuotes: [
      { ownerId: 'a', marginPct: 20 },
      { ownerId: 'a', marginPct: 30 },
      { ownerId: 'b', marginPct: 15 },
    ],
    closedOpportunities: [
      { ownerId: 'a', won: true, startedAt: new Date('2026-11-01T17:00:00Z'), closedAt: new Date('2026-11-11T17:00:00Z') },
      { ownerId: 'a', won: true, startedAt: new Date('2026-10-22T17:00:00Z'), closedAt: new Date('2026-11-11T17:00:00Z') },
      { ownerId: 'a', won: false, startedAt: days(30), closedAt: days(2) },
      { ownerId: 'b', won: false, startedAt: days(30), closedAt: days(2) },
    ],
    openOpportunities: [
      { id: 'o1', name: 'Switches', accountName: 'Cliente 1', ownerId: 'a', amountMxn: 100_000, fromQuote: true, probability: 50, lastMovementAt: days(1) },
      { id: 'o2', name: 'Licencias', accountName: 'Cliente 2', ownerId: 'a', amountMxn: 40_000, fromQuote: false, probability: 25, lastMovementAt: days(7.5) },
      { id: 'o3', name: 'Servidores', accountName: 'Cliente 3', ownerId: 'b', amountMxn: 10_000, fromQuote: false, probability: 10, lastMovementAt: days(20) },
    ],
    leads: [
      { ownerId: 'a', converted: true, quoted: true },
      { ownerId: 'a', converted: true, quoted: false },
      { ownerId: 'a', converted: false, quoted: false },
      { ownerId: 'a', converted: false, quoted: false },
      { ownerId: null, converted: false, quoted: false },
    ],
    invoiced: [
      { ownerId: 'a', amountMxn: 100_000, paid: true },
      { ownerId: 'a', amountMxn: 50_000, paid: false },
    ],
    paidQuotes: [
      { ownerId: 'a', cycleDays: 10 },
      { ownerId: 'a', cycleDays: 21 },
    ],
  };
  const r = computeProductivity(input);
  const ana = r.sellers.find((s) => s.seller.id === 'a')!;
  const beto = r.sellers.find((s) => s.seller.id === 'b')!;

  it('ventas contra meta y ticket promedio', () => {
    expect(ana.sales).toEqual({ amountMxn: 150_000, count: 2, targetMxn: 200_000, attainmentPct: 75 });
    expect(ana.avgTicketMxn).toBe(75_000);
    expect(beto.sales.targetMxn).toBeNull();
    expect(beto.sales.attainmentPct).toBeNull();
    expect(r.team.sales).toEqual({ amountMxn: 180_000, count: 3, targetMxn: 200_000, attainmentPct: 90 });
  });

  it('tasa de cierre, margen y ciclo de venta', () => {
    expect(ana.closeRate).toEqual({ won: 2, lost: 1, pct: 66.7 });
    expect(beto.closeRate.pct).toBe(0);
    expect(ana.margin).toEqual({ avgPct: 25, quotesSent: 2 });
    // 10 y 20 días.
    expect(ana.salesCycleDays).toBe(15);
    expect(beto.salesCycleDays).toBeNull();
  });

  it('pipeline ponderado y oportunidades estancadas', () => {
    expect(ana.pipeline).toEqual({ openCount: 2, openMxn: 140_000, weightedMxn: 60_000, quotedCount: 1 });
    expect(ana.staleCount).toBe(1);
    expect(r.team.staleCount).toBe(2);
    expect(r.staleOpportunities.map((o) => [o.id, o.idleDays, o.owner.name])).toEqual([
      ['o3', 20, 'Beto'],
      ['o2', 7, 'Ana'],
    ]);
  });

  it('conversión, cobranza y ciclo cotización → pago', () => {
    expect(ana.funnel).toEqual({ leads: 4, opportunities: 2, quoted: 1, leadToOpportunityPct: 50, opportunityToQuotePct: 50 });
    // El lead sin responsable no cuenta en el equipo.
    expect(r.team.funnel.leads).toBe(4);
    expect(ana.invoicedPaid).toEqual({ invoicedCount: 2, invoicedMxn: 150_000, paidCount: 1, paidMxn: 100_000, pct: 66.7 });
    expect(beto.invoicedPaid.pct).toBeNull();
    expect(ana.quoteToPaymentDays).toBe(15.5);
  });

  it('ordena a los vendedores por ventas', () => {
    expect(r.sellers.map((s) => s.seller.name)).toEqual(['Ana', 'Beto']);
  });
});

describe('monto de la oportunidad en el pipeline', () => {
  const at = (iso: string) => new Date(iso);

  it('sin cotización enviada usa el monto estimado', () => {
    expect(pipelineAmount(50_000, [])).toEqual({ amountMxn: 50_000, fromQuote: false });
  });

  it('usa la versión enviada más reciente entre todas las cotizaciones', () => {
    const versions = [
      { quoteStatus: 'EN_NEGOCIACION', issuedAt: at('2026-11-01T17:00:00Z'), subtotalMxn: 120_000 },
      // v2 de la misma cotización, reenviada con descuento.
      { quoteStatus: 'EN_NEGOCIACION', issuedAt: at('2026-11-10T17:00:00Z'), subtotalMxn: 95_000 },
      // Otra cotización enviada antes.
      { quoteStatus: 'ENVIADA', issuedAt: at('2026-11-05T17:00:00Z'), subtotalMxn: 30_000 },
    ];
    expect(pipelineAmount(50_000, versions)).toEqual({ amountMxn: 95_000, fromQuote: true });
  });

  it('ignora las cotizaciones perdidas y conserva las vencidas', () => {
    const lost = { quoteStatus: 'RECHAZADA', issuedAt: at('2026-11-20T17:00:00Z'), subtotalMxn: 200_000 };
    const expired = { quoteStatus: 'VENCIDA', issuedAt: at('2026-11-02T17:00:00Z'), subtotalMxn: 80_000 };
    expect(pipelineAmount(50_000, [lost, expired])).toEqual({ amountMxn: 80_000, fromQuote: true });
    expect(pipelineAmount(50_000, [lost])).toEqual({ amountMxn: 50_000, fromQuote: false });
  });
});

describe('pipeline abierto de Inicio', () => {
  it('suma por etapa y cuenta las que tienen cotización enviada', () => {
    const r = summarizeOpenPipeline([
      { stage: 'SOLICITUD', amountMxn: 10_000, fromQuote: false },
      { stage: 'COTIZACION_ENVIADA', amountMxn: 25_000.5, fromQuote: true },
      { stage: 'COTIZACION_ENVIADA', amountMxn: 4_999.5, fromQuote: true },
    ]);
    expect(r).toEqual({
      openCount: 3,
      openMxn: 40_000,
      quotedCount: 2,
      byStage: [
        { stage: 'COTIZACION_ENVIADA', count: 2, amountMxn: 30_000 },
        { stage: 'SOLICITUD', count: 1, amountMxn: 10_000 },
      ],
    });
  });
});
