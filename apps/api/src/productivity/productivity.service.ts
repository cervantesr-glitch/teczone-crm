import { Injectable, NotFoundException } from '@nestjs/common';
import {
  CLOSED_STAGES,
  commissionBaseMxn,
  computeProductivity,
  currentYearMonth,
  effectiveTarget,
  incomeCycleDays,
  pipelineAmount,
  productivityPeriod,
  SELLER_ROLES,
  STAGE_PROBABILITY,
  STALE_OPPORTUNITY_DAYS,
  WON_QUOTE_STATUSES,
  type ProductivityQuery,
  type ProductivityReport,
  type SalesTargetInput,
} from '@teczone/shared';
import type { Prisma } from '@teczone/db';
import type { AuthUser } from '../auth/types';
import { hasAnyRole, PRODUCTIVITY_FULL_ROLES, SALES_TARGET_ROLES } from '../common/access';
import { PrismaService } from '../prisma/prisma.service';
import { SettingsService } from '../settings/settings.service';

const lastVersion = {
  orderBy: { number: 'desc' as const },
  take: 1,
  select: { currency: true, exchangeRate: true, subtotal: true },
};

type VersionAmount = { currency: 'MXN' | 'USD'; exchangeRate: Prisma.Decimal; subtotal: Prisma.Decimal };
const amountMxn = (v: VersionAmount) => commissionBaseMxn(Number(v.subtotal), v.currency, Number(v.exchangeRate));

const maxDate = (...dates: (Date | null | undefined)[]) =>
  new Date(Math.max(...dates.filter((d): d is Date => !!d).map((d) => d.getTime())));

