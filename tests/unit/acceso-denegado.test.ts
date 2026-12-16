// /acceso-denegado recibe cuentas archivadas, sin perfil y también sesiones que Auth cerró sin saber por qué
// (token revocado, almacenamiento del navegador borrado): el texto no debe afirmar una causa que puede ser falsa.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const page = readFileSync('src/app/acceso-denegado/page.tsx', 'utf8');

describe('texto de /acceso-denegado', () => {
  it('no afirma que la cuenta no esté registrada ni dada de baja', () => {
    expect(page).not.toMatch(/no está dada de alta|dada de baja|no se encuentra registrada/i);
  });

  it('ofrece volver a ingresar y pedir revisión al administrador', () => {
    expect(page).toMatch(/Volver a ingresar/);
    expect(page).toMatch(/administrador/);
  });
});
