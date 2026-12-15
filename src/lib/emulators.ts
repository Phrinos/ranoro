// src/lib/emulators.ts
// Modo emulador (npm run dev:emu o un carril con .env.development.local). Cada variable NEXT_PUBLIC_* se lee con su
// nombre literal porque Next solo inlinea así; sin NEXT_PUBLIC_USE_EMULATORS=1 todo apunta a producción como siempre.

export type EmulatorSettings = {
  host: string;
  projectId: string;
  authPort: number;
  firestorePort: number;
  storagePort: number;
};

function toPort(value: string | undefined, fallback: number): number {
  const port = Number(value);
  return Number.isInteger(port) && port > 0 ? port : fallback;
}

function readEmulatorSettings(): EmulatorSettings | null {
  if (process.env.NEXT_PUBLIC_USE_EMULATORS !== '1') return null;
  const projectId = process.env.NEXT_PUBLIC_EMU_PROJECT_ID || 'demo-ranoro';
  // Un projectId demo-* garantiza que los SDK nunca resuelvan un proyecto real si algo escapa del emulador.
  if (!projectId.startsWith('demo-')) {
    throw new Error(`NEXT_PUBLIC_EMU_PROJECT_ID debe empezar con "demo-" (es "${projectId}").`);
  }
  return {
    host: process.env.NEXT_PUBLIC_EMU_HOST || '127.0.0.1',
    projectId,
    authPort: toPort(process.env.NEXT_PUBLIC_EMU_AUTH_PORT, 9100),
    firestorePort: toPort(process.env.NEXT_PUBLIC_EMU_FIRESTORE_PORT, 8181),
    storagePort: toPort(process.env.NEXT_PUBLIC_EMU_STORAGE_PORT, 9299),
  };
}

export const emulatorSettings: EmulatorSettings | null = readEmulatorSettings();
