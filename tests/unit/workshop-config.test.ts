import { describe, expect, it } from 'vitest';
import {
  TICKET_FIELDS,
  WORKSHOP_DEFAULTS,
  mergeWorkshopConfig,
  mergeWorkshopContact,
  toTicketSettings,
  workshopMapsUrl,
} from '@/lib/workshop/config';
import {
  profileFormValues,
  profileFromForm,
  ticketLayoutFormSchema,
  ticketLayoutFormValues,
  ticketLayoutFromForm,
  workshopProfileFormSchema,
} from '@/lib/workshop/forms';
import { defaultTicketSettings } from '@/lib/constants/app';

describe('WORKSHOP_DEFAULTS', () => {
  it('sale de BUSINESS: Durango, sin teléfono y con mecánica y facturación apagadas', () => {
    expect(WORKSHOP_DEFAULTS.addressLine1).toBe('Catalino Herrera 205');
    expect(WORKSHOP_DEFAULTS.addressLine2).toBe('Col. J. Guadalupe Rodríguez, C.P. 34280');
    expect(WORKSHOP_DEFAULTS.cityState).toBe('Durango, Dgo.');
    expect(WORKSHOP_DEFAULTS.phone).toBeNull();
    expect(WORKSHOP_DEFAULTS.whatsapp).toBeNull();
    expect(WORKSHOP_DEFAULTS.features).toEqual({ mecanica: false, facturacion: false });
    expect(WORKSHOP_DEFAULTS.serviceLine).toBe('bodywork');
  });

  it('defaultTicketSettings se deriva de BUSINESS (no trae datos de Aguascalientes)', () => {
    const text = JSON.stringify(defaultTicketSettings);
    expect(text).not.toMatch(/Aguascalientes|4491425323|20267|Convencion/);
    expect(defaultTicketSettings.cityState).toBe('Durango, Dgo.');
    expect(defaultTicketSettings.phone).toBeNull();
  });
});

describe('mergeWorkshopConfig', () => {
  it('sin documento devuelve los valores por defecto', () => {
    expect(mergeWorkshopConfig(undefined)).toEqual(WORKSHOP_DEFAULTS);
    expect(mergeWorkshopConfig(null)).toEqual(WORKSHOP_DEFAULTS);
  });

  it('respeta lo guardado y un null explícito en los opcionales', () => {
    const merged = mergeWorkshopConfig({
      name: 'Taller X',
      phone: '618 000 0000',
      addressLine2: null,
      footerLine2: '',
      googleMapsUrl: 'https://maps.app.goo.gl/abc',
      features: { mecanica: true },
      serviceLine: 'mechanical',
      headerFontSize: 12,
      nameBold: true,
    });
    expect(merged.name).toBe('Taller X');
    expect(merged.phone).toBe('618 000 0000');
    expect(merged.addressLine2).toBeNull();
    expect(merged.footerLine2).toBeNull();
    expect(merged.features).toEqual({ mecanica: true, facturacion: false });
    expect(merged.serviceLine).toBe('mechanical');
    expect(merged.headerFontSize).toBe(12);
    expect(merged.nameBold).toBe(true);
  });

  it('ignora tipos inválidos, números fuera de rango y obligatorios vacíos', () => {
    const merged = mergeWorkshopConfig({
      name: '   ',
      addressLine1: 42,
      phone: 4491425323,
      headerFontSize: 99,
      logoWidth: Number.NaN,
      nameBold: 'sí',
      features: 'todo',
      serviceLine: 'pintura',
    });
    expect(merged.name).toBe(WORKSHOP_DEFAULTS.name);
    expect(merged.addressLine1).toBe(WORKSHOP_DEFAULTS.addressLine1);
    expect(merged.phone).toBeNull();
    expect(merged.headerFontSize).toBe(WORKSHOP_DEFAULTS.headerFontSize);
    expect(merged.logoWidth).toBe(WORKSHOP_DEFAULTS.logoWidth);
    expect(merged.nameBold).toBe(false);
    expect(merged.features).toEqual(WORKSHOP_DEFAULTS.features);
    expect(merged.serviceLine).toBe('bodywork');
  });

  it('no expone el contacto interno aunque el documento viejo lo traiga', () => {
    const merged = mergeWorkshopConfig({ contactPersonName: 'Alguien', contactPersonPhone: '6180000000' });
    expect(merged).not.toHaveProperty('contactPersonName');
    expect(merged).not.toHaveProperty('contactPersonPhone');
  });

  it('no comparte el objeto features con los defectos', () => {
    const merged = mergeWorkshopConfig({});
    merged.features.mecanica = true;
    expect(WORKSHOP_DEFAULTS.features.mecanica).toBe(false);
  });
});

