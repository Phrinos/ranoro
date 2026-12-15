import { describe, expect, it } from 'vitest';
import {
  BUSINESS,
  PROMO,
  businessAddressLines,
  formatBusinessAddress,
  formatPhoneDisplay,
  mapsSearchUrl,
  normalizePhone,
  toWaMe,
  waShareUrl,
} from '@/lib/constants/business';

describe('BUSINESS y PROMO (decisiones D2–D7, D9)', () => {
  it('tiene el domicilio de Durango, sin teléfono ni WhatsApp todavía', () => {
    expect(formatBusinessAddress()).toBe('Catalino Herrera 205, Col. J. Guadalupe Rodríguez, C.P. 34280, Durango, Dgo.');
    expect(businessAddressLines()).toEqual({
      line1: 'Catalino Herrera 205',
      line2: 'Col. J. Guadalupe Rodríguez, C.P. 34280',
      cityState: 'Durango, Dgo.',
    });
    expect(BUSINESS.phone).toBeNull();
    expect(BUSINESS.whatsapp).toBeNull();
    expect(BUSINESS.email).toBe('arturo@sinerg-ia.mx');
    expect(BUSINESS.hours.schemaOrg).toBe('Mo-Sa 12:00-20:00');
    expect(BUSINESS.social.facebook).toBe('https://www.facebook.com/ranoromx');
    expect(BUSINESS.social.instagram).toBe('https://www.instagram.com/ranoromx');
    expect(BUSINESS.warranty.months).toBe(6);
  });

  it('la promoción es de $2,000 por pieza con IVA incluido y sin fecha de fin', () => {
    expect(PROMO.pricePerPanelMXN).toBe(2000);
    expect(PROMO.ivaIncluded).toBe(true);
    expect(PROMO.endsAt).toBeNull();
    expect(PROMO.maxBusinessDays).toBe(7);
  });
});

describe('normalizePhone', () => {
  it.each([
    [null, null],
    [undefined, null],
    ['', null],
    ['   ', null],
    ['12345', null],
    ['618 123 4567', '526181234567'],
    ['(618) 123-4567', '526181234567'],
    ['6181234567', '526181234567'],
    [6181234567, '526181234567'],
    ['52 618 123 4567', '526181234567'],
    ['+52 618 123 4567', '526181234567'],
    ['0052 618 123 4567', '526181234567'],
    ['1 618 123 4567', '526181234567'],
    ['521 618 123 4567', '526181234567'],
    ['+52 1 618 123 4567', '526181234567'],
    ['01 618 123 4567', '526181234567'],
    ['044 618 123 4567', '526181234567'],
    ['+1 555 123 4567', '15551234567'],
    // Errores de captura: sin lada internacional no se adivina otro país.
    ['61812345678', null],
    ['618 123 456', null],
    ['+52 618 123 456', null],
    ['52 618 123 45678', null],
  ])('%s → %s', (input, expected) => {
    expect(normalizePhone(input)).toBe(expected);
  });
});

describe('toWaMe', () => {
  it('devuelve null sin número, para que la UI no pinte el botón', () => {
    expect(toWaMe(null)).toBeNull();
    expect(toWaMe(undefined, 'hola')).toBeNull();
    expect(toWaMe('')).toBeNull();
    expect(toWaMe('123')).toBeNull();
  });

  it('antepone la lada de México a 10 dígitos con espacios', () => {
    expect(toWaMe('618 123 4567')).toBe('https://wa.me/526181234567');
  });

  it('respeta un número que ya trae lada de país', () => {
    expect(toWaMe('+52 (618) 123-4567')).toBe('https://wa.me/526181234567');
  });

  it('codifica el texto prellenado', () => {
    expect(toWaMe('6181234567', 'Hola, ¿mi auto?')).toBe('https://wa.me/526181234567?text=Hola%2C%20%C2%BFmi%20auto%3F');
  });

  it('waShareUrl comparte sin destinatario', () => {
    expect(waShareUrl('Folio: 1')).toBe('https://wa.me/?text=Folio%3A%201');
  });
});

describe('formatPhoneDisplay y mapsSearchUrl', () => {
  it('formatea los últimos 10 dígitos', () => {
    expect(formatPhoneDisplay('+52 6181234567')).toBe('(618) 123-4567');
    expect(formatPhoneDisplay(null)).toBe('');
    expect(formatPhoneDisplay('123')).toBe('123');
  });

  it('busca por domicilio en Google Maps', () => {
    expect(mapsSearchUrl('Catalino Herrera 205, Durango')).toBe(
      'https://www.google.com/maps/search/?api=1&query=Catalino%20Herrera%20205%2C%20Durango'
    );
  });
});
