import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { PrismaService } from '../src/prisma/prisma.service';
import { createTestApp, createUser, loginCookies, resetDatabase } from './helpers';

const PASS = 'Clave12345!';
// PNG de 1x1.
const PNG =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';

describe('Imagen en partida libre (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let seller: string[];
  let other: string[];
  let opportunityId: string;
  let productId: string;

  const api = () => request(app.getHttpServer());
  const item = (extra: Record<string, unknown> = {}) => ({
    description: 'Gabinete a la medida',
    quantity: 1,
    unitCost: 800,
    unitPrice: 1000,
    discountPct: 0,
    ...extra,
  });
  const draft = (items: unknown[]) => ({
    currency: 'MXN',
    exchangeRate: 18.5,
    validUntil: new Date(Date.now() + 10 * 86_400_000).toISOString().slice(0, 10),
    items,
  });
  const newQuote = async () => (await api().post('/api/quotes').set('Cookie', seller).send({ opportunityId }).expect(201)).body.id as string;
  const upload = (id: string, dataUrl: string, cookies = seller) =>
    api().post(`/api/quotes/${id}/images`).set('Cookie', cookies).send({ dataUrl });

  beforeAll(async () => {
    ({ app, prisma } = await createTestApp());
    await resetDatabase(prisma);
    await prisma.company.create({ data: { name: 'TecZone', legalName: 'TecZone SA de CV', rfc: 'TEC010101AB1' } });
    const sellerId = (await createUser(prisma, 'pyme@test.mx', PASS, ['EJECUTIVO_PYME'], 'Ejecutivo')).id;
    await createUser(prisma, 'otro@test.mx', PASS, ['EJECUTIVO_PYME'], 'Otro');
    seller = await loginCookies(app, 'pyme@test.mx', PASS);
    other = await loginCookies(app, 'otro@test.mx', PASS);
    const account = await prisma.account.create({ data: { name: 'Cliente', ownerId: sellerId, createdById: sellerId } });
    opportunityId = (
      await prisma.opportunity.create({
        data: { name: 'Equipos', pipeline: 'PYME', stage: 'SOLICITUD', accountId: account.id, ownerId: sellerId, createdById: sellerId },
      })
    ).id;
    productId = (
      await prisma.product.create({ data: { name: 'Laptop', category: 'HARDWARE', unitCost: 800, listPrice: 1000, currency: 'MXN' } })
    ).id;
  });

  afterAll(async () => {
    await app.close();
  });

  it('valida tipo, contenido y tamaño de la imagen', async () => {
    const id = await newQuote();
    await upload(id, 'data:image/gif;base64,R0lGODlhAQABAAAAACw=').expect(400);
    const fake = await upload(id, `data:image/png;base64,${Buffer.from('no soy imagen').toString('base64')}`).expect(400);
    expect(fake.body.message).toContain('no es una imagen PNG o JPG válida');
    const big = `data:image/jpeg;base64,${Buffer.alloc(1_100_000, 1).toString('base64')}`;
    await upload(id, big).expect(400);
    // Otro ejecutivo no ve ni modifica la cotización.
    await upload(id, PNG, other).expect(404);
  });

  it('se liga a la partida libre, sale en la cotización y en el PDF y pasa a la versión nueva', async () => {
    const id = await newQuote();
    const imageId = (await upload(id, PNG).expect(201)).body.id;
    const saved = await api().put(`/api/quotes/${id}/draft`).set('Cookie', seller).send(draft([item({ imageId }), item({ description: 'Sin imagen' })])).expect(200);
    expect(saved.body.versions[0].items.map((i: { imageId: string | null }) => i.imageId)).toEqual([imageId, null]);
    const img = await api().get(`/api/quotes/${id}/images/${imageId}`).set('Cookie', seller).buffer(true).expect(200);
    expect(img.headers['content-type']).toBe('image/png');
    await api().get(`/api/quotes/${id}/images/${imageId}`).set('Cookie', other).expect(404);
    const pdf = await api().get(`/api/quotes/${id}/pdf`).set('Cookie', seller).buffer(true).expect(200);
    expect(pdf.headers['content-type']).toBe('application/pdf');
    expect(pdf.body.toString('latin1')).toContain('/Subtype /Image');

    await api().post(`/api/quotes/${id}/submit`).set('Cookie', seller).expect(200);
    // Fuera de borrador no se suben imágenes.
    await upload(id, PNG).expect(400);
    const v2 = await api().post(`/api/quotes/${id}/versions`).set('Cookie', seller).expect(201);
    expect(v2.body.versions[0].items[0].imageId).toBe(imageId);
  });

  it('solo partidas libres llevan imagen y solo imágenes de la misma cotización', async () => {
    const id = await newQuote();
    const otherQuote = await newQuote();
    const foreign = (await upload(otherQuote, PNG).expect(201)).body.id;
    await api().put(`/api/quotes/${id}/draft`).set('Cookie', seller).send(draft([item({ imageId: foreign })])).expect(400);
    const imageId = (await upload(id, PNG).expect(201)).body.id;
    const res = await api().put(`/api/quotes/${id}/draft`).set('Cookie', seller).send(draft([item({ imageId, productId })])).expect(400);
    expect(res.body.message).toContain('Solo las partidas libres');
  });

  it('al quitar la imagen y guardar se borra', async () => {
    const id = await newQuote();
    const imageId = (await upload(id, PNG).expect(201)).body.id;
    await api().put(`/api/quotes/${id}/draft`).set('Cookie', seller).send(draft([item({ imageId })])).expect(200);
    await api().put(`/api/quotes/${id}/draft`).set('Cookie', seller).send(draft([item()])).expect(200);
    expect(await prisma.quoteImage.count({ where: { id: imageId } })).toBe(0);
    await api().get(`/api/quotes/${id}/images/${imageId}`).set('Cookie', seller).expect(404);
  });
});