describe('toTicketSettings y workshopMapsUrl', () => {
  it('el ticket lleva identidad y formato, sin flags ni redes', () => {
    const ticket = toTicketSettings(WORKSHOP_DEFAULTS);
    for (const key of TICKET_FIELDS) expect(ticket).toHaveProperty(key);
    expect(ticket).not.toHaveProperty('features');
    expect(ticket).not.toHaveProperty('facebookUrl');
  });

  it('sin URL capturada busca el domicilio mostrado', () => {
    expect(workshopMapsUrl(WORKSHOP_DEFAULTS)).toBe(
      'https://www.google.com/maps/search/?api=1&query=' +
        encodeURIComponent('Catalino Herrera 205, Col. J. Guadalupe Rodríguez, C.P. 34280, Durango, Dgo.')
    );
    expect(workshopMapsUrl({ ...WORKSHOP_DEFAULTS, googleMapsUrl: 'https://maps.app.goo.gl/x' })).toBe('https://maps.app.goo.gl/x');
  });
});

describe('mergeWorkshopContact', () => {
  it('lee solo los tres campos del contacto', () => {
    expect(mergeWorkshopContact({ contactPersonName: ' Ana ', contactPersonRole: '', otro: 1 })).toEqual({
      contactPersonName: 'Ana',
      contactPersonPhone: null,
      contactPersonRole: null,
    });
  });
});

describe('formularios de Opciones', () => {
  it('perfil: ida y vuelta convierte vacíos en null (un campo borrado se borra, CAT-11)', () => {
    const values = profileFormValues(WORKSHOP_DEFAULTS, { contactPersonName: 'Ana', contactPersonPhone: null, contactPersonRole: null });
    expect(values.phone).toBe('');
    const edited = { ...values, addressLine2: '   ', instagramUrl: '', contactPersonName: '' };
    expect(workshopProfileFormSchema.safeParse(edited).success).toBe(true);
    const { profile, contact, features } = profileFromForm(edited);
    expect(profile.addressLine2).toBeNull();
    expect(profile.instagramUrl).toBeNull();
    expect(profile.phone).toBeNull();
    expect(contact.contactPersonName).toBeNull();
    expect(features).toEqual(WORKSHOP_DEFAULTS.features);
  });

  it('perfil: rechaza teléfonos incompletos y URLs sin protocolo', () => {
    const values = profileFormValues(WORKSHOP_DEFAULTS, mergeWorkshopContact(undefined));
    expect(workshopProfileFormSchema.safeParse({ ...values, whatsapp: '618 12' }).success).toBe(false);
    expect(workshopProfileFormSchema.safeParse({ ...values, facebookUrl: 'facebook.com/x' }).success).toBe(false);
    expect(workshopProfileFormSchema.safeParse({ ...values, whatsapp: '618 123 4567' }).success).toBe(true);
  });

  it('ticket: los textos vacíos se guardan como null y los números se validan', () => {
    const values = ticketLayoutFormValues(WORKSHOP_DEFAULTS);
    const parsed = ticketLayoutFormSchema.parse({ ...values, footerLine2: '', headerFontSize: '12' });
    const layout = ticketLayoutFromForm(parsed);
    expect(layout.footerLine2).toBeNull();
    expect(layout.headerFontSize).toBe(12);
    expect(ticketLayoutFormSchema.safeParse({ ...values, blankLinesTop: 11 }).success).toBe(false);
  });
});
