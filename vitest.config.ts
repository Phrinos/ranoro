import { defineConfig } from 'vitest/config';
import path from 'node:path';

// La suite corre en UTC, en local y en CI, nunca en la zona de la máquina (la del taller es UTC-6, igual que CDMX): así
// un día o un mes calculado con la hora local en vez de la de CDMX truena aquí y no solo en CI. Se fija antes de que
// arranquen los workers, que heredan el entorno; tests/unit/date-mx.test.ts comprueba que llegó.
process.env.TZ = 'UTC';

export default defineConfig({
  test: {
    environment: 'node',
    env: { TZ: 'UTC' },
    projects: [
      { extends: true, test: { name: 'unit', include: ['tests/unit/**/*.test.ts'] } },
      // Todos los archivos comparten un emulador (contadores como system/serviceFolioCounter, el mismo proyecto de Auth):
      // en paralelo, la conversión de quote-requests tomaba un folio a media prueba de service-orders. Van uno tras otro.
      { extends: true, test: { name: 'emulator', include: ['tests/emulator/**/*.test.ts'], fileParallelism: false } },
    ],
  },
  resolve: {
    alias: {
      '@': path.resolve(import.meta.dirname, 'src'),
    },
  },
});
