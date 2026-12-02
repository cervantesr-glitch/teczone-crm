'use client';

import { ROLE_LABELS, SIGNATURE_MAX_BYTES, SIGNATURE_TYPES, signatureTitle } from '@teczone/shared';
import { ImagePlus, PenLine, Trash2 } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { Button, Card, ErrorText, LoadingPage, PageHeader } from '@/components/ui';
import { api, ApiError } from '@/lib/api';
import type { Role } from '@teczone/shared';

const errorMessage = (e: unknown, fallback: string) =>
  e instanceof ApiError ? e.errors?.map((x) => x.message).join('. ') || e.message : fallback;

interface Profile {
  id: string;
  name: string;
  jobTitle: string | null;
  email: string;
  roles: Role[];
  hasSignature: boolean;
  updatedAt: string;
}

// Perfil del usuario: firma que se imprime al pie de sus cotizaciones.
export default function ProfilePage() {
  const [profile, setProfile] = useState<Profile | null>(null);
  const [pending, setPending] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      setProfile(await api<Profile>('/profile'));
    } catch (e) {
      setError(errorMessage(e, 'No se pudo cargar tu perfil'));
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  if (!profile) return error ? <ErrorText>{error}</ErrorText> : <LoadingPage />;

  function pick(file: File | undefined) {
    setSaved(false);
    if (!file) return;
    if (!(SIGNATURE_TYPES as readonly string[]).includes(file.type)) return setError('La firma debe ser una imagen PNG o JPG');
    if (file.size > SIGNATURE_MAX_BYTES) return setError('La firma debe pesar menos de 500 KB');
    const reader = new FileReader();
    reader.onload = () => {
      setPending(String(reader.result));
      setError(null);
    };
    reader.readAsDataURL(file);
  }

  async function save() {
    if (!pending) return;
    setBusy(true);
    try {
      setProfile(await api<Profile>('/profile/signature', { method: 'PUT', body: JSON.stringify({ dataUrl: pending }) }));
      setPending(null);
      setError(null);
      setSaved(true);
    } catch (e) {
      setError(errorMessage(e, 'No se pudo guardar la firma'));
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    setBusy(true);
    try {
      await api('/profile/signature', { method: 'DELETE' });
      setPending(null);
      setSaved(false);
      await load();
    } catch (e) {
      setError(errorMessage(e, 'No se pudo quitar la firma'));
    } finally {
      setBusy(false);
    }
  }

  const preview = pending ?? (profile.hasSignature ? `/api/profile/signature?v=${encodeURIComponent(profile.updatedAt)}` : null);

  return (
    <div className="space-y-4">
      <PageHeader title="Mi perfil" description={`${profile.email} · ${profile.roles.map((r) => ROLE_LABELS[r]).join(', ')}`} />

      <Card title="Firma para cotizaciones">
        <p className="mb-4 text-sm text-slate-500">
          Tu firma aparece al pie de tus cotizaciones, en pantalla y en el PDF, junto con tu nombre y tu puesto (el puesto lo asigna el administrador en Usuarios). Usa una imagen PNG o JPG de
          hasta 500 KB, de preferencia con fondo blanco o transparente.
        </p>
        <div className="flex flex-col gap-6 sm:flex-row sm:items-center">
          <div className="flex flex-col items-center rounded-xl border border-slate-200 bg-white px-6 py-4 text-center">
            <div className="text-xs text-slate-500">Atentamente</div>
            <div className="flex h-20 w-64 items-end justify-center">
              {preview ? (
                <img src={preview} alt="Tu firma" className="max-h-20 max-w-64 object-contain" />
              ) : (
                <span className="flex items-center gap-1.5 pb-2 text-sm text-slate-400">
                  <PenLine className="size-4" aria-hidden /> Sin firma
                </span>
              )}
            </div>
            <div className="w-64 border-t border-slate-400 pt-1 text-sm font-semibold">{profile.name}</div>
            <div className="text-xs text-slate-500">{signatureTitle(profile.jobTitle)}</div>
          </div>
          <div className="space-y-2 text-sm">
            <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-medium text-slate-700 hover:bg-slate-50">
              <ImagePlus className="size-4" aria-hidden />
              {profile.hasSignature || pending ? 'Elegir otra imagen' : 'Subir firma'}
              <input type="file" accept="image/png,image/jpeg" className="sr-only" onChange={(e) => pick(e.target.files?.[0])} />
            </label>
            <div className="flex flex-wrap items-center gap-2">
              {pending && (
                <>
                  <Button onClick={save} disabled={busy}>
                    Guardar firma
                  </Button>
                  <Button variant="secondary" onClick={() => setPending(null)} disabled={busy}>
                    Descartar
                  </Button>
                </>
              )}
              {!pending && profile.hasSignature && (
                <Button variant="ghost" className="!text-red-600 hover:!bg-red-50" onClick={remove} disabled={busy}>
                  <Trash2 className="size-4" /> Quitar firma
                </Button>
              )}
              {saved && <span className="text-emerald-700">Firma guardada</span>}
            </div>
          </div>
        </div>
        <div className="mt-3">
          <ErrorText>{error}</ErrorText>
        </div>
      </Card>
    </div>
  );
}
