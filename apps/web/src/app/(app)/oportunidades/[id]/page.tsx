'use client';

import {
  CLOSED_STAGES,
  PIPELINE_LABELS,
  PIPELINE_STAGES,
  SALES_TAX_RATES,
  STAGE_LABELS,
  type OpportunityStage,
  type SalesTaxRate,
} from '@teczone/shared';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import { Activities } from '@/components/activities';
import { QuoteStatusBadge } from '@/components/quote-badge';
import { StageBadge } from '@/components/stage-badge';
import { Button, Card, ErrorText, Field, Input, LoadingPage, Modal, Select, Textarea } from '@/components/ui';
import { api, ApiError } from '@/lib/api';
import type { Company } from '@/lib/companies';
import type { OpportunityDetail } from '@/lib/crm';
import { formatDate, formatDateTime, formatDay, formatMoney } from '@/lib/format';
import { canEditOpportunity, canPickQuoteCompany, isManager } from '@/lib/permissions';
import { useSession } from '@/lib/session';

const errorMessage = (e: unknown, fallback: string) =>
  e instanceof ApiError ? e.errors?.map((x) => x.message).join('. ') || e.message : fallback;

interface EditForm {
  name: string;
  amount: string;
  currency: string;
  expectedCloseDate: string;
  probability: string;
  primaryContactId: string;
}

