import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import {
  commissionBaseMxn,
  computeCommission,
  dayOnly,
  effectiveCommissionPct,
  formatQuoteFolio,
  formatDayOnly,
  incomeCycleDays,
  todayMx,
  type CommissionListQuery,
  type CommissionSettings,
} from '@teczone/shared';
import type { Prisma } from '@teczone/db';
import type { AuthUser } from '../auth/types';
import { COMMISSION_FULL_ROLES, hasAnyRole, QUOTE_WRITE_ROLES } from '../common/access';
import { PrismaService } from '../prisma/prisma.service';
import { SettingsService } from '../settings/settings.service';

const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

// Cobranza de cotizaciones facturadas, comisiones y ciclo de generación de ingreso.
// La política de comisiones está pendiente de definir: el cálculo es provisional y usa el % vigente.
@Injectable()
export class CommissionsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly settings: SettingsService,
  ) {}

  async list(query: CommissionListQuery, user: AuthUser) {
    const paidRange =
      query.from || query.to ? { ...(query.from ? { gte: dayOnly(query.from) } : {}), ...(query.to ? { lte: dayOnly(query.to) } : {}) } : undefined;
    const where: Prisma.QuoteWhereInput = {
      deletedAt: null,
      status: 'FACTURADO',
      // Los ejecutivos solo ven lo propio.
      ownerId: hasAnyRole(user, COMMISSION_FULL_ROLES) ? query.ownerId : user.id,
      ...(query.status === 'pendiente'
        ? { paidAt: null }
        : query.status === 'pagada' || paidRange
          ? { paidAt: paidRange ?? { not: null } }
          : {}),
    };
    const [quotes, settings] = await Promise.all([
      this.prisma.quote.findMany({
        where,
        include: {
          owner: { select: { id: true, name: true, commissionPct: true } },
          company: { select: { id: true, name: true } },
          paymentRegisteredBy: { select: { id: true, name: true } },
          opportunity: { select: { id: true, name: true, account: { select: { id: true, name: true } } } },
          versions: {
            orderBy: { number: 'desc' },
            take: 1,
            select: { number: true, currency: true, exchangeRate: true, subtotal: true, total: true },
          },
        },
        orderBy: [{ paidAt: 'desc' }, { invoicedAt: 'desc' }],
      }),
      this.settings.commissionSettings(),
    ]);

    const items = quotes.flatMap((q) => {
      const v = q.versions[0];
      if (!v) return [];
      const pct = effectiveCommissionPct(q.owner.commissionPct === null ? null : Number(q.owner.commissionPct), settings);
      const baseMxn = commissionBaseMxn(Number(v.subtotal), v.currency, Number(v.exchangeRate));
      return [
        {
          id: q.id,
          folio: formatQuoteFolio(q.folioNumber, v.number),
          account: q.opportunity.account,
          opportunity: { id: q.opportunity.id, name: q.opportunity.name },
          company: q.company,
          owner: { id: q.owner.id, name: q.owner.name },
          invoiceNumber: q.invoiceNumber,
          invoicedAt: q.invoicedAt,
          createdAt: q.createdAt,
          paidAt: q.paidAt,
          paymentRegisteredBy: q.paymentRegisteredBy,
          currency: v.currency,
          subtotal: Number(v.subtotal),
          total: Number(v.total),
          baseMxn,
          commissionPct: pct,
          commission: computeCommission(baseMxn, pct),
          cycleDays: q.paidAt ? incomeCycleDays(q.createdAt, q.paidAt) : null,
          // Días que lleva facturada sin pago, para dar seguimiento a la cobranza.
          daysSinceInvoice: !q.paidAt && q.invoicedAt ? incomeCycleDays(q.invoicedAt, todayMx()) : null,
        },
      ];
    });

    return { settings, items, summary: summarize(items) };
  }

  async registerPayment(id: string, paidAt: Date, user: AuthUser) {
    const quote = await this.find(id);
    if (quote.status !== 'FACTURADO') throw new BadRequestException('Solo se registra el pago de cotizaciones facturadas');
    if (paidAt < todayMx(quote.createdAt)) {
      throw new BadRequestException(
        `La fecha de pago no puede ser anterior a la elaboración de la cotización (${formatDayOnly(todayMx(quote.createdAt))})`,
      );
    }
    const previous = quote.paidAt;
    await this.prisma.$transaction([
      this.prisma.quote.update({ where: { id }, data: { paidAt, paymentRegisteredById: user.id } }),
      this.prisma.quoteStatusHistory.create({
        data: {
          quoteId: id,
          fromStatus: 'FACTURADO',
          toStatus: 'FACTURADO',
          versionNumber: quote.currentVersion,
          userId: user.id,
          comment: `${previous ? 'Fecha de pago corregida' : 'Pago registrado'}: factura ${quote.invoiceNumber ?? '—'} pagada el ${formatDayOnly(paidAt)}`,
        },
      }),
    ]);
    return { id, paidAt };
  }

  async clearPayment(id: string, user: AuthUser) {
    const quote = await this.find(id);
    if (!quote.paidAt) throw new BadRequestException('La factura no tiene pago registrado');
    await this.prisma.$transaction([
      this.prisma.quote.update({ where: { id }, data: { paidAt: null, paymentRegisteredById: null } }),
      this.prisma.quoteStatusHistory.create({
        data: {
          quoteId: id,
          fromStatus: 'FACTURADO',
          toStatus: 'FACTURADO',
          versionNumber: quote.currentVersion,
          userId: user.id,
          comment: `Pago anulado (estaba registrado el ${formatDayOnly(quote.paidAt)})`,
        },
      }),
    ]);
  }

  updateSettings(input: CommissionSettings, user: AuthUser) {
    return this.settings.updateCommissionSettings(input, user);
  }

  // Vendedores con su % propio (vacío = general).
  async sellers() {
    const users = await this.prisma.user.findMany({
      where: { active: true, roles: { some: { role: { in: QUOTE_WRITE_ROLES } } } },
      select: { id: true, name: true, email: true, commissionPct: true, roles: { select: { role: true } } },
      orderBy: { name: 'asc' },
    });
    return users.map((u) => ({
      ...u,
      commissionPct: u.commissionPct === null ? null : Number(u.commissionPct),
      roles: u.roles.map((r) => r.role),
    }));
  }

  async setSellerPct(userId: string, commissionPct: number | null, actor: AuthUser) {
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user) throw new NotFoundException('Usuario no encontrado');
    await this.prisma.$transaction([
      this.prisma.user.update({ where: { id: userId }, data: { commissionPct } }),
      this.prisma.auditLog.create({
        data: {
          entity: 'user',
          entityId: userId,
          action: 'update',
          userId: actor.id,
          changes: { commissionPct, previous: user.commissionPct === null ? null : Number(user.commissionPct) },
        },
      }),
    ]);
    return { id: userId, commissionPct };
  }

  private async find(id: string) {
    const quote = await this.prisma.quote.findFirst({ where: { id, deletedAt: null } });
    if (!quote) throw new NotFoundException('Cotización no encontrada');
    return quote;
  }
}

