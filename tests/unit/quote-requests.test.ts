// «Cotiza con fotos» (Corte 11): validación del formulario, fotos por sus bytes, IP detrás del balanceador, cuota por IP
// y global, permisos del buzón y la orden que sale de la conversión (válida para el editor y sin datos de más en la
// copia pública).
import { describe, it, expect, vi } from 'vitest';
import { quoteFieldErrors, quoteFieldsFromFormData, quoteFieldsSchema, cleanText } from '@/lib/quote-requests/schema';
import {
  QUOTE_FORM_FIELDS,
  QUOTE_LIMITS,
  applyQuoteQuota,
  refundQuoteQuota,
  canChangeQuoteStatus,
  clientIpFromForwardedFor,
  quotePanelLabels,
  quoteVehicleLabel,
  sniffImageType,
  type QuoteQuotaState,
  type QuoteRequest,
} from '@/lib/quote-requests/shared';
import { orderPhoneOf, quoteOrderFields, quoteOrderItems, quoteOrderPhotoReports } from '@/lib/quote-requests/order';
import { quoteInboxAbilities } from '@/lib/quote-requests/permissions';
import { serviceFormSchema } from '@/schemas/service-form';
import { toPublicServiceData } from '@/lib/public-service';

vi.mock('server-only', () => ({}));

const WEBP = new Uint8Array([0x52, 0x49, 0x46, 0x46, 0x10, 0, 0, 0, 0x57, 0x45, 0x42, 0x50, 0x56, 0x50, 0x38, 0x20]);
const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0x10, 0x4a, 0x46]);
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);

function validForm(overrides: Record<string, string | string[] | null> = {}): FormData {
  const base: Record<string, string | string[]> = {
    name: '  Ana   López ',
    phone: '618 123 4567',
    email: '',
    make: 'Nissan',
    model: 'Versa',
    year: '2018',
    color: 'Gris',
    panels: ['front_bumper', 'hood'],
    otherPanel: '',
    description: 'Golpe en la defensa',
    consent: 'on',
  };
  const fd = new FormData();
  for (const [k, v] of Object.entries({ ...base, ...overrides })) {
    if (v === null) continue;
    for (const value of Array.isArray(v) ? v : [v]) fd.append(k, value);
  }
  return fd;
}

const parse = (fd: FormData) => quoteFieldsSchema.safeParse(quoteFieldsFromFormData(fd));

describe('formulario: validación en el servidor', () => {
  it('acepta lo válido y normaliza nombre, teléfono y piezas', () => {
    const r = parse(validForm({ panels: ['hood', 'hood', 'front_bumper'] }));
    expect(r.success).toBe(true);
    if (!r.success) return;
    expect(r.data).toEqual({
      customerName: 'Ana López',
      customerPhone: '526181234567',
      customerEmail: null,
      vehicle: { make: 'Nissan', model: 'Versa', year: 2018, color: 'Gris' },
      panels: ['hood', 'front_bumper'],
      otherPanel: null,
      description: 'Golpe en la defensa',
    });
  });

  it('pide un teléfono o un correo, y valida cada uno', () => {
    const none = parse(validForm({ phone: '', email: '' }));
    expect(none.success).toBe(false);
    if (!none.success) expect(quoteFieldErrors(none.error).phone).toMatch(/teléfono o un correo/);

    const onlyEmail = parse(validForm({ phone: '', email: 'Ana@Correo.MX' }));
    expect(onlyEmail.success && onlyEmail.data.customerEmail).toBe('ana@correo.mx');
    expect(onlyEmail.success && onlyEmail.data.customerPhone).toBeNull();

    const badPhone = parse(validForm({ phone: '12345' }));
    expect(badPhone.success).toBe(false);
    if (!badPhone.success) expect(quoteFieldErrors(badPhone.error).phone).toMatch(/10 dígitos/);

    const badEmail = parse(validForm({ email: 'no-es-correo' }));
    expect(badEmail.success).toBe(false);
    if (!badEmail.success) expect(quoteFieldErrors(badEmail.error).email).toBe('Revisa tu correo.');
  });

  it('exige al menos una pieza del catálogo y describe «Otra pieza»', () => {
    const noPanels = parse(validForm({ panels: [] }));
    expect(!noPanels.success && quoteFieldErrors(noPanels.error).panels).toMatch(/al menos una pieza/);

    const unknown = parse(validForm({ panels: ['motor'] }));
    expect(unknown.success).toBe(false);

    const other = parse(validForm({ panels: ['other'] }));
    expect(!other.success && quoteFieldErrors(other.error).otherPanel).toMatch(/otra pieza/);

    const otherOk = parse(validForm({ panels: ['other'], otherPanel: 'Moldura del faro' }));
    expect(otherOk.success && otherOk.data.otherPanel).toBe('Moldura del faro');
    // Lo escrito en «Otra pieza» no se guarda si no marcó esa casilla.
    const stray = parse(validForm({ otherPanel: 'algo' }));
    expect(stray.success && stray.data.otherPanel).toBeNull();
  });

  it('marca juntos los errores de campos distintos (también los del refine)', () => {
    const r = parse(validForm({ name: '', make: '', phone: '', email: '', panels: ['other'] }));
    expect(r.success).toBe(false);
    if (r.success) return;
    expect(Object.keys(quoteFieldErrors(r.error)).sort()).toEqual(['make', 'name', 'otherPanel', 'phone']);
  });

  it('sin el aviso de privacidad aceptado no pasa', () => {
    const r = parse(validForm({ consent: null }));
    expect(!r.success && quoteFieldErrors(r.error).consent).toMatch(/aviso de privacidad/);
  });

  it('año opcional entre 1950 y el próximo año; textos con tope', () => {
    expect(parse(validForm({ year: '' })).success).toBe(true);
    expect(parse(validForm({ year: '1949' })).success).toBe(false);
    expect(parse(validForm({ year: String(new Date().getFullYear() + 2) })).success).toBe(false);
    expect(parse(validForm({ year: 'dos mil' })).success).toBe(false);
    expect(parse(validForm({ description: 'x'.repeat(QUOTE_LIMITS.descriptionMax + 1) })).success).toBe(false);
    expect(parse(validForm({ name: 'x'.repeat(QUOTE_LIMITS.nameMax + 1) })).success).toBe(false);
  });

  it('quita caracteres de control y compacta espacios', () => {
    expect(cleanText('  Ana\u0000\u0007  López\t ')).toBe('Ana López');
    expect(cleanText('línea 1\nlínea 2')).toBe('línea 1\nlínea 2');
  });

  it('los nombres del FormData son los del formulario', () => {
    const keys = Object.keys(quoteFieldsFromFormData(new FormData()));
    for (const key of keys) expect(QUOTE_FORM_FIELDS).toHaveProperty(key);
  });
});