export default function OpportunityPage() {
  const { id } = useParams<{ id: string }>();
  const user = useSession();
  const router = useRouter();
  const [opp, setOpp] = useState<OpportunityDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState<EditForm | null>(null);
  const [losing, setLosing] = useState(false);
  const [quoting, setQuoting] = useState(false);

  const load = useCallback(async () => {
    try {
      setOpp(await api<OpportunityDetail>(`/opportunities/${id}`));
    } catch (e) {
      setError(errorMessage(e, 'No se pudo cargar la oportunidad'));
    }
  }, [id]);

  useEffect(() => {
    load();
  }, [load]);

  if (!opp) return error ? <ErrorText>{error}</ErrorText> : <LoadingPage />;

  const editable = canEditOpportunity(user, opp.owner.id);
  const closed = CLOSED_STAGES.includes(opp.stage);
  // Reabrir una oportunidad cerrada es de gerencia (igual que la API).
  const canMoveStage = editable && (!closed || isManager(user));

  async function changeStage(stage: OpportunityStage, extra: { lostReason?: string; comment?: string } = {}) {
    try {
      await api(`/opportunities/${id}/stage`, { method: 'POST', body: JSON.stringify({ stage, ...extra }) });
      setError(null);
      setLosing(false);
      await load();
    } catch (e) {
      setError(errorMessage(e, 'No se pudo cambiar la etapa'));
    }
  }

  async function newQuote(body: { companyId: string; taxRate: SalesTaxRate }) {
    const q = await api<{ id: string }>('/quotes', { method: 'POST', body: JSON.stringify({ opportunityId: id, ...body }) });
    router.push(`/cotizaciones/${q.id}`);
  }

  function startEdit() {
    const o = opp!;
    setEditing({
      name: o.name,
      amount: o.amount ?? '',
      currency: o.currency ?? 'MXN',
      expectedCloseDate: o.expectedCloseDate?.slice(0, 10) ?? '',
      probability: o.probability === null ? '' : String(o.probability),
      primaryContactId: o.primaryContact?.id ?? '',
    });
  }

  async function save() {
    if (!editing) return;
    try {
      await api(`/opportunities/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          name: editing.name,
          amount: editing.amount ? Number(editing.amount) : null,
          currency: editing.amount ? editing.currency : null,
          expectedCloseDate: editing.expectedCloseDate || null,
          probability: editing.probability ? Number(editing.probability) : null,
          primaryContactId: editing.primaryContactId || null,
        }),
      });
      setEditing(null);
      setError(null);
      await load();
    } catch (e) {
      setError(errorMessage(e, 'No se pudo guardar la oportunidad'));
    }
  }

  const stages = PIPELINE_STAGES[opp.pipeline] as readonly OpportunityStage[];
  const openStages = stages.filter((s) => !CLOSED_STAGES.includes(s));
  const currentIndex = openStages.indexOf(opp.stage);

  return (
    <div className="space-y-4">
      <div>
        <Link href="/oportunidades" className="inline-flex items-center gap-1 text-sm text-slate-500 transition hover:text-brand">
          ← Oportunidades
        </Link>
        <div className="mt-1 flex flex-wrap items-center gap-3">
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">{opp.name}</h1>
          <StageBadge stage={opp.stage} />
        </div>
        <p className="text-sm text-slate-500">
          <span className="font-mono">{opp.folio}</span> ·{' '}
          <Link href={`/cuentas/${opp.account.id}`} className="link">
            {opp.account.name}
          </Link>{' '}
          · {PIPELINE_LABELS[opp.pipeline]} · Responsable: {opp.owner.name}
        </p>
      </div>

      <ErrorText>{error}</ErrorText>

      <Card title="Etapa">
        <ol className="flex flex-wrap gap-2">
          {openStages.map((s, i) => {
            const current = s === opp.stage;
            const done = !closed && i < currentIndex;
            return (
              <li key={s}>
                <button
                  disabled={!canMoveStage || current}
                  onClick={() => changeStage(s)}
                  className={`rounded-full border px-3 py-1 text-sm ${
                    current ? 'border-brand bg-brand text-white' : done ? 'border-sky-200 bg-sky-50 text-sky-800' : 'border-slate-300 bg-white'
                  } ${canMoveStage && !current ? 'hover:border-brand' : ''}`}
                >
                  {STAGE_LABELS[s]}
                </button>
              </li>
            );
          })}
        </ol>
        {canMoveStage && !closed && (
          <div className="mt-3 flex gap-2">
            <Button onClick={() => changeStage('GANADA')} className="bg-emerald-600 hover:bg-emerald-700">
              Marcar ganada
            </Button>
            <Button variant="secondary" onClick={() => setLosing(true)}>
              Marcar perdida
            </Button>
          </div>
        )}
        {closed && (
          <p className="mt-3 text-sm text-slate-600">
            Cerrada el {formatDate(opp.closedAt)}
            {opp.lostReason && ` · Motivo: ${opp.lostReason}`}
            {canMoveStage ? '. Elige una etapa para reabrirla.' : '.'}
          </p>
        )}
      </Card>

      <div className="grid gap-4 lg:grid-cols-3">
        <div className="space-y-4 lg:col-span-2">
          <Card
            title="Cotizaciones"
            actions={
              editable &&
              !closed && (
                <Button variant="ghost" onClick={() => setQuoting(true)}>
                  Nueva cotización
                </Button>
              )
            }
          >
            {opp.quotes.length ? (
              <ul className="divide-y divide-slate-100">
                {opp.quotes.map((q) => (
                  <li key={q.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
                    <Link href={`/cotizaciones/${q.id}`} className="font-mono link">
                      {q.folio} v{q.version.number}
                    </Link>
                    <div className="flex items-center gap-3">
                      <span className="text-slate-500">Margen {Number(q.version.marginPct).toFixed(1)}%</span>
                      <span>{formatMoney(q.version.total, q.version.currency)}</span>
                      <QuoteStatusBadge status={q.status} />
                    </div>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-slate-500">Sin cotizaciones.</p>
            )}
          </Card>
          <Activities
            basePath={`/opportunities/${id}`}
            activities={opp.activities}
            hasNextAction={!!opp.nextAction}
            active={!closed}
            editable={editable}
            onChanged={load}
            onError={setError}
          />
          <Card title="Historial de etapas">
            <ul className="space-y-2 text-sm">
              {opp.stageHistory.map((h) => (
                <li key={h.id}>
                  <span className="font-medium">
                    {h.fromStage ? `${STAGE_LABELS[h.fromStage]} → ` : ''}
                    {STAGE_LABELS[h.toStage]}
                  </span>
                  <span className="text-slate-500">
                    {' '}
                    · {h.user.name} · {formatDateTime(h.createdAt)}
                  </span>
                  {h.comment && <div className="text-slate-600">{h.comment}</div>}
                </li>
              ))}
            </ul>
          </Card>
        </div>

        <Card
          title="Datos"
          actions={
            editable &&
            !editing && (
              <Button variant="ghost" onClick={startEdit}>
                Editar
              </Button>
            )
          }
        >
          {editing ? (
            <div className="space-y-3">
              <Field label="Nombre *">
                <Input value={editing.name} onChange={(e) => setEditing({ ...editing, name: e.target.value })} />
              </Field>
              <Field label="Monto">
                <div className="flex gap-2">
                  <Input type="number" min={0} value={editing.amount} onChange={(e) => setEditing({ ...editing, amount: e.target.value })} />
                  <Select
                    value={editing.currency}
                    onChange={(e) => setEditing({ ...editing, currency: e.target.value })}
                    className="w-24"
                    aria-label="Moneda"
                  >
                    <option>MXN</option>
                    <option>USD</option>
                  </Select>
                </div>
              </Field>
              <Field label="Cierre estimado">
                <Input
                  type="date"
                  value={editing.expectedCloseDate}
                  onChange={(e) => setEditing({ ...editing, expectedCloseDate: e.target.value })}
                />
              </Field>
              <Field label="Probabilidad (%)" hint="Se ajusta sola al cambiar de etapa">
                <Input
                  type="number"
                  min={0}
                  max={100}
                  value={editing.probability}
                  onChange={(e) => setEditing({ ...editing, probability: e.target.value })}
                />
              </Field>
              <Field label="Contacto principal">
                <Select value={editing.primaryContactId} onChange={(e) => setEditing({ ...editing, primaryContactId: e.target.value })}>
                  <option value="">Sin contacto</option>
                  {opp.account.contacts.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </Select>
              </Field>
              <div className="flex justify-end gap-2">
                <Button variant="secondary" onClick={() => setEditing(null)}>
                  Cancelar
                </Button>
                <Button onClick={save} disabled={!editing.name.trim()}>
                  Guardar
                </Button>
              </div>
            </div>
          ) : (
            <dl className="space-y-2 text-sm">
              <Item label="Monto">{formatMoney(opp.amount, opp.currency)}</Item>
              <Item label="Probabilidad">{opp.probability === null ? '—' : `${opp.probability}%`}</Item>
              <Item label="Cierre estimado">{formatDay(opp.expectedCloseDate)}</Item>
              <Item label="Contacto principal">{opp.primaryContact?.name ?? '—'}</Item>
              {opp.sourceLeads.length > 0 && (
                <Item label="Lead de origen">
                  {opp.sourceLeads.map((l) => (
                    <Link key={l.id} href={`/leads/${l.id}`} className="mr-2 font-mono link">
                      {l.folio}
                    </Link>
                  ))}
                </Item>
              )}
            </dl>
          )}
        </Card>
      </div>

      {quoting && <NewQuoteModal opportunityId={id} onClose={() => setQuoting(false)} onCreate={newQuote} />}
      {losing && <LostModal onClose={() => setLosing(false)} onConfirm={(lostReason) => changeStage('PERDIDA', { lostReason })} />}
    </div>
  );
}

function Item({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <dt className="text-slate-500">{label}</dt>
      <dd>{children}</dd>
    </div>
  );
}

const TAX_RATE_LABELS: Record<SalesTaxRate, string> = { 16: 'Tasa general', 8: 'Región fronteriza' };

// Nueva cotización: se elige el IVA (8% o 16%). El de la empresa es el sugerido y, una vez
// creada la cotización, ya no se puede cambiar.
function NewQuoteModal({
  opportunityId,
  onClose,
  onCreate,
}: {
  opportunityId: string;
  onClose: () => void;
  onCreate: (body: { companyId: string; taxRate: SalesTaxRate }) => Promise<void>;
}) {
  const user = useSession();
  const pickCompany = canPickQuoteCompany(user);
  const [assigned, setAssigned] = useState<{ id: string; name: string } | null>(null);
  const [companies, setCompanies] = useState<Company[]>([]);
  const [companyId, setCompanyId] = useState('');
  const [taxRate, setTaxRate] = useState<SalesTaxRate | null>(null);
  // IVA de la empresa elegida: es el sugerido.
  const [suggested, setSuggested] = useState<SalesTaxRate | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api<{ company: { id: string; name: string }; taxRate: SalesTaxRate }>(`/quotes/new-defaults?opportunityId=${opportunityId}`)
      .then((d) => {
        setAssigned(d.company);
        setCompanyId(d.company.id);
        setTaxRate(d.taxRate);
        setSuggested(d.taxRate);
      })
      .catch((e) => setError(errorMessage(e, 'No se pudo preparar la cotización')));
    if (pickCompany) api<Company[]>('/companies').then((c) => setCompanies(c.filter((x) => x.active))).catch(() => setCompanies([]));
  }, [opportunityId, pickCompany]);

  // Al cambiar de empresa se sugiere su IVA; quien cotiza puede elegir el otro.
  function changeCompany(next: string) {
    setCompanyId(next);
    const c = companies.find((x) => x.id === next);
    if (!c) return;
    setTaxRate(Number(c.salesTaxRate) as SalesTaxRate);
    setSuggested(Number(c.salesTaxRate) as SalesTaxRate);
  }

  async function create() {
    if (!taxRate || !companyId) return;
    setBusy(true);
    try {
      await onCreate({ companyId, taxRate });
    } catch (e) {
      setError(errorMessage(e, 'No se pudo crear la cotización'));
      setBusy(false);
    }
  }

  return (
    <Modal title="Nueva cotización" description="Elige el IVA con que se calcula la cotización." onClose={onClose}>
      <div className="space-y-4">
        {pickCompany && companies.length > 0 ? (
          <Field label="Empresa que cotiza" hint="Puedes cambiarla después en el borrador; el IVA no cambia">
            <Select value={companyId} onChange={(e) => changeCompany(e.target.value)}>
              {assigned && !companies.some((c) => c.id === assigned.id) && <option value={assigned.id}>{assigned.name}</option>}
              {companies.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name} (IVA {Number(c.salesTaxRate)}%)
                </option>
              ))}
            </Select>
          </Field>
        ) : (
          assigned && (
            <Field label="Empresa que cotiza">
              <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-700">{assigned.name}</div>
            </Field>
          )
        )}
        <fieldset>
          <legend className="mb-1.5 text-sm font-medium text-slate-700">IVA de la cotización *</legend>
          <div className="grid grid-cols-2 gap-2" role="radiogroup">
            {SALES_TAX_RATES.map((r) => (
              <button
                key={r}
                type="button"
                role="radio"
                aria-checked={taxRate === r}
                onClick={() => setTaxRate(r)}
                className={`rounded-xl border px-3 py-2.5 text-left transition ${
                  taxRate === r ? 'border-brand bg-brand-50 ring-2 ring-brand/30' : 'border-slate-300 bg-white hover:border-slate-400'
                }`}
              >
                <div className="text-lg font-semibold text-slate-900">{r}%</div>
                <div className="text-xs text-slate-500">
                  {TAX_RATE_LABELS[r]}
                  {suggested === r && ' · el de la empresa'}
                </div>
              </button>
            ))}
          </div>
        </fieldset>
        <p className="rounded-md bg-amber-50 px-3 py-2 text-sm text-amber-800">
          Una vez creada la cotización el IVA ya no se puede modificar, tampoco en versiones nuevas.
        </p>
        <ErrorText>{error}</ErrorText>
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose}>
            Cancelar
          </Button>
          <Button onClick={create} disabled={busy || !taxRate || !companyId}>
            Crear cotización con IVA {taxRate ?? '—'}%
          </Button>
        </div>
      </div>
    </Modal>
  );
}

function LostModal({ onClose, onConfirm }: { onClose: () => void; onConfirm: (reason: string) => void }) {
  const [reason, setReason] = useState('');
  return (
    <Modal title="Marcar como perdida" onClose={onClose}>
      <div className="space-y-3">
        <Field label="Motivo de la pérdida *">
          <Textarea value={reason} onChange={(e) => setReason(e.target.value)} autoFocus />
        </Field>
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose}>
            Cancelar
          </Button>
          <Button variant="danger" onClick={() => onConfirm(reason)} disabled={!reason.trim()}>
            Marcar perdida
          </Button>
        </div>
      </div>
    </Modal>
  );
}
