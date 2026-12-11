import { INestApplication } from '@nestjs/common';
import { todayMx } from '@teczone/shared';
import request from 'supertest';
import { PrismaService } from '../src/prisma/prisma.service';
import { createTestApp, createUser, loginCookies, resetDatabase } from './helpers';

const PASS = 'Clave12345!';
const inTwoDays = () => new Date(Date.now() + 2 * 86_400_000).toISOString();
const isoDay = (d: Date) => d.toISOString().slice(0, 10);
// PNG de 1x1.
const PNG =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';

// Firma del vendedor, estatus Facturado, cobranza/comisiones e IVA por empresa.
describe('Firma, facturación, cobranza e IVA (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let seller: string[];
  let seller2: string[];
  let manager: string[];
  let supervisor: string[];
  let director: string[];
  let sellerId: string;
  let seller2Id: string;
  let opportunityId: string;
  let border: string;
  let general: string;

  const api = () => request(app.getHttpServer());

  // Margen 20%: venta 1,000, costo 800.
  const item = { description: 'Laptop', quantity: 1, unitCost: 800, unitPrice: 1000, discountPct: 0 };
  const draft = (extra: Record<string, unknown> = {}) => ({
    currency: 'MXN',
    exchangeRate: 18.5,
    validUntil: new Date(Date.now() + 10 * 86_400_000).toISOString().slice(0, 10),
    items: [item],
    ...extra,
  });

  // Cotización aceptada por el cliente, lista para facturar.
  async function acceptedQuote(cookies = seller) {
    const id = (await api().post('/api/quotes').set('Cookie', cookies).send({ opportunityId }).expect(201)).body.id as string;
    await api().put(`/api/quotes/${id}/draft`).set('Cookie', cookies).send(draft()).expect(200);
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
    border = (
      await prisma.company.create({ data: { name: 'TecZone Frontera', legalName: 'TecZone Norte SA', rfc: 'TEN010101AB1', salesTaxRate: 8 } })
    ).id;
    general = (await prisma.company.create({ data: { name: 'TecZone', legalName: 'TecZone SA de CV', rfc: 'TEC010101AB1' } })).id;
    sellerId = (await createUser(prisma, 'pyme@test.mx', PASS, ['EJECUTIVO_PYME'], 'Ejecutivo Uno')).id;
    seller2Id = (await createUser(prisma, 'pyme2@test.mx', PASS, ['EJECUTIVO_PYME'], 'Ejecutivo Dos')).id;
    await createUser(prisma, 'gerente@test.mx', PASS, ['GERENTE_COMERCIAL'], 'Gerente');
    await createUser(prisma, 'super@test.mx', PASS, ['SUPERVISOR'], 'Supervisor');
    await createUser(prisma, 'dir@test.mx', PASS, ['DIRECCION'], 'Dirección');
    await prisma.user.update({ where: { id: sellerId }, data: { defaultCompanyId: border } });
    seller = await loginCookies(app, 'pyme@test.mx', PASS);
    seller2 = await loginCookies(app, 'pyme2@test.mx', PASS);
    manager = await loginCookies(app, 'gerente@test.mx', PASS);
    supervisor = await loginCookies(app, 'super@test.mx', PASS);
    director = await loginCookies(app, 'dir@test.mx', PASS);

    const account = await prisma.account.create({ data: { name: 'Cliente Uno', ownerId: sellerId, createdById: sellerId } });
    opportunityId = (
      await prisma.opportunity.create({
        data: {
          name: 'Renovación',
          pipeline: 'PYME',
          stage: 'SOLICITUD',
          accountId: account.id,
          ownerId: sellerId,
          currency: 'MXN',
          createdById: sellerId,
        },
      })
    ).id;
  });

  afterAll(async () => {
    await app.close();
  });

  describe('IVA para ventas por empresa', () => {
    it('solo acepta 8% o 16%', async () => {
      await api().patch(`/api/companies/${general}`).set('Cookie', manager).send({ salesTaxRate: 10 }).expect(400);
      const res = await api().get('/api/companies').set('Cookie', manager).expect(200);
      expect(res.body.find((c: { id: string }) => c.id === border).salesTaxRate).toBe('8');
    });

    it('sugiere el IVA de la empresa y lo usa si no se elige otro', async () => {
      const defaults = await api().get(`/api/quotes/new-defaults?opportunityId=${opportunityId}`).set('Cookie', seller).expect(200);
      expect(defaults.body).toMatchObject({ company: { id: border }, taxRate: 8 });
      await api().get(`/api/quotes/new-defaults?opportunityId=${opportunityId}`).set('Cookie', director).expect(403);
      const id = (await api().post('/api/quotes').set('Cookie', seller).send({ opportunityId }).expect(201)).body.id;
      const saved = await api().put(`/api/quotes/${id}/draft`).set('Cookie', seller).send(draft()).expect(200);
      expect(Number(saved.body.versions[0].taxRate)).toBe(8);
      expect(Number(saved.body.versions[0].tax)).toBe(80);
      expect(Number(saved.body.versions[0].total)).toBe(1080);
    });

    it('al crear se elige 8% o 16% y después ya no cambia, aunque cambie la empresa', async () => {
      await api().post('/api/quotes').set('Cookie', seller).send({ opportunityId, taxRate: 10 }).expect(400);
      const created = await api().post('/api/quotes').set('Cookie', seller).send({ opportunityId, taxRate: 16 }).expect(201);
      expect(created.body.company.id).toBe(border);
      expect(Number(created.body.versions[0].taxRate)).toBe(16);
      const id = created.body.id;
      const saved = await api().put(`/api/quotes/${id}/draft`).set('Cookie', seller).send(draft()).expect(200);
      expect(Number(saved.body.versions[0].total)).toBe(1160);
      // La gerencia cambia la empresa (la de 16%) y luego otra de 8%: el IVA se queda en 16%.
      await api().put(`/api/quotes/${id}/draft`).set('Cookie', manager).send(draft({ companyId: general })).expect(200);
      const back = await api().put(`/api/quotes/${id}/draft`).set('Cookie', manager).send(draft({ companyId: border })).expect(200);
      expect(Number(back.body.versions[0].taxRate)).toBe(16);
      expect(back.body.statusHistory.at(-1).comment).toBe('IVA 16%');
      // Ni el borrador ni el envío aceptan un IVA distinto.
      const ignored = await api().put(`/api/quotes/${id}/draft`).set('Cookie', seller).send(draft({ taxRate: 8 })).expect(200);
      expect(Number(ignored.body.versions[0].taxRate)).toBe(16);
      // La gerencia puede elegir el IVA al crear con otra empresa.
      const g = await api().post('/api/quotes').set('Cookie', manager).send({ opportunityId, companyId: general, taxRate: 8 }).expect(201);
      expect(g.body.company.id).toBe(general);
      expect(Number(g.body.versions[0].taxRate)).toBe(8);
    });

    it('el IVA elegido se respeta en versiones nuevas y en el PDF aunque cambie el de la empresa', async () => {
      const id = (await api().post('/api/quotes').set('Cookie', seller).send({ opportunityId, taxRate: 16 }).expect(201)).body.id;
      await api().put(`/api/quotes/${id}/draft`).set('Cookie', seller).send(draft()).expect(200);
      await api().post(`/api/quotes/${id}/submit`).set('Cookie', seller).expect(200);
      await api().patch(`/api/companies/${border}`).set('Cookie', manager).send({ salesTaxRate: 16 }).expect(200);
      await api().patch(`/api/companies/${border}`).set('Cookie', manager).send({ salesTaxRate: 8 }).expect(200);
      const v2 = await api().post(`/api/quotes/${id}/versions`).set('Cookie', seller).expect(201);
      expect(Number(v2.body.versions[0].taxRate)).toBe(16);
      expect(Number(v2.body.versions[0].total)).toBe(1160);
      const pdf = await api().get(`/api/quotes/${id}/pdf`).set('Cookie', seller).buffer(true).expect(200);
      expect(pdf.headers['content-type']).toBe('application/pdf');
    });
  });

  describe('firma del vendedor', () => {
    it('valida tipo, contenido y tamaño', async () => {
      await api().put('/api/profile/signature').set('Cookie', seller).send({ dataUrl: 'data:image/gif;base64,R0lGOD==' }).expect(400);
      // Dice PNG pero no lo es.
      await api()
        .put('/api/profile/signature')
        .set('Cookie', seller)
        .send({ dataUrl: `data:image/png;base64,${Buffer.from('no soy imagen').toString('base64')}` })
        .expect(400);
      const big = `data:image/png;base64,${Buffer.alloc(600_000, 1).toString('base64')}`;
      await api().put('/api/profile/signature').set('Cookie', seller).send({ dataUrl: big }).expect(400);
      await api().get('/api/profile/signature').set('Cookie', seller).expect(404);
    });

    it('cada usuario sube la suya y sale en la cotización y el PDF', async () => {
      const res = await api().put('/api/profile/signature').set('Cookie', seller).send({ dataUrl: PNG }).expect(200);
      expect(res.body.hasSignature).toBe(true);
      await api().get('/api/profile/signature').set('Cookie', seller).expect(200).expect('Content-Type', 'image/png');

      const id = await acceptedQuote();
      const quote = await api().get(`/api/quotes/${id}`).set('Cookie', manager).expect(200);
      expect(quote.body.owner).toMatchObject({ name: 'Ejecutivo Uno', hasSignature: true });
      expect(quote.body.owner.signatureMime).toBeUndefined();
      await api().get(`/api/quotes/${id}/signature`).set('Cookie', manager).expect(200).expect('Content-Type', 'image/png');
      // Quien no ve la cotización no ve la firma.
      await api().get(`/api/quotes/${id}/signature`).set('Cookie', seller2).expect(404);
      const pdf = await api().get(`/api/quotes/${id}/pdf`).set('Cookie', seller).expect(200);
      expect(pdf.headers['content-type']).toBe('application/pdf');
    });

    it('el puesto del usuario sale debajo del nombre en la firma', async () => {
      const me = await api().get('/api/profile').set('Cookie', seller).expect(200);
      // Reutiliza la cotización de la prueba anterior para no alterar los conteos del tablero.
      const { id } = await prisma.quote.findFirstOrThrow({ where: { ownerId: me.body.id }, select: { id: true } });
      const before = await api().get(`/api/quotes/${id}`).set('Cookie', manager).expect(200);
      expect(before.body.owner.jobTitle).toBeNull();

      await prisma.user.update({ where: { id: me.body.id }, data: { jobTitle: 'Gerente de cuenta' } });
      expect((await api().get('/api/profile').set('Cookie', seller).expect(200)).body.jobTitle).toBe('Gerente de cuenta');
      const after = await api().get(`/api/quotes/${id}`).set('Cookie', manager).expect(200);
      expect(after.body.owner.jobTitle).toBe('Gerente de cuenta');
      await api().get(`/api/quotes/${id}/pdf`).set('Cookie', seller).expect(200);
      await prisma.user.update({ where: { id: me.body.id }, data: { jobTitle: null } });
    });

    it('se puede quitar', async () => {
      await api().delete('/api/profile/signature').set('Cookie', seller).expect(204);
      expect((await api().get('/api/profile').set('Cookie', seller).expect(200)).body.hasSignature).toBe(false);
    });
  });

  describe('estatus Facturado', () => {
    it('exige el número de factura y solo desde Aceptada', async () => {
      const id = (await api().post('/api/quotes').set('Cookie', seller).send({ opportunityId }).expect(201)).body.id;
      await api().post(`/api/quotes/${id}/invoice`).set('Cookie', seller).send({ invoiceNumber: 'A-1' }).expect(400);

      const accepted = await acceptedQuote();
      const empty = await api().post(`/api/quotes/${accepted}/invoice`).set('Cookie', seller).send({ invoiceNumber: '  ' }).expect(400);
      expect(empty.body.errors[0].message).toBe('Escribe el número de factura');
      await api().post(`/api/quotes/${accepted}/invoice`).set('Cookie', seller2).send({ invoiceNumber: 'A-100' }).expect(404);

      const res = await api().post(`/api/quotes/${accepted}/invoice`).set('Cookie', seller).send({ invoiceNumber: 'A-100' }).expect(200);
      expect(res.body).toMatchObject({ status: 'FACTURADO', invoiceNumber: 'A-100', paidAt: null });
      expect(res.body.invoicedAt).toBeTruthy();
      expect(res.body.statusHistory[0]).toMatchObject({ fromStatus: 'ACEPTADA', toStatus: 'FACTURADO', comment: 'Factura A-100' });
      // Una facturada no se reabre con versión nueva.
      await api().post(`/api/quotes/${accepted}/versions`).set('Cookie', seller).expect(400);
    });

    it('no repite número de factura en la misma empresa y permite corregirlo', async () => {
      const id = await acceptedQuote();
      const dup = await api().post(`/api/quotes/${id}/invoice`).set('Cookie', seller).send({ invoiceNumber: 'A-100' }).expect(400);
      expect(dup.body.message).toMatch(/ya está registrada/);
      await api().post(`/api/quotes/${id}/invoice`).set('Cookie', seller).send({ invoiceNumber: 'A-10' }).expect(200);
      const fixed = await api().post(`/api/quotes/${id}/invoice`).set('Cookie', seller).send({ invoiceNumber: 'A-101' }).expect(200);
      expect(fixed.body.invoiceNumber).toBe('A-101');
      expect(fixed.body.statusHistory[0].comment).toMatch(/A-10 → A-101/);
    });

    it('cuenta como ganada en el tablero', async () => {
      const res = await api().get('/api/quotes/summary').set('Cookie', seller).expect(200);
      // 2 facturadas + 1 aceptada (de la prueba de firma).
      expect(res.body.won.month.count).toBe(3);
    });
  });

  describe('cobranza y comisiones', () => {
    let quoteId: string;
    let otherSellerQuote: string;

    beforeAll(async () => {
      quoteId = (await prisma.quote.findFirstOrThrow({ where: { invoiceNumber: 'A-100' } })).id;
      // Cotización facturada de otro vendedor (creada directo en la base).
      otherSellerQuote = (
        await prisma.quote.create({
          data: {
            opportunityId,
            companyId: general,
            ownerId: seller2Id,
            createdById: seller2Id,
            status: 'FACTURADO',
            invoiceNumber: 'B-1',
            invoicedAt: new Date(),
            createdAt: new Date(Date.now() - 20 * 86_400_000),
            versions: {
              create: {
                number: 1,
                currency: 'USD',
                exchangeRate: 20,
                taxRate: 16,
                minMarginPct: 15,
                validUntil: new Date(),
                subtotal: 100,
                total: 116,
                createdById: seller2Id,
              },
            },
          },
        })
      ).id;
    });

    it('solo gerencia y supervisión registran el pago, con fecha válida', async () => {
      await api().put(`/api/commissions/${quoteId}/payment`).set('Cookie', seller).send({ paidAt: isoDay(todayMx()) }).expect(403);
      const tomorrow = isoDay(new Date(todayMx().getTime() + 86_400_000));
      await api().put(`/api/commissions/${quoteId}/payment`).set('Cookie', manager).send({ paidAt: tomorrow }).expect(400);
      await api().put(`/api/commissions/${quoteId}/payment`).set('Cookie', manager).send({ paidAt: '2020-01-01' }).expect(400);
      await api().put(`/api/commissions/${quoteId}/payment`).set('Cookie', manager).send({}).expect(400);
      const accepted = await prisma.quote.findFirstOrThrow({ where: { status: 'ACEPTADA' } });
      await api().put(`/api/commissions/${accepted.id}/payment`).set('Cookie', manager).send({ paidAt: isoDay(todayMx()) }).expect(400);

      await api().put(`/api/commissions/${quoteId}/payment`).set('Cookie', supervisor).send({ paidAt: isoDay(todayMx()) }).expect(200);
      await api().put(`/api/commissions/${otherSellerQuote}/payment`).set('Cookie', manager).send({ paidAt: isoDay(todayMx()) }).expect(200);
      const quote = await api().get(`/api/quotes/${quoteId}`).set('Cookie', seller).expect(200);
      expect(quote.body.paidAt.slice(0, 10)).toBe(isoDay(todayMx()));
      expect(quote.body.paymentRegisteredBy.name).toBe('Supervisor');
      // Ya pagada, el número de factura no cambia.
      await api().post(`/api/quotes/${quoteId}/invoice`).set('Cookie', seller).send({ invoiceNumber: 'A-999' }).expect(400);
    });

    it('solo gerencia fija el % de comisión, general o por vendedor', async () => {
      await api().put('/api/commissions/settings').set('Cookie', supervisor).send({ defaultPct: 3 }).expect(403);
      await api().put('/api/commissions/settings').set('Cookie', manager).send({ defaultPct: 101 }).expect(400);
      await api().put('/api/commissions/settings').set('Cookie', manager).send({ defaultPct: 3 }).expect(200);
      await api().put(`/api/commissions/sellers/${seller2Id}`).set('Cookie', seller).send({ commissionPct: 50 }).expect(403);
      await api().put(`/api/commissions/sellers/${seller2Id}`).set('Cookie', manager).send({ commissionPct: 5 }).expect(200);
      const sellers = await api().get('/api/commissions/sellers').set('Cookie', manager).expect(200);
      expect(sellers.body.find((s: { id: string }) => s.id === seller2Id).commissionPct).toBe(5);
    });

    it('calcula comisión y ciclo de ingreso; el ejecutivo solo ve lo suyo', async () => {
      const mine = (await api().get('/api/commissions').set('Cookie', seller).expect(200)).body;
      expect(mine.items.every((r: { owner: { id: string } }) => r.owner.id === sellerId)).toBe(true);
      const paid = mine.items.find((r: { id: string }) => r.id === quoteId);
      // Subtotal 1,000 sin IVA × 3% general.
      expect(paid).toMatchObject({ invoiceNumber: 'A-100', baseMxn: 1000, commissionPct: 3, commission: 30, cycleDays: 0 });
      const pending = mine.items.find((r: { invoiceNumber: string }) => r.invoiceNumber === 'A-101');
      expect(pending).toMatchObject({ paidAt: null, cycleDays: null, commission: 30 });
      expect(mine.summary).toMatchObject({ paidCount: 1, commissionPayable: 30, pendingCount: 1, commissionProjected: 30, avgCycleDays: 0 });
      // Aunque pida otro vendedor, el ejecutivo solo ve lo suyo.
      const forced = (await api().get(`/api/commissions?ownerId=${seller2Id}`).set('Cookie', seller).expect(200)).body;
      expect(forced.items.some((r: { owner: { id: string } }) => r.owner.id === seller2Id)).toBe(false);

      const all = (await api().get('/api/commissions?status=pagada').set('Cookie', director).expect(200)).body;
      const usd = all.items.find((r: { id: string }) => r.id === otherSellerQuote);
      // USD 100 × TC 20 = 2,000 MXN × 5% propio del vendedor; 20 días desde que se elaboró.
      expect(usd).toMatchObject({ baseMxn: 2000, commissionPct: 5, commission: 100, cycleDays: 20 });
      expect(all.summary.bySeller.map((s: { owner: { name: string } }) => s.owner.name)).toEqual(['Ejecutivo Dos', 'Ejecutivo Uno']);

      const pendingOnly = (await api().get('/api/commissions?status=pendiente').set('Cookie', manager).expect(200)).body;
      expect(pendingOnly.items.map((r: { invoiceNumber: string }) => r.invoiceNumber)).toEqual(['A-101']);
      const lastYear = (await api().get('/api/commissions?from=2020-01-01&to=2020-12-31').set('Cookie', manager).expect(200)).body;
      expect(lastYear.items).toHaveLength(0);
    });

    it('el pago se puede anular y no está disponible para roles sin acceso', async () => {
      await api().delete(`/api/commissions/${quoteId}/payment`).set('Cookie', seller).expect(403);
      await api().delete(`/api/commissions/${quoteId}/payment`).set('Cookie', manager).expect(204);
      expect((await prisma.quote.findUniqueOrThrow({ where: { id: quoteId } })).paidAt).toBeNull();
      await createUser(prisma, 'preventa@test.mx', PASS, ['PREVENTA']);
      const presales = await loginCookies(app, 'preventa@test.mx', PASS);
      await api().get('/api/commissions').set('Cookie', presales).expect(403);
      await api().get('/api/commissions').expect(401);
    });
  });
});
