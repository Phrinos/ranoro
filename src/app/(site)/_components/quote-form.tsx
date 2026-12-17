'use client';

// «Cotiza con fotos» (D18, Corte 11): la única isla del formulario. Sin `cn`, lucide ni react-hook-form para no cargar
// el sitio: estado mínimo, mensajes por campo y la validación que manda es la del servidor (submitQuoteRequest).
import { useEffect, useId, useRef, useState, useSyncExternalStore, type FormEvent } from 'react';
import Link from 'next/link';
import { submitQuoteRequest } from '../cotiza/actions';
import { PhotoCompressionError, compressQuotePhoto } from '@/lib/quote-requests/compress';
import {
  OTHER_PANEL_ID,
  PRIVACY_NOTICE_PATH,
  QUOTE_FORM_FIELDS as F,
  QUOTE_LIMITS,
  QUOTE_PANELS,
  type QuoteFieldErrors,
  type QuoteFieldName,
} from '@/lib/quote-requests/shared';

interface PreparedPhoto {
  key: string;
  blob: Blob;
  contentType: string;
  previewUrl: string;
}

const INPUT =
  'block w-full rounded-lg border border-input bg-card px-3.5 py-2.5 text-base text-foreground placeholder:text-subtle-foreground ' +
  'focus-visible:border-ring focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ring ' +
  'aria-[invalid=true]:border-destructive min-h-touch';
const LABEL = 'mb-1.5 block text-sm font-bold';
const HINT = 'mt-1.5 text-sm text-muted-foreground';
const ERROR = 'mt-1.5 text-sm font-semibold text-destructive';

/** Orden en que se enfoca el primer campo con error. */
const FIELD_ORDER: QuoteFieldName[] = ['name', 'phone', 'email', 'make', 'model', 'year', 'color', 'panels', 'otherPanel', 'description', 'photos', 'consent'];

/** Llave idempotente por envío (se conserva si el intento falla por red para no duplicar al reintentar). */
function newQuoteRequestId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  const bytes = new Uint8Array(16);
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i += 1) bytes[i] = Math.floor(Math.random() * 256);
  }
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

function clientErrors(form: HTMLFormElement, photos: number): QuoteFieldErrors {
  const data = new FormData(form);
  const text = (k: string) => String(data.get(k) ?? '').trim();
  const errors: QuoteFieldErrors = {};
  if (text(F.name).length < 2) errors.name = 'Escribe tu nombre.';
  const phone = text(F.phone);
  const email = text(F.email);
  if (!phone && !email) errors.phone = 'Déjanos un teléfono o un correo para mandarte tu cotización.';
  else if (phone && phone.replace(/\D/g, '').length < 10) errors.phone = 'Escribe un teléfono de 10 dígitos.';
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) errors.email = 'Revisa tu correo.';
  if (!text(F.make)) errors.make = 'Escribe la marca.';
  if (!text(F.model)) errors.model = 'Escribe el modelo.';
  const panels = data.getAll(F.panels);
  if (panels.length === 0) errors.panels = 'Marca al menos una pieza dañada.';
  if (panels.includes(OTHER_PANEL_ID) && !text(F.otherPanel)) errors.otherPanel = 'Escribe cuál es la otra pieza.';
  if (photos < QUOTE_LIMITS.minPhotos) errors.photos = 'Agrega al menos una foto del daño.';
  if (!data.get(F.consent)) errors.consent = 'Para enviar tu solicitud acepta el aviso de privacidad.';
  return errors;
}

const EMPTY_SUBSCRIBE = () => () => {};
const CLIENT_READY = () => true;
const SERVER_READY = () => false;