describe('fotos, IP y cuota', () => {
  it('reconoce WebP y JPEG por sus bytes; lo demás no', () => {
    expect(sniffImageType(WEBP)).toBe('image/webp');
    expect(sniffImageType(JPEG)).toBe('image/jpeg');
    expect(sniffImageType(PNG)).toBeNull();
    expect(sniffImageType(new TextEncoder().encode('<svg onload=alert(1)>'))).toBeNull();
    expect(sniffImageType(new Uint8Array())).toBeNull();
  });

  it('toma la IP del cliente que agregó el balanceador, no la que escribió el cliente', () => {
    expect(clientIpFromForwardedFor('203.0.113.7, 34.36.0.1')).toBe('203.0.113.7');
    expect(clientIpFromForwardedFor('6.6.6.6, 203.0.113.7, 34.36.0.1')).toBe('203.0.113.7');
    expect(clientIpFromForwardedFor('127.0.0.1')).toBe('127.0.0.1');
    expect(clientIpFromForwardedFor('')).toBeNull();
    expect(clientIpFromForwardedFor(null)).toBeNull();
  });

  it('corta por IP a partir del umbral y global a partir del tope; un día nuevo arranca en cero', () => {
    let state: QuoteQuotaState | null = null;
    for (let i = 0; i < QUOTE_LIMITS.perIpPerDay; i++) {
      const d = applyQuoteQuota(state, '2026-12-15', 'ip-a');
      expect(d.ok).toBe(true);
      if (d.ok) state = d.next;
    }
    expect(applyQuoteQuota(state, '2026-12-15', 'ip-a')).toEqual({ ok: false, reason: 'ip' });
    expect(applyQuoteQuota(state, '2026-12-15', 'ip-b').ok).toBe(true);
    expect(applyQuoteQuota(state, '2026-12-16', 'ip-a').ok).toBe(true);

    const full = { dayKey: '2026-12-15', total: QUOTE_LIMITS.globalPerDay, perIp: {} };
    expect(applyQuoteQuota(full, '2026-12-15', 'ip-c')).toEqual({ ok: false, reason: 'global' });
    const almost = { dayKey: '2026-12-15', total: QUOTE_LIMITS.globalPerDay - 1, perIp: {} };
    expect(applyQuoteQuota(almost, '2026-12-15', 'ip-c').ok).toBe(true);
  });

  it('devuelve el cupo de un envío que no se guardó, solo del mismo día y sin bajar de cero', () => {
    const state = { dayKey: '2026-12-15', total: 4, perIp: { 'ip-a': 3, 'ip-b': 1 } };
    expect(refundQuoteQuota(state, '2026-12-15', 'ip-a')).toEqual({ dayKey: '2026-12-15', total: 3, perIp: { 'ip-a': 2, 'ip-b': 1 } });
    expect(refundQuoteQuota(state, '2026-12-15', 'ip-b')).toEqual({ dayKey: '2026-12-15', total: 3, perIp: { 'ip-a': 3 } });
    expect(refundQuoteQuota(state, '2026-12-15', 'ip-z')).toBeNull();
    expect(refundQuoteQuota(state, '2026-12-16', 'ip-a')).toBeNull();
    expect(refundQuoteQuota(null, '2026-12-15', 'ip-a')).toBeNull();
  });

  it('seis fotos al tope por foto caben en el tope total del envío', () => {
    expect(QUOTE_LIMITS.maxPhotos * QUOTE_LIMITS.maxPhotoBytes).toBeLessThanOrEqual(QUOTE_LIMITS.maxTotalBytes);
  });
});