// Indicadores de productividad por vendedor (FR-16). Las definiciones están en
// packages/shared/src/productivity.ts.
@Injectable()
export class ProductivityService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly settings: SettingsService,
  ) {}

  async report(query: ProductivityQuery, user: AuthUser): Promise<ProductivityReport & { monthTargets: Record<string, number | null> }> {
    const now = new Date();
    const current = currentYearMonth(now);
    const period = productivityPeriod(query.scope, query.year ?? current.year, query.month ?? current.month);
    const seesTeam = hasAnyRole(user, PRODUCTIVITY_FULL_ROLES);
    // Los ejecutivos solo ven lo propio, aunque pidan a otro vendedor.
    const ownerId = seesTeam ? query.ownerId : user.id;
    const companyId = query.companyId;
    const owner = ownerId ? { ownerId } : {};
    const company = companyId ? { companyId } : {};
    // Con filtro de empresa, las oportunidades cuentan si tienen una cotización de esa empresa.
    const oppCompany: Prisma.OpportunityWhereInput = companyId ? { quotes: { some: { deletedAt: null, companyId } } } : {};
    const inPeriod = { gte: period.start, lt: period.end };

    const [won, sent, closedOpps, openOpps, leads, invoiced, paid, quoteSettings] = await Promise.all([
      this.prisma.quote.findMany({
        where: { deletedAt: null, ...owner, ...company, status: { in: [...WON_QUOTE_STATUSES] }, closedAt: inPeriod },
        select: { ownerId: true, versions: lastVersion },
      }),
      this.prisma.quote.findMany({
        where: { deletedAt: null, ...owner, ...company, sentAt: inPeriod },
        select: {
          ownerId: true,
          versions: { where: { issuedAt: { not: null } }, orderBy: { number: 'desc' }, take: 1, select: { marginPct: true } },
        },
      }),
      this.prisma.opportunity.findMany({
        where: { deletedAt: null, ...owner, ...oppCompany, stage: { in: [...CLOSED_STAGES] }, closedAt: inPeriod },
        select: { ownerId: true, stage: true, createdAt: true, closedAt: true, sourceLeads: { select: { receivedAt: true } } },
      }),
      this.prisma.opportunity.findMany({
        where: { deletedAt: null, ...owner, ...oppCompany, closedAt: null, stage: { notIn: [...CLOSED_STAGES] } },
        select: {
          id: true,
          name: true,
          ownerId: true,
          stage: true,
          amount: true,
          currency: true,
          probability: true,
          updatedAt: true,
          account: { select: { name: true } },
          stageHistory: { orderBy: { createdAt: 'desc' }, take: 1, select: { createdAt: true } },
          // Todas las cotizaciones vigentes: la más reciente marca el último movimiento y su versión
          // enviada más reciente da el monto del pipeline.
          quotes: {
            where: { deletedAt: null },
            orderBy: { updatedAt: 'desc' },
            select: {
              updatedAt: true,
              status: true,
              versions: {
                where: { issuedAt: { not: null } },
                orderBy: { issuedAt: 'desc' },
                take: 1,
                select: { issuedAt: true, currency: true, exchangeRate: true, subtotal: true },
              },
            },
          },
        },
      }),
      this.prisma.lead.findMany({
        where: { deletedAt: null, ...owner, receivedAt: inPeriod },
        select: {
          ownerId: true,
          convertedOpportunityId: true,
          convertedOpportunity: { select: { quotes: { where: { deletedAt: null, ...company }, take: 1, select: { id: true } } } },
        },
      }),
      this.prisma.quote.findMany({
        where: { deletedAt: null, ...owner, ...company, status: 'FACTURADO', invoicedAt: inPeriod },
        select: { ownerId: true, paidAt: true, versions: lastVersion },
      }),
      this.prisma.quote.findMany({
        where: { deletedAt: null, ...owner, ...company, status: 'FACTURADO', paidAt: { gte: period.startDay, lt: period.endDay } },
        select: { ownerId: true, createdAt: true, paidAt: true },
      }),
      this.settings.quoteSettings(),
    ]);

    // Última actividad registrada en cada oportunidad abierta.
    const activity = openOpps.length
      ? await this.prisma.activity.groupBy({
          by: ['relatedId'],
          where: { relatedType: 'opportunity', relatedId: { in: openOpps.map((o) => o.id) } },
          _max: { createdAt: true, completedAt: true },
        })
      : [];
    const lastActivity = new Map(activity.map((a) => [a.relatedId, maxDate(a._max.createdAt, a._max.completedAt)]));

    // Vendedores: los de rol comercial activos y cualquiera con datos en el periodo.
    const dataOwners = new Set<string>(
      [won, sent, closedOpps, openOpps, invoiced, paid].flatMap((rows) => rows.map((r) => r.ownerId)).concat(
        leads.flatMap((l) => (l.ownerId ? [l.ownerId] : [])),
      ),
    );
    const sellers = await this.prisma.user.findMany({
      where: ownerId
        ? { id: ownerId }
        : { OR: [{ active: true, roles: { some: { role: { in: [...SELLER_ROLES] } } } }, { id: { in: [...dataOwners] } }] },
      select: { id: true, name: true },
      orderBy: { name: 'asc' },
    });
    const sellerIds = sellers.map((s) => s.id);
    const targets = (
      await this.prisma.salesTarget.findMany({ where: { userId: { in: sellerIds }, year: { lte: period.year } } })
    ).map((t) => ({ userId: t.userId, year: t.year, month: t.month, amountMxn: Number(t.amountMxn) }));

    const toMxn = (amount: Prisma.Decimal | null, currency: 'MXN' | 'USD' | null) =>
      amount === null ? 0 : Number(amount) * (currency === 'USD' ? quoteSettings.usdExchangeRate : 1);

    const result = computeProductivity({
      now,
      months: period.months,
      sellers,
      targets,
      wonQuotes: won.flatMap((q) => (q.versions[0] ? [{ ownerId: q.ownerId, amountMxn: amountMxn(q.versions[0]) }] : [])),
      sentQuotes: sent.flatMap((q) => (q.versions[0] ? [{ ownerId: q.ownerId, marginPct: Number(q.versions[0].marginPct) }] : [])),
      closedOpportunities: closedOpps.map((o) => ({
        ownerId: o.ownerId,
        won: o.stage === 'GANADA',
        // Inicio del ciclo: el lead más antiguo que originó la oportunidad o, si no hay, su alta.
        startedAt: new Date(Math.min(o.createdAt.getTime(), ...o.sourceLeads.map((l) => l.receivedAt.getTime()))),
        closedAt: o.closedAt!,
      })),
      openOpportunities: openOpps.map((o) => ({
        id: o.id,
        name: o.name,
        accountName: o.account.name,
        ownerId: o.ownerId,
        ...pipelineAmount(
          toMxn(o.amount, o.currency),
          o.quotes.flatMap((q) =>
            q.versions.map((v) => ({ quoteStatus: q.status, issuedAt: v.issuedAt!, subtotalMxn: amountMxn(v) })),
          ),
        ),
        probability: o.probability ?? STAGE_PROBABILITY[o.stage],
        lastMovementAt: maxDate(o.updatedAt, o.stageHistory[0]?.createdAt, o.quotes[0]?.updatedAt, lastActivity.get(o.id)),
      })),
      leads: leads.map((l) => ({
        ownerId: l.ownerId,
        converted: !!l.convertedOpportunityId,
        quoted: !!l.convertedOpportunity?.quotes.length,
      })),
      invoiced: invoiced.flatMap((q) => (q.versions[0] ? [{ ownerId: q.ownerId, amountMxn: amountMxn(q.versions[0]), paid: !!q.paidAt }] : [])),
      paidQuotes: paid.map((q) => ({ ownerId: q.ownerId, cycleDays: incomeCycleDays(q.createdAt, q.paidAt!) })),
    });

    return {
      ...result,
      period: { scope: period.scope, year: period.year, month: period.month, months: period.months },
      companyId: companyId ?? null,
      seesTeam,
      canEditTargets: hasAnyRole(user, SALES_TARGET_ROLES),
      staleDays: STALE_OPPORTUNITY_DAYS,
      // Meta vigente del mes elegido (para editarla); en el acumulado, sales.targetMxn es la suma.
      monthTargets: Object.fromEntries(sellerIds.map((id) => [id, effectiveTarget(targets, id, period.year, period.month)])),
    };
  }

  // Fija (o quita, con null) la meta de un vendedor a partir de un mes.
  async setTarget(userId: string, input: SalesTargetInput, actor: AuthUser) {
    const user = await this.prisma.user.findUnique({ where: { id: userId }, select: { id: true } });
    if (!user) throw new NotFoundException('Usuario no encontrado');
    const key = { userId_year_month: { userId, year: input.year, month: input.month } };
    const previous = await this.prisma.salesTarget.findUnique({ where: key });
    await this.prisma.$transaction([
      input.amountMxn === null
        ? this.prisma.salesTarget.deleteMany({ where: { userId, year: input.year, month: input.month } })
        : this.prisma.salesTarget.upsert({
            where: key,
            create: { userId, year: input.year, month: input.month, amountMxn: input.amountMxn, updatedById: actor.id },
            update: { amountMxn: input.amountMxn, updatedById: actor.id },
          }),
      this.prisma.auditLog.create({
        data: {
          entity: 'sales_target',
          entityId: userId,
          action: input.amountMxn === null ? 'delete' : previous ? 'update' : 'create',
          userId: actor.id,
          changes: { ...input, previous: previous ? Number(previous.amountMxn) : null },
        },
      }),
    ]);
    return { userId, ...input };
  }
}
