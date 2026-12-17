// «Cotiza con fotos» (Corte 11) a nivel de la Server Action pública: el orden de los cortes (trampa, intentos, campos,
// fotos, cuota) y que la cuota se devuelva si no se guardó nada. Firestore y Storage van simulados: la cuota real y el
// guardado se prueban contra los emuladores en tests/emulator/quote-requests.test.ts. También los topes de D18 sobre
// las fotos (6 por envío y 850,000 bytes por foto) con prepareQuotePhotos real.
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  forwardedFor: null as string | null,
  exists: vi.fn(),
  reserve: vi.fn(),
  create: vi.fn(),
  release: vi.fn(),
}));

vi.mock('server-only', () => ({}));
vi.mock('next/headers', () => ({
  headers: async () => new Headers(mocks.forwardedFor === null ? {} : { 'x-forwarded-for': mocks.forwardedFor }),
}));
vi.mock('@/lib/firebaseAdmin', () => ({ getAdminDb: () => ({ fake: 'db' }), getAdminBucket: () => ({ fake: 'bucket' }) }));
vi.mock('@/lib/server/quote-requests', async (importActual) => {
  const actual = await importActual<typeof import('@/lib/server/quote-requests')>();
  return {
    ...actual,
    quoteRequestExists: mocks.exists,
    reserveQuoteQuota: mocks.reserve,
    createQuoteRequest: mocks.create,
    releaseQuoteQuota: mocks.release,
  };
});

import { submitQuoteRequest } from '@/app/(site)/cotiza/actions';
import { prepareQuotePhotos, quoteRequestDocId } from '@/lib/server/quote-requests';
import { QUOTE_FORM_FIELDS, QUOTE_LIMITS, normalizeQuoteRequestId } from '@/lib/quote-requests/shared';

const WEBP_HEADER = [0x52, 0x49, 0x46, 0x46, 0x20, 0, 0, 0, 0x57, 0x45, 0x42, 0x50, 0x56, 0x50, 0x38, 0x4c];
/** Foto WebP (por sus bytes) del tamaño exacto pedido. */
function webp(size: number, seed = 1): Blob {
  const bytes = new Uint8Array(size);
  bytes.set(WEBP_HEADER);
  bytes[WEBP_HEADER.length] = seed;
  return new Blob([bytes], { type: 'image/webp' });
}

function quoteForm(overrides: Record<string, string | Blob[]> = {}): FormData {
  const base: Record<string, string | string[] | Blob[]> = {
    [QUOTE_FORM_FIELDS.name]: 'Ana López',
    [QUOTE_FORM_FIELDS.phone]: '6181234567',
    [QUOTE_FORM_FIELDS.make]: 'Nissan',
    [QUOTE_FORM_FIELDS.model]: 'Versa',
    [QUOTE_FORM_FIELDS.year]: '2018',
    [QUOTE_FORM_FIELDS.panels]: ['front_bumper'],
    [QUOTE_FORM_FIELDS.consent]: 'on',
    [QUOTE_FORM_FIELDS.elapsedMs]: '9000',
    [QUOTE_FORM_FIELDS.honeypot]: '',
    [QUOTE_FORM_FIELDS.photos]: [webp(64, 1), webp(64, 2)],
  };
  const fd = new FormData();
  for (const [k, v] of Object.entries({ ...base, ...overrides })) {
    for (const value of Array.isArray(v) ? v : [v]) {
      if (value instanceof Blob) fd.append(k, value, `${k}.webp`);
      else fd.append(k, value);
    }
  }
  return fd;
}

// El limitador de intentos es del módulo y vive entre pruebas: cada una usa su propia IP de cliente.
let ipSeq = 10;
function nextClient(): string {
  const ip = `203.0.113.${ipSeq++}`;
  mocks.forwardedFor = `198.51.100.66, ${ip}, 34.36.0.1`;
  return ip;
}