describe('buzón: estados y permisos', () => {
  it('a mano solo entre nueva, contactada y descartada; una convertida ya no se mueve', () => {
    expect(canChangeQuoteStatus('nueva', 'contactada')).toBe(true);
    expect(canChangeQuoteStatus('descartada', 'nueva')).toBe(true);
    expect(canChangeQuoteStatus('nueva', 'nueva')).toBe(false);
    expect(canChangeQuoteStatus('nueva', 'convertida')).toBe(false);
    expect(canChangeQuoteStatus('convertida', 'nueva')).toBe(false);
  });

  it('el Técnico no ve el buzón aunque tenga services:view; convertir pide services:create', () => {
    const all = new Set(['services:view', 'services:edit', 'services:create']);
    expect(quoteInboxAbilities(all, 'Técnico')).toEqual({ view: false, update: false, convert: false });
    expect(quoteInboxAbilities(all, 'Tecnico').view).toBe(false);
    expect(quoteInboxAbilities(new Set(['services:view']), 'Asesor')).toEqual({ view: true, update: false, convert: false });
    expect(quoteInboxAbilities(all, 'Asesor')).toEqual({ view: true, update: true, convert: true });
    expect(quoteInboxAbilities(new Set(), 'Superadministrador')).toEqual({ view: true, update: true, convert: true });
    expect(quoteInboxAbilities(all, undefined).view).toBe(false);
  });
});

const REQUEST: QuoteRequest = {
  id: 'req-1',
  status: 'nueva',
  source: 'site',
  customerName: 'Ana López',
  customerPhone: '526181234567',
  customerEmail: 'ana@correo.mx',
  vehicle: { make: 'Nissan', model: 'Versa', year: 2018, color: 'Gris' },
  panels: ['front_bumper', 'other'],
  otherPanel: 'Moldura del faro',
  description: 'Golpe en la defensa',
  photos: [
    { path: 'quote-requests/req-1/1.webp', contentType: 'image/webp', size: 1000 },
    { path: 'quote-requests/req-1/2.webp', contentType: 'image/webp', size: 1000 },
    { path: 'quote-requests/req-1/3.jpg', contentType: 'image/jpeg', size: 1000 },
  ],
  privacyConsentAt: '2026-12-15T18:00:00.000Z',
  privacyNoticePath: '/legal/privacidad',
};

