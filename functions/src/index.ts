import { initializeApp } from 'firebase-admin/app';

// Antes de los re-exports: un módulo que llame getFirestore() al cargarse truena si todavía no hay app por defecto.
initializeApp();

export * from './dashboard';