interface Row {
  owner: { id: string; name: string };
  paidAt: Date | null;
  baseMxn: number;
  commission: number;
  cycleDays: number | null;
}

function summarize(items: Row[]) {
  const paid = items.filter((i) => i.paidAt);
  const pending = items.filter((i) => !i.paidAt);
  const avg = (rows: Row[]) =>
    rows.length ? Math.round((rows.reduce((s, r) => s + (r.cycleDays ?? 0), 0) / rows.length) * 10) / 10 : null;
  const sellers = new Map<string, { owner: Row['owner']; paid: Row[]; pending: Row[] }>();
  for (const i of items) {
    const s = sellers.get(i.owner.id) ?? { owner: i.owner, paid: [], pending: [] };
    (i.paidAt ? s.paid : s.pending).push(i);
    sellers.set(i.owner.id, s);
  }
  const sum = (rows: Row[], k: 'baseMxn' | 'commission') => round2(rows.reduce((s, r) => s + r[k], 0));
  return {
    paidCount: paid.length,
    paidBaseMxn: sum(paid, 'baseMxn'),
    // Comisiones de facturas pagadas: lo que se debe al vendedor.
    commissionPayable: sum(paid, 'commission'),
    pendingCount: pending.length,
    pendingBaseMxn: sum(pending, 'baseMxn'),
    // Comisión estimada de lo facturado aún no cobrado.
    commissionProjected: sum(pending, 'commission'),
    avgCycleDays: avg(paid),
    bySeller: [...sellers.values()]
      .map((s) => ({
        owner: s.owner,
        paidCount: s.paid.length,
        paidBaseMxn: sum(s.paid, 'baseMxn'),
        commissionPayable: sum(s.paid, 'commission'),
        pendingCount: s.pending.length,
        commissionProjected: sum(s.pending, 'commission'),
        avgCycleDays: avg(s.paid),
      }))
      .sort((a, b) => b.commissionPayable - a.commissionPayable || a.owner.name.localeCompare(b.owner.name)),
  };
}
