import { INestApplication } from '@nestjs/common';
import { currentYearMonth, todayMx } from '@teczone/shared';
import request from 'supertest';
import { PrismaService } from '../src/prisma/prisma.service';
import { createTestApp, createUser, loginCookies, resetDatabase } from './helpers';

const PASS = 'Clave12345!';
const inTwoDays = () => new Date(Date.now() + 2 * 86_400_000).toISOString();

interface SellerRow {
  seller: { id: string; name: string };
  sales: { amountMxn: number; count: number; targetMxn: number | null; attainmentPct: number | null };
  closeRate: { won: number; lost: number; pct: number | null };
  margin: { avgPct: number | null; quotesSent: number };
  staleCount: number;
  pipeline: { openCount: number; openMxn: number; weightedMxn: number; quotedCount: number };
  invoicedPaid: { invoicedMxn: number; paidMxn: number; pct: number | null };
  quoteToPaymentDays: number | null;
  funnel: { leads: number; opportunities: number; quoted: number };
}

// Tablero de productividad por vendedor y metas mensuales (FR-16, AC-11).
describe('Productividad por vendedor (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let seller: string[];
  let seller2: string[];
  let manager: string[];
  let supervisor: string[];
  let sellerId: string;
  let seller2Id: string;
  let opportunityId: string;
  let general: string;
  let border: string;
  const { year, month } = currentYearMonth();

  const api = () => request(app.getHttpServer());
  const report = async (cookies: string[], query = '') => (await api().get(`/api/productivity${query}`).set('Cookie', cookies).expect(200)).body;
  const row = (body: { sellers: SellerRow[] }, id: string) => body.sellers.find((s) => s.seller.id === id)!;

  // Margen 20%: venta 1,000, costo 800.
  const draft = (extra: Record<string, unknown> = {}) => ({
    currency: 'MXN',
    exchangeRate: 18.5,
    validUntil: new Date(Date.now() + 10 * 86_400_000).toISOString().slice(0, 10),
    items: [{ description: 'Laptop', quantity: 1, unitCost: 800, unitPrice: 1000, discountPct: 0 }],
    ...extra,
  });

  async function acceptedQuote(cookies: string[], extra: Record<string, unknown> = {}) {
    const id = (await api().post('/api/quotes').set('Cookie', cookies).send({ opportunityId }).expect(201)).body.id as string;
    await api().put(`/api/quotes/${id}/draft`).set('Cookie', cookies).send(draft(extra)).expect(200);
    await api().post(`/api/quotes/${id}/submit`).set('Cookie', cookies).expect(200);
    await api()
      .post(`/api/quotes/${id}/send`)
      .set('Cookie', cookies)
      .send({ channel: 'CORREO', followUp: { subject: 'Seguimiento', dueAt: inTwoDays() } })
      .expect(200);
    await api().post(`/api/quotes/${id}/outcome`).set('Cookie', cookies).send({ status: 'ACEPTADA' }).expect(200);
    return id;
  }

  beforeAll(async () => {
    ({ app, prisma } = await createTestApp());
    await resetDatabase(prisma);
    general = (await prisma.company.create({ data: { name: 'TecZone', legalName: 'TecZone SA de CV', rfc: 'TEC010101AB1' } })).id;
    border = (await prisma.company.create({ data: { name: 'TecZone Norte', legalName: 'TecZone Norte SA', rfc: 'TEN010101AB1' } })).id;
    sellerId = (await createUser(prisma, 'pyme@test.mx', PASS, ['EJECUTIVO_PYME'], 'Ana Ejecutiva')).id;
    seller2Id = (await createUser(prisma, 'pyme2@test.mx', PASS, ['EJECUTIVO_TECH'], 'Beto Ejecutivo')).id;
    await createUser(prisma, 'gerente@test.mx', PASS, ['GERENTE_COMERCIAL'], 'Gerente');
    await createUser(prisma, 'super@test.mx', PASS, ['SUPERVISOR'], 'Supervisor');
    await prisma.user.update({ where: { id: sellerId }, data: { defaultCompanyId: general } });
    seller = await loginCookies(app, 'pyme@test.mx', PASS);
    seller2 = await loginCookies(app, 'pyme2@test.mx', PASS);
    manager = await loginCookies(app, 'gerente@test.mx', PASS);
    supervisor = await loginCookies(app, 'super@test.mx', PASS);

    const account = await prisma.account.create({ data: { name: 'Cliente Uno', ownerId: sellerId, createdById: sellerId } });
    const opp = (data: Record<string, unknown>) =>
      prisma.opportunity.create({
        data: { name: 'Oportunidad', pipeline: 'PYME', stage: 'SOLICITUD', accountId: account.id, ownerId: sellerId, currency: 'MXN', createdById: sellerId, ...data } as never,
      });
    opportunityId = (await opp({ name: 'Renovación', amount: 100_000, probability: 50 })).id;
    // Cerradas en el periodo: una ganada (de un lead recibido en el mes) y una perdida.
    const source = await prisma.leadSource.create({ data: { name: 'Web' } });
    const won = await opp({ name: 'Ganada', stage: 'GANADA', closedAt: new Date() });
    await opp({ name: 'Perdida', stage: 'PERDIDA', closedAt: new Date(), lostReason: 'Precio' });
    await prisma.lead.create({
      data: {
        companyName: 'Cliente Uno',
        contactName: 'Contacto',
        sourceId: source.id,
        ownerId: sellerId,
        createdById: sellerId,
        // Recibido ahora: con "hace 10 días" el lead caía en el mes anterior los días 1 a 10 y el embudo daba 0.
        receivedAt: new Date(),
        status: 'CONVERTIDO',
        convertedOpportunityId: won.id,
      },
    });
    // Abierta y sin movimiento desde hace 9 días.
    const stale = await opp({ name: 'Sin movimiento', amount: 40_000, stage: 'COSTEO_MARGEN', probability: 25 });
    await prisma.$executeRawUnsafe('UPDATE opportunities SET updated_at = ? WHERE id = ?', new Date(Date.now() - 9 * 86_400_000), stale.id);
  });

  afterAll(async () => {
    await app.close();
  });

  it('el ejecutivo solo ve sus indicadores, aunque pida a otro vendedor', async () => {
    const own = await report(seller, `?ownerId=${seller2Id}`);
    expect(own.seesTeam).toBe(false);
    expect(own.canEditTargets).toBe(false);
    expect(own.sellers.map((s: SellerRow) => s.seller.id)).toEqual([sellerId]);
    const other = await report(seller2);
    expect(other.sellers.map((s: SellerRow) => s.seller.id)).toEqual([seller2Id]);
    expect(other.staleOpportunities).toHaveLength(0);
  });

  it('gerencia y supervisión ven al equipo', async () => {
    for (const cookies of [manager, supervisor]) {
      const body = await report(cookies);
      expect(body.seesTeam).toBe(true);
      const ids = body.sellers.map((s: SellerRow) => s.seller.id);
      expect(ids).toEqual(expect.arrayContaining([sellerId, seller2Id]));
    }
    expect((await report(supervisor)).canEditTargets).toBe(false);
    expect((await report(manager)).canEditTargets).toBe(true);
  });

  it('calcula cierre, ciclo, pipeline y estancadas', async () => {
    const body = await report(manager);
    const ana = row(body, sellerId);
    expect(ana.closeRate).toEqual({ won: 1, lost: 1, pct: 50 });
    expect(ana.staleCount).toBe(1);
    expect(body.staleOpportunities[0]).toMatchObject({ name: 'Sin movimiento', idleDays: 9, owner: { id: sellerId } });
    expect(ana.funnel).toMatchObject({ leads: 1, opportunities: 1 });
    // Una actividad reciente saca a la oportunidad de las estancadas.
    const stale = body.staleOpportunities[0].id;
    await prisma.activity.create({ data: { type: 'NOTA', subject: 'Llamé', ownerId: sellerId, relatedType: 'opportunity', relatedId: stale } });
    expect(row(await report(manager), sellerId).staleCount).toBe(0);
  });

  it('solo la gerencia fija la meta mensual', async () => {
    const target = { year, month, amountMxn: 4000 };
    await api().put(`/api/productivity/targets/${sellerId}`).set('Cookie', seller).send(target).expect(403);
    await api().put(`/api/productivity/targets/${sellerId}`).set('Cookie', supervisor).send(target).expect(403);
    await api().put(`/api/productivity/targets/${sellerId}`).set('Cookie', manager).send({ ...target, amountMxn: -1 }).expect(400);
    await api().put(`/api/productivity/targets/${sellerId}`).set('Cookie', manager).send(target).expect(200);
    const ana = row(await report(seller), sellerId);
    expect(ana.sales.targetMxn).toBe(4000);
    expect(await prisma.auditLog.count({ where: { entity: 'sales_target' } })).toBe(1);
  });

  it('ventas contra meta, margen, cobranza y filtro por empresa', async () => {
    const first = await acceptedQuote(seller);
    await acceptedQuote(manager, { companyId: border });
    await api().post(`/api/quotes/${first}/invoice`).set('Cookie', seller).send({ invoiceNumber: 'A-1' }).expect(200);
    await api()
      .put(`/api/commissions/${first}/payment`)
      .set('Cookie', manager)
      .send({ paidAt: todayMx().toISOString().slice(0, 10) })
      .expect(200);

    const ana = row(await report(manager), sellerId);
    expect(ana.sales).toEqual({ amountMxn: 2000, count: 2, targetMxn: 4000, attainmentPct: 50 });
    expect(ana.margin).toEqual({ avgPct: 20, quotesSent: 2 });
    expect(ana.invoicedPaid).toMatchObject({ invoicedMxn: 1000, paidMxn: 1000, pct: 100 });
    expect(ana.quoteToPaymentDays).toBe(0);

    const onlyBorder = row(await report(manager, `?companyId=${border}`), sellerId);
    expect(onlyBorder.sales.amountMxn).toBe(1000);
    expect(onlyBorder.invoicedPaid.invoicedMxn).toBe(0);
    // Las oportunidades cerradas no tienen cotización de esa empresa.
    expect(onlyBorder.closeRate.pct).toBeNull();
  });

  it('la meta rige los meses siguientes y se suma en el acumulado; null la quita', async () => {
    const yearly = await report(manager, `?scope=anio&year=${year}&month=${month}`);
    expect(row(yearly, sellerId).sales.targetMxn).toBe(4000);
    if (month < 12) {
      const next = await report(manager, `?year=${year}&month=${month + 1}`);
      expect(row(next, sellerId).sales.targetMxn).toBe(4000);
    }
    await api().put(`/api/productivity/targets/${sellerId}`).set('Cookie', manager).send({ year, month, amountMxn: null }).expect(200);
    expect(row(await report(manager), sellerId).sales.targetMxn).toBeNull();
  });

  it('el pipeline usa el subtotal de la última cotización enviada o, sin ella, el monto estimado', async () => {
    await prisma.user.update({ where: { id: seller2Id }, data: { defaultCompanyId: general } });
    const account = await prisma.account.create({ data: { name: 'Cliente Dos', ownerId: seller2Id, createdById: seller2Id } });
    const opp = await prisma.opportunity.create({
      data: { name: 'Equipo de red', pipeline: 'PYME', stage: 'SOLICITUD', accountId: account.id, ownerId: seller2Id, currency: 'MXN', amount: 50_000, probability: 50, createdById: seller2Id },
    });
    const pipeline = async () => row(await report(manager, `?ownerId=${seller2Id}`), seller2Id).pipeline;
    // Pipeline abierto de Inicio (el ejecutivo solo ve sus oportunidades).
    const home = async () => (await api().get('/api/opportunities/pipeline').set('Cookie', seller2).expect(200)).body;
    expect(await pipeline()).toEqual({ openCount: 1, openMxn: 50_000, weightedMxn: 25_000, quotedCount: 0 });
    expect(await home()).toEqual({ openCount: 1, openMxn: 50_000, quotedCount: 0, byStage: [{ stage: 'SOLICITUD', count: 1, amountMxn: 50_000 }] });

    // Un borrador no cuenta: sigue el monto estimado.
    const id = (await api().post('/api/quotes').set('Cookie', seller2).send({ opportunityId: opp.id }).expect(201)).body.id as string;
    await api().put(`/api/quotes/${id}/draft`).set('Cookie', seller2).send(draft()).expect(200);
    await api().post(`/api/quotes/${id}/submit`).set('Cookie', seller2).expect(200);
    expect((await pipeline()).openMxn).toBe(50_000);

    await api()
      .post(`/api/quotes/${id}/send`)
      .set('Cookie', seller2)
      .send({ channel: 'CORREO', followUp: { subject: 'Seguimiento', dueAt: inTwoDays() } })
      .expect(200);
    expect(await pipeline()).toEqual({ openCount: 1, openMxn: 1000, weightedMxn: 500, quotedCount: 1 });
    expect(await home()).toMatchObject({ openCount: 1, openMxn: 1000, quotedCount: 1 });

    // Perdida: deja de contar y vuelve el monto estimado.
    await api().post(`/api/quotes/${id}/outcome`).set('Cookie', seller2).send({ status: 'RECHAZADA', comment: 'Precio' }).expect(200);
    expect(await pipeline()).toEqual({ openCount: 1, openMxn: 50_000, weightedMxn: 25_000, quotedCount: 0 });
    expect(await home()).toMatchObject({ openCount: 1, openMxn: 50_000, quotedCount: 0 });
  });

  it('rechaza un periodo inválido', async () => {
    await api().get('/api/productivity?month=13').set('Cookie', manager).expect(400);
  });
});