describe('conversión en cotización', () => {
  it('una partida por pieza con la promoción de $2,000 y «Otra pieza» con lo que escribió el cliente', () => {
    const items = quoteOrderItems(REQUEST);
    expect(items.map((i) => [i.panel, i.itemName, i.sellingPrice, i.treatment, i.promoApplied])).toEqual([
      ['front_bumper', 'Defensa delantera', 2000, 'repair_paint', true],
      ['other', 'Moldura del faro', 2000, 'repair_paint', true],
    ]);
    expect(quotePanelLabels(REQUEST)).toEqual(['Defensa delantera', 'Otra pieza: Moldura del faro']);
    expect(quoteVehicleLabel(REQUEST.vehicle)).toBe('Nissan Versa 2018 · Gris');
  });

  it('las fotos van como «antes» de su pieza; las demás, a recepción', () => {
    const items = quoteOrderItems(REQUEST);
    const reports = quoteOrderPhotoReports(items, ['u1', 'u2', 'u3'], ['front_bumper', 'other', 'hood']);
    expect(reports).toEqual([
      expect.objectContaining({ category: 'before', panel: 'front_bumper', photos: ['u1'] }),
      expect.objectContaining({ category: 'before', panel: 'other', itemId: items[1].id, photos: ['u2'] }),
      // `hood` no es pieza de la solicitud: cuenta como general.
      expect.objectContaining({ category: 'reception', panel: null, photos: ['u3'] }),
    ]);
    expect(quoteOrderPhotoReports(items, [], [])).toEqual([]);
  });

  it('la orden pasa el esquema del editor en cuanto se liga un vehículo', () => {
    const fields = quoteOrderFields({
      request: REQUEST,
      serviceId: 'svc-1',
      publicId: 'pub-1',
      photoUrls: ['u1', 'u2', 'u3'],
      assignments: [null, null, null],
      advisor: { id: 'emu-asesor', name: 'Alberto' },
      now: new Date('2026-12-15T18:30:00Z'),
    });
    expect(fields).toMatchObject({
      status: 'Cotizacion',
      serviceLine: 'bodywork',
      vehicleId: '',
      vehicleIdentifier: 'Nissan Versa 2018 · Gris',
      customerPhone: '6181234567',
      totalCost: 4000,
      quoteRequestId: 'req-1',
    });
    expect(fields.notes).toContain('Gris');
    // Las notas las lee también el Técnico y la orden no tiene campo de correo: el correo se queda en la solicitud.
    expect(JSON.stringify(fields)).not.toContain('ana@correo.mx');
    const parsed = serviceFormSchema.safeParse({ ...fields, vehicleId: 'veh-1', serviceDate: new Date() });
    expect(parsed.success).toBe(true);
  });

  it('la copia pública no lleva teléfono, correo, notas ni la solicitud', () => {
    const fields = quoteOrderFields({
      request: REQUEST,
      serviceId: 'svc-1',
      publicId: 'pub-1',
      photoUrls: [],
      assignments: [],
      advisor: { id: 'emu-asesor', name: 'Alberto' },
      now: new Date('2026-12-15T18:30:00Z'),
    });
    const copy = toPublicServiceData(fields);
    for (const key of ['customerPhone', 'notes', 'quoteRequestId', 'publicId', 'vehicleId']) expect(copy).not.toHaveProperty(key);
    expect(JSON.stringify(copy)).not.toContain('ana@correo.mx');
    expect(copy).toMatchObject({ serviceId: 'svc-1', customerName: 'Ana López', totalCost: 4000 });
  });

  it('las fotos copiadas a la orden tienen la URL de producción que acepta la copia pública', async () => {
    const { quotePhotoDownloadUrl } = await import('@/lib/server/quote-requests');
    const { projectStorageUrl } = await import('@/lib/public-service');
    const { firebaseConfig } = await import('@/lib/firebase.config');
    const url = quotePhotoDownloadUrl(firebaseConfig.storageBucket, 'service-photos/svc-1/solicitud-1.webp', 'tok-1');
    expect(url).toBe(
      `https://firebasestorage.googleapis.com/v0/b/${firebaseConfig.storageBucket}/o/service-photos%2Fsvc-1%2Fsolicitud-1.webp?alt=media&token=tok-1`,
    );
    expect(projectStorageUrl(url)).toBe(url);
  });

  it('teléfono de la orden en 10 dígitos (México) o internacional completo', () => {
    expect(orderPhoneOf('526181234567')).toBe('6181234567');
    expect(orderPhoneOf('14155550100')).toBe('14155550100');
    expect(orderPhoneOf(null)).toBeNull();
  });

  it('C19-COTIZA-REQID: createQuoteRequest ante ALREADY_EXISTS borra solo sus archivos y devuelve alreadyCreated: true', async () => {
    const { createQuoteRequest, prepareQuotePhotos, quoteRequestDocId } = await import('@/lib/server/quote-requests');
    const requestId = '550e8400-e29b-41d4-a716-446655440002';
    const expectedDocId = quoteRequestDocId(requestId);
    const savedPaths: string[] = [];
    const deletedPaths: string[] = [];
    const fakeDb = {
      collection: () => ({
        doc: (id?: string) => ({
          id: id ?? 'rand',
          get: async () => ({ exists: false }),
          create: async () => {
            throw Object.assign(new Error('6 ALREADY_EXISTS'), { code: 6 });
          },
        }),
      }),
    };
    const fakeBucket = {
      file: (path: string) => ({
        save: async () => {
          savedPaths.push(path);
        },
        delete: async () => {
          deletedPaths.push(path);
        },
      }),
    };
    const photos = await prepareQuotePhotos([new Blob([WEBP], { type: 'image/webp' })]);
    const res = await createQuoteRequest(fakeDb as never, fakeBucket as never, {
      fields: {
        customerName: 'Ana López',
        customerPhone: '526181234567',
        customerEmail: null,
        vehicle: { make: 'Nissan', model: 'Versa', year: 2018, color: null },
        panels: ['front_bumper'],
        otherPanel: null,
        description: null,
      },
      photos,
      now: new Date('2026-12-17T18:00:00Z'),
      requestId,
    });
    expect(res).toEqual({ id: expectedDocId, alreadyCreated: true });
    expect(savedPaths).toHaveLength(1);
    expect(savedPaths[0]).toMatch(new RegExp(`^quote-requests/${expectedDocId}/[0-9a-f]{8}-1\\.webp$`));
    expect(deletedPaths).toEqual(savedPaths);
  });
});
