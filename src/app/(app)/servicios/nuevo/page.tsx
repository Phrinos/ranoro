// src/app/(app)/servicios/nuevo/page.tsx
"use client";

// El segmento estático gana sobre [id]: aquí se sirve el mismo editor, que sin id abre una orden nueva.
export { default } from "../[id]/page";