export function QuoteForm({ hoursText }: { hoursText: string }) {
  const uid = useId();
  const id = (name: string) => `${uid}-${name}`;
  const formRef = useRef<HTMLFormElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const doneRef = useRef<HTMLHeadingElement>(null);
  const summaryRef = useRef<HTMLDivElement>(null);
  const startedAt = useRef<number>(0);
  // El estado de React no cambia hasta el siguiente render: dos clics seguidos verían 'idle' y mandarían dos solicitudes.
  const inFlight = useRef(false);
  // Se reutiliza al reintentar tras un corte de red para que el servidor reconozca si ya guardó la solicitud.
  const requestIdRef = useRef('');

  const [photos, setPhotos] = useState<PreparedPhoto[]>([]);
  const [processing, setProcessing] = useState(0);
  const [photoNotice, setPhotoNotice] = useState<string | null>(null);
  const [otherChecked, setOtherChecked] = useState(false);
  const [errors, setErrors] = useState<QuoteFieldErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [state, setState] = useState<'idle' | 'sending' | 'sent'>('idle');
  // Antes de hidratar, el navegador mandaría el formulario solo (y por GET, con los datos en la URL): sin botón activo
  // no hay envío nativo.
  const ready = useSyncExternalStore(EMPTY_SUBSCRIBE, CLIENT_READY, SERVER_READY);

  useEffect(() => {
    startedAt.current = performance.now();
  }, []);

  // Las vistas previas son URLs de objeto: se sueltan al quitar la foto o al salir.
  const photosRef = useRef(photos);
  useEffect(() => {
    photosRef.current = photos;
  }, [photos]);
  useEffect(() => () => photosRef.current.forEach((p) => URL.revokeObjectURL(p.previewUrl)), []);

  useEffect(() => {
    if (state === 'sent') doneRef.current?.focus();
  }, [state]);

  const room = QUOTE_LIMITS.maxPhotos - photos.length - processing;

  async function addFiles(list: FileList | null) {
    const files = Array.from(list ?? []);
    if (fileRef.current) fileRef.current.value = '';
    if (files.length === 0) return;
    const batch = files.slice(0, Math.max(0, room));
    setPhotoNotice(files.length > batch.length ? `Solo caben ${QUOTE_LIMITS.maxPhotos} fotos; agregamos las primeras.` : null);
    // Se quita la llave (no se deja en undefined): con ella el aviso general se quedaba aunque no quedara ningún error.
    if (errors.photos) {
      const rest = { ...errors };
      delete rest.photos;
      setErrors(rest);
      if (!Object.values(rest).some(Boolean)) setFormError(null);
    }
    setProcessing((n) => n + batch.length);
    const failures: string[] = [];
    for (const file of batch) {
      try {
        const { blob, contentType } = await compressQuotePhoto(file);
        const prepared: PreparedPhoto = {
          key: `${Date.now()}-${Math.random().toString(36).slice(2)}`,
          blob,
          contentType,
          previewUrl: URL.createObjectURL(blob),
        };
        setPhotos((prev) => [...prev, prepared]);
      } catch (e) {
        failures.push(e instanceof PhotoCompressionError ? e.message : 'No pudimos abrir una de las fotos. Prueba con otra.');
      } finally {
        setProcessing((n) => n - 1);
      }
    }
    if (failures.length) setPhotoNotice(failures[0]);
  }

  function removePhoto(key: string) {
    setPhotos((prev) => {
      const gone = prev.find((p) => p.key === key);
      if (gone) URL.revokeObjectURL(gone.previewUrl);
      return prev.filter((p) => p.key !== key);
    });
  }

  // Al corregir un campo se quita su error (teléfono y correo van juntos: basta uno de los dos).
  function onFieldChange(event: FormEvent<HTMLFormElement>) {
    const target = event.target;
    if (!(target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement)) return;
    const keys = target.name === F.phone || target.name === F.email ? (['phone', 'email'] as const) : FIELD_ORDER.filter((k) => F[k] === target.name);
    if (!keys.some((k) => errors[k])) return;
    const next = { ...errors };
    keys.forEach((k) => delete next[k]);
    setErrors(next);
    if (!Object.values(next).some(Boolean)) setFormError(null);
  }

  function showErrors(next: QuoteFieldErrors, message: string) {
    setErrors(next);
    setFormError(message);
    const first = FIELD_ORDER.find((name) => next[name]);
    requestAnimationFrame(() => {
      const target =
        first === 'panels'
          ? formRef.current?.querySelector<HTMLElement>(`input[name="${F.panels}"]`)
          : first === 'photos'
            ? fileRef.current
            : first
              ? formRef.current?.querySelector<HTMLElement>(`[name="${F[first]}"]`)
              : null;
      (target ?? summaryRef.current)?.focus();
    });
  }

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    if (inFlight.current || state === 'sending' || processing > 0) return;
    const local = clientErrors(form, photos.length);
    if (Object.keys(local).length) {
      showErrors(local, 'Revisa los campos marcados.');
      return;
    }

    if (!requestIdRef.current) requestIdRef.current = newQuoteRequestId();
    const data = new FormData(form);
    data.delete(F.photos);
    photos.forEach((p, i) => data.append(F.photos, p.blob, `foto-${i + 1}.${p.contentType === 'image/webp' ? 'webp' : 'jpg'}`));
    data.set(F.elapsedMs, String(Math.round(performance.now() - startedAt.current)));
    data.set(F.requestId, requestIdRef.current);

    inFlight.current = true;
    setState('sending');
    setFormError(null);
    try {
      const result = await submitQuoteRequest(data);
      if (result.ok) {
        requestIdRef.current = '';
        photos.forEach((p) => URL.revokeObjectURL(p.previewUrl));
        setPhotos([]);
        setState('sent');
        return;
      }
      inFlight.current = false;
      setState('idle');
      showErrors(result.fieldErrors ?? {}, result.error);
    } catch {
      inFlight.current = false;
      setState('idle');
      showErrors({}, 'No pudimos enviar tu solicitud. Revisa tu conexión e inténtalo de nuevo.');
    }
  }

  if (state === 'sent') {
    return (
      <div role="status" className="py-4">
        <h3 ref={doneRef} tabIndex={-1} className="text-2xl font-bold focus:outline-none">
          Recibimos tu solicitud.
        </h3>
        <p className="mt-4 text-base leading-relaxed text-muted-foreground">
          Revisamos tus fotos y te contactamos para darte tu cotización por pieza. {`Atendemos ${hoursText.charAt(0).toLowerCase()}${hoursText.slice(1)}.`}
        </p>
      </div>
    );
  }

  const describedBy = (name: QuoteFieldName, hintId?: string) =>
    [hintId ? id(hintId) : null, errors[name] ? id(`${name}-error`) : null].filter(Boolean).join(' ') || undefined;
  const fieldError = (name: QuoteFieldName) =>
    errors[name] ? (
      <p id={id(`${name}-error`)} className={ERROR}>
        {errors[name]}
      </p>
    ) : null;
  const sending = state === 'sending';

  return (
    <form ref={formRef} method="post" onSubmit={onSubmit} onChange={onFieldChange} noValidate aria-describedby={formError ? id('summary') : undefined}>
      <div ref={summaryRef} id={id('summary')} tabIndex={-1} role="alert" className="focus:outline-none">
        {formError ? (
          <p className="mb-6 border-l-4 border-destructive bg-destructive-soft px-4 py-3 text-sm font-semibold text-destructive">
            {formError}
          </p>
        ) : null}
      </div>

      {/* Trampa para bots: fuera de la vista, del lector de pantalla y del tabulador, y sin nada que el autocompletado o
          un gestor de contraseñas reconozca (nombre, id y etiqueta sin significado; atributos de exclusión de 1Password,
          LastPass, Bitwarden y Dashlane). */}
      <div aria-hidden="true" className="absolute -left-[9999px] h-px w-px overflow-hidden">
        <label htmlFor={id('x7')}>No llenes este campo</label>
        <input
          id={id('x7')}
          name={F.honeypot}
          type="text"
          tabIndex={-1}
          autoComplete="off"
          defaultValue=""
          data-1p-ignore="true"
          data-lpignore="true"
          data-bwignore="true"
          data-form-type="other"
        />
      </div>

      <fieldset className="space-y-5" disabled={sending}>
        <legend className="text-xl font-bold">Tus datos</legend>
        <div>
          <label htmlFor={id('name')} className={LABEL}>
            Nombre
          </label>
          <input
            id={id('name')}
            name={F.name}
            type="text"
            autoComplete="name"
            maxLength={QUOTE_LIMITS.nameMax}
            required
            aria-required="true"
            aria-invalid={Boolean(errors.name)}
            aria-describedby={describedBy('name')}
            className={INPUT}
          />
          {fieldError('name')}
        </div>
        <div className="grid gap-5 sm:grid-cols-2">
          <div>
            <label htmlFor={id('phone')} className={LABEL}>
              Teléfono o WhatsApp
            </label>
            <input
              id={id('phone')}
              name={F.phone}
              type="tel"
              inputMode="tel"
              autoComplete="tel"
              maxLength={QUOTE_LIMITS.phoneMax}
              aria-invalid={Boolean(errors.phone)}
              aria-describedby={describedBy('phone', 'contact-hint')}
              className={INPUT}
            />
            {fieldError('phone')}
          </div>
          <div>
            <label htmlFor={id('email')} className={LABEL}>
              Correo
            </label>
            <input
              id={id('email')}
              name={F.email}
              type="email"
              autoComplete="email"
              maxLength={QUOTE_LIMITS.emailMax}
              aria-invalid={Boolean(errors.email)}
              aria-describedby={describedBy('email', 'contact-hint')}
              className={INPUT}
            />
            {fieldError('email')}
          </div>
        </div>
        <p id={id('contact-hint')} className={`${HINT} -mt-2`}>
          Déjanos al menos uno de los dos para mandarte tu cotización.
        </p>
      </fieldset>

      <fieldset className="mt-9 space-y-5" disabled={sending}>
        <legend className="text-xl font-bold">Tu vehículo</legend>
        <div className="grid gap-5 sm:grid-cols-2">
          {(
            [
              { name: 'make', label: 'Marca', required: true, autoComplete: 'off' },
              { name: 'model', label: 'Modelo', required: true, autoComplete: 'off' },
            ] as const
          ).map((f) => (
            <div key={f.name}>
              <label htmlFor={id(f.name)} className={LABEL}>
                {f.label}
              </label>
              <input
                id={id(f.name)}
                name={F[f.name]}
                type="text"
                maxLength={QUOTE_LIMITS.vehicleFieldMax}
                required
                aria-required="true"
                autoComplete={f.autoComplete}
                aria-invalid={Boolean(errors[f.name])}
                aria-describedby={describedBy(f.name)}
                className={INPUT}
              />
              {fieldError(f.name)}
            </div>
          ))}
          <div>
            <label htmlFor={id('year')} className={LABEL}>
              Año <span className="font-normal text-muted-foreground">(opcional)</span>
            </label>
            <input
              id={id('year')}
              name={F.year}
              type="text"
              inputMode="numeric"
              maxLength={4}
              aria-invalid={Boolean(errors.year)}
              aria-describedby={describedBy('year')}
              className={INPUT}
            />
            {fieldError('year')}
          </div>
          <div>
            <label htmlFor={id('color')} className={LABEL}>
              Color <span className="font-normal text-muted-foreground">(opcional)</span>
            </label>
            <input
              id={id('color')}
              name={F.color}
              type="text"
              maxLength={QUOTE_LIMITS.vehicleFieldMax}
              aria-invalid={Boolean(errors.color)}
              aria-describedby={describedBy('color')}
              className={INPUT}
            />
            {fieldError('color')}
          </div>
        </div>
      </fieldset>

      <fieldset
        className="mt-9"
        disabled={sending}
        aria-describedby={errors.panels ? id('panels-error') : undefined}
      >
        <legend className="text-xl font-bold">Piezas dañadas</legend>
        <p className={HINT}>Marca todas las que necesitan reparación y pintura.</p>
        <div className="mt-4 grid gap-x-5 gap-y-1 sm:grid-cols-2">
          {QUOTE_PANELS.map((panel) => (
            <label key={panel.id} className="flex min-h-touch cursor-pointer items-center gap-3 text-base">
              <input
                type="checkbox"
                name={F.panels}
                value={panel.id}
                onChange={panel.id === OTHER_PANEL_ID ? (e) => setOtherChecked(e.currentTarget.checked) : undefined}
                className="h-5 w-5 shrink-0 accent-primary"
              />
              {panel.label}
            </label>
          ))}
        </div>
        {fieldError('panels')}
        {otherChecked ? (
          <div className="mt-4">
            <label htmlFor={id('otherPanel')} className={LABEL}>
              ¿Cuál es la otra pieza?
            </label>
            <input
              id={id('otherPanel')}
              name={F.otherPanel}
              type="text"
              maxLength={QUOTE_LIMITS.otherPanelMax}
              aria-invalid={Boolean(errors.otherPanel)}
              aria-describedby={describedBy('otherPanel')}
              className={INPUT}
            />
            {fieldError('otherPanel')}
          </div>
        ) : null}
        <div className="mt-6">
          <label htmlFor={id('description')} className={LABEL}>
            Cuéntanos del daño <span className="font-normal text-muted-foreground">(opcional)</span>
          </label>
          <textarea
            id={id('description')}
            name={F.description}
            rows={3}
            maxLength={QUOTE_LIMITS.descriptionMax}
            aria-invalid={Boolean(errors.description)}
            aria-describedby={describedBy('description')}
            className={`${INPUT} resize-y`}
          />
          {fieldError('description')}
        </div>
      </fieldset>

      <fieldset className="mt-9" disabled={sending}>
        <legend className="text-xl font-bold">Fotos del daño</legend>
        <p id={id('photos-hint')} className={HINT}>
          De {QUOTE_LIMITS.minPhotos} a {QUOTE_LIMITS.maxPhotos} fotos: de lejos, para ver la pieza completa, y de cerca.
        </p>
        <div className="mt-4">
          <input
            ref={fileRef}
            id={id('photos')}
            type="file"
            accept="image/*"
            multiple
            className="peer sr-only"
            disabled={room <= 0 || sending}
            aria-invalid={Boolean(errors.photos)}
            aria-describedby={describedBy('photos', 'photos-hint')}
            onChange={(e) => void addFiles(e.currentTarget.files)}
          />
          <label
            htmlFor={id('photos')}
            aria-disabled={room <= 0 || sending}
            className="inline-flex min-h-touch cursor-pointer items-center gap-2 rounded-full border border-border-strong bg-card px-5 py-3 font-bold transition-colors hover:bg-accent peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-ring aria-disabled:cursor-not-allowed aria-disabled:opacity-60"
          >
            <svg aria-hidden="true" viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2">
              <path d="M4 7h3l2-3h6l2 3h3v13H4z" />
              <circle cx="12" cy="13" r="4" />
            </svg>
            Agregar fotos
          </label>
          <p className="mt-2 text-sm text-muted-foreground" aria-live="polite">
            {processing > 0
              ? `Preparando ${processing === 1 ? 'una foto' : `${processing} fotos`}…`
              : `${photos.length} de ${QUOTE_LIMITS.maxPhotos} fotos`}
          </p>
          {photoNotice ? <p className="mt-1 text-sm font-semibold text-foreground">{photoNotice}</p> : null}
          {fieldError('photos')}
        </div>
        {photos.length > 0 ? (
          <ul className="mt-4 grid grid-cols-3 gap-2 sm:grid-cols-6" aria-label="Fotos agregadas">
            {photos.map((photo, index) => (
              <li key={photo.key} className="relative aspect-square overflow-hidden rounded-xl border border-border bg-muted">
                <img src={photo.previewUrl} alt={`Foto ${index + 1}`} className="h-full w-full object-cover" />
                <button
                  type="button"
                  onClick={() => removePhoto(photo.key)}
                  className="absolute right-1 top-1 flex h-8 w-8 items-center justify-center rounded-full bg-foreground/90 text-background hover:bg-foreground"
                  aria-label={`Quitar la foto ${index + 1}`}
                >
                  <svg aria-hidden="true" viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2.5">
                    <path d="M6 6l12 12M18 6L6 18" />
                  </svg>
                </button>
              </li>
            ))}
          </ul>
        ) : null}
      </fieldset>

      <div className="mt-9">
        <label className="flex cursor-pointer items-start gap-3 text-base">
          <input
            type="checkbox"
            name={F.consent}
            required
            aria-required="true"
            aria-invalid={Boolean(errors.consent)}
            aria-describedby={describedBy('consent')}
            disabled={sending}
            className="mt-0.5 h-5 w-5 shrink-0 accent-primary"
          />
          <span>
            Leí y acepto el{' '}
            <Link href={PRIVACY_NOTICE_PATH} className="font-semibold underline underline-offset-4" target="_blank">
              aviso de privacidad
              <span className="sr-only"> (se abre en otra pestaña)</span>
            </Link>
            .
          </span>
        </label>
        {fieldError('consent')}
      </div>

      <button
        type="submit"
        disabled={!ready || sending || processing > 0}
        className="mt-8 inline-flex min-h-touch w-full items-center justify-center gap-2 rounded-full bg-primary px-8 py-3.5 text-base font-bold text-primary-foreground shadow-md transition-all hover:bg-primary/90 hover:shadow-lg disabled:cursor-not-allowed disabled:opacity-70 sm:w-auto"
      >
        {sending ? 'Enviando…' : 'Enviar solicitud'}
      </button>
    </form>
  );
}