beforeEach(() => {
  mocks.exists.mockReset().mockResolvedValue(false);
  mocks.reserve.mockReset().mockResolvedValue('ok');
  mocks.create.mockReset().mockResolvedValue({ id: 'req-nueva', alreadyCreated: false });
  mocks.release.mockReset().mockResolvedValue(undefined);
  vi.spyOn(console, 'info').mockImplementation(() => {});
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

describe('submitQuoteRequest: cortes antes de guardar', () => {
  it('con la cuota por IP agotada no guarda y lo dice', async () => {
    nextClient();
    mocks.reserve.mockResolvedValue('ip');
    const r = await submitQuoteRequest(quoteForm());
    expect(r).toEqual({ ok: false, error: expect.stringMatching(/varias solicitudes desde tu conexión/) });
    expect(mocks.create).not.toHaveBeenCalled();
  });

  it('con el tope global del día alcanzado no guarda y lo dice', async () => {
    nextClient();
    mocks.reserve.mockResolvedValue('global');
    const r = await submitQuoteRequest(quoteForm());
    expect(r).toEqual({ ok: false, error: expect.stringMatching(/muchas solicitudes/) });
    expect(mocks.create).not.toHaveBeenCalled();
  });

  it('con cupo guarda una vez, con la IP del cliente (penúltima de X-Forwarded-For) y la misma hora', async () => {
    const ip = nextClient();
    const r = await submitQuoteRequest(quoteForm());
    expect(r).toEqual({ ok: true });
    expect(mocks.reserve).toHaveBeenCalledTimes(1);
    const [db, reservedIp, now] = mocks.reserve.mock.calls[0];
    expect(reservedIp).toBe(ip);
    expect(mocks.create).toHaveBeenCalledTimes(1);
    const [createDb, bucket, input] = mocks.create.mock.calls[0];
    expect(createDb).toBe(db);
    expect(bucket).toEqual({ fake: 'bucket' });
    expect(input.now).toBe(now);
    expect(input.photos).toHaveLength(2);
    expect(input.fields.customerName).toBe('Ana López');
    expect(mocks.release).not.toHaveBeenCalled();
  });

  it('si el guardado falla devuelve el cupo reservado (misma IP y mismo día) y contesta genérico', async () => {
    const ip = nextClient();
    mocks.create.mockRejectedValue(new Error('storage caído'));
    const r = await submitQuoteRequest(quoteForm());
    expect(r).toEqual({ ok: false, error: expect.stringMatching(/No pudimos enviar tu solicitud/) });
    expect(mocks.release).toHaveBeenCalledTimes(1);
    const [, reservedIp, reservedAt] = mocks.reserve.mock.calls[0];
    expect(mocks.release.mock.calls[0][1]).toBe(ip);
    expect(reservedIp).toBe(ip);
    expect(mocks.release.mock.calls[0][2]).toBe(reservedAt);
  });

  it('la trampa llena o un envío instantáneo fingen éxito sin reservar cupo ni guardar', async () => {
    nextClient();
    expect(await submitQuoteRequest(quoteForm({ [QUOTE_FORM_FIELDS.honeypot]: 'http://spam.example' }))).toEqual({ ok: true });
    expect(await submitQuoteRequest(quoteForm({ [QUOTE_FORM_FIELDS.elapsedMs]: '300' }))).toEqual({ ok: true });
    expect(mocks.reserve).not.toHaveBeenCalled();
    expect(mocks.create).not.toHaveBeenCalled();
  });

  it('el noveno intento en diez minutos desde la misma conexión se corta antes de leer nada', async () => {
    nextClient();
    const invalid = () => quoteForm({ [QUOTE_FORM_FIELDS.name]: '' });
    for (let i = 0; i < 8; i++) expect((await submitQuoteRequest(invalid())).ok).toBe(false);
    const r = await submitQuoteRequest(quoteForm());
    expect(r).toEqual({ ok: false, error: expect.stringMatching(/demasiados intentos/) });
    expect(mocks.reserve).not.toHaveBeenCalled();
  });

  it('siete fotos no llegan a la cuota: el aviso va al campo de fotos', async () => {
    nextClient();
    const photos = Array.from({ length: 7 }, (_, i) => webp(64, i));
    const r = await submitQuoteRequest(quoteForm({ [QUOTE_FORM_FIELDS.photos]: photos }));
    expect(r).toMatchObject({ ok: false, fieldErrors: { photos: expect.stringMatching(/hasta 6 fotos/) } });
    expect(mocks.reserve).not.toHaveBeenCalled();
  });

  it('C19-COTIZA-REQID: un reintento con requestId ya guardado devuelve ok sin reservar cupo ni crear otra solicitud', async () => {
    nextClient();
    const requestId = '550e8400-e29b-41d4-a716-446655440000';
    mocks.exists.mockResolvedValue(true);
    const r = await submitQuoteRequest(quoteForm({ [QUOTE_FORM_FIELDS.requestId]: requestId }));
    expect(r).toEqual({ ok: true });
    expect(mocks.exists).toHaveBeenCalledWith({ fake: 'db' }, requestId);
    expect(mocks.reserve).not.toHaveBeenCalled();
    expect(mocks.create).not.toHaveBeenCalled();
  });

  it('C19-COTIZA-REQID: si dos envíos concurrentes chocan en create (alreadyCreated), devuelve el cupo y responde ok', async () => {
    const ip = nextClient();
    const requestId = '550e8400-e29b-41d4-a716-446655440001';
    mocks.create.mockResolvedValue({ id: quoteRequestDocId(requestId), alreadyCreated: true });
    const r = await submitQuoteRequest(quoteForm({ [QUOTE_FORM_FIELDS.requestId]: requestId }));
    expect(r).toEqual({ ok: true });
    expect(mocks.create).toHaveBeenCalledWith(
      { fake: 'db' },
      { fake: 'bucket' },
      expect.objectContaining({ requestId }),
    );
    expect(mocks.release).toHaveBeenCalledTimes(1);
    expect(mocks.release.mock.calls[0][1]).toBe(ip);
  });

  it('C19-COTIZA-REQID: normalizeQuoteRequestId y quoteRequestDocId validan entropía y determinismo', () => {
    expect(normalizeQuoteRequestId('corto')).toBeNull();
    expect(normalizeQuoteRequestId('invalid space 12345678')).toBeNull();
    expect(normalizeQuoteRequestId('550e8400-e29b-41d4-a716-446655440000')).toBe('550e8400-e29b-41d4-a716-446655440000');
    const a = quoteRequestDocId('550e8400-e29b-41d4-a716-446655440000');
    const b = quoteRequestDocId('550e8400-e29b-41d4-a716-446655440000');
    const c = quoteRequestDocId('550e8400-e29b-41d4-a716-446655440009');
    expect(a).toMatch(/^req_[0-9a-f]{24}$/);
    expect(a).toBe(b);
    expect(a).not.toBe(c);
  });
});

describe('prepareQuotePhotos: topes de D18', () => {
  it('acepta hasta 6 fotos y rechaza la séptima', async () => {
    expect(QUOTE_LIMITS.maxPhotos).toBe(6);
    const six = Array.from({ length: 6 }, (_, i) => webp(64, i));
    await expect(prepareQuotePhotos(six)).resolves.toHaveLength(6);
    await expect(prepareQuotePhotos([...six, webp(64, 7)])).rejects.toThrow(/hasta 6 fotos/);
  });

  it('acepta una foto de 850,000 bytes y rechaza una de 850,001', async () => {
    expect(QUOTE_LIMITS.maxPhotoBytes).toBe(850_000);
    const [atLimit] = await prepareQuotePhotos([webp(850_000)]);
    expect(atLimit.bytes.length).toBe(850_000);
    await expect(prepareQuotePhotos([webp(850_001)])).rejects.toThrow(/pesa demasiado/);
  });

  it('seis fotos al tope por foto pasan juntas', async () => {
    const six = Array.from({ length: 6 }, (_, i) => webp(850_000, i));
    await expect(prepareQuotePhotos(six)).resolves.toHaveLength(6);
  });
});
