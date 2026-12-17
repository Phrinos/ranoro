# 022 · REDISEÑO HÍBRIDO DEL SITIO, LOGO OFICIAL, PALETA DEL ADMIN Y FIX DE `public/` EN APP HOSTING (16-dic-2026)

**Estado:** construido y verde en `main`.
- **Commit previo del dueño:** `b7e8846c2` (16-dic 19:05, push y deploy a producción con el Corte 1 y el Corte 2).
- **Pendiente de commit y push:** fix P0 de `opengraph-image.tsx` (`public/` → `assets/brand/`), unificación legal de garantía/objetos de valor y esta acta.
- **Producción:** no se escribió nada ni se corrió `--aplicar` desde IA; solo lecturas de verificación (`rollouts`, `traffic`, `curl`, `functions:list`, `indexes`, IAM y simulacros sin `--aplicar`).

## Lo que pidió el dueño

1. Recuperar el **logo oficial de Ranoro®** (que se había sustituido por un `Wordmark` de texto plano en Archivo).
2. Cambiar los **colores del admin** de beige/crema + botones negros a **gris neutro limpio (`#F5F5F5` + tarjetas `#FFFFFF`) con rojo oficial Ranoro (`#D12027`)** en acciones principales y menú lateral claro con el logo rojo.
3. **Rediseñar el sitio público** (híbrido: hero oscuro a pantalla completa con foto + secciones claras alternadas, tarjetas con profundidad, mapa real de Google Maps y set nuevo de fotografías fotorrealistas), conservando intactos los datos de Durango, el formulario `/cotiza`, JSON-LD, `llms.txt`, sitemap y las dos únicas islas cliente.
4. Revisar lo faltante del runbook de cierre (`docs/planes/runbook-ship-pivote.md`) y verificar lo recién desplegado.

## Lo construido

### Corte 1 — Identidad oficial y paleta del admin (`b7e8846c2`)
- **Logo en alta resolución (`825×211`):** restaurado `public/ranoro-logo-negro.png` desde `efdd8d025` y derivado `public/ranoro-logo.png` + `public/brand/ranoro-logo.png` en el rojo oficial `#D12027` (`6.4 KB`). Regenerados `src/app/icon.svg`, `src/app/favicon.ico`, `src/app/apple-icon.png` y `public/icon-{192,512,maskable-512}.png` con la «R» auténtica del emblema.
- **Componente `RanoroLogo`** (`src/components/brand/ranoro-logo.tsx`, reemplaza y elimina `wordmark.tsx`) integrado en `app-sidebar.tsx`, `site-header.tsx`, `site-footer.tsx`, `login`, `acceso-denegado`, `/facturar`, `not-found.tsx`, `opengraph-image.tsx` y `/sistema-de-diseno`. Resuelve `H35` del runbook.
- **Paleta clara neutra + rojo Ranoro:** `src/app/globals.css`, `src/lib/design/tokens.ts` y `tests/unit/design-tokens.test.ts` actualizados (`#F5F5F5`, `#FFFFFF`, `#EFEFF1`, `#E4E4E7`, `#D12027` en `primary`/`brand`/`ring`/`accent-color`, carmesí oscuro `#991B1B` en `destructive`), con todos los pares WCAG AA en verde (`122` pruebas) y `Badge variant="black"` separado a `bg-foreground text-card`.

### Corte 2 — Rediseño híbrido del sitio público + 5 fotografías nuevas (`b7e8846c2`)
- **5 fotografías fotorrealistas WebP (`1600×900`, 70–115 KB)** en `public/images/sitio/`: `hero-taller-v2.webp`, `promo-pieza-v2.webp`, `cabina-pintura-v2.webp`, `proceso-taller-v2.webp` y `valoracion-taller-v2.webp` (retirada `ambiente-cabina-pintura-v1.webp`).
- **Portada y páginas interiores (`src/app/(site)`):** barra fija translúcida, hero oscuro full-bleed con tarjeta glassmorphism y precio `$2,000 IVA incluido`, banda clara de cifras, tarjeta «Pieza por pieza» + galería fotográfica de 4 pasos de oficio, banda oscura con taller y 10 etapas, panel claro «Cotiza con fotos» con fotografía de valoración, mapa real de Google Maps en inicio, `/cotiza` y `/ubicacion` (eliminados `car-diagram.tsx` y `MapSchematic`), acordeón nativo `<details class="site-faq">` sin JS en `/preguntas-frecuentes` y documentos legales sobre superficie clara.

### Hallazgo P0 post-deploy y unificación legal (pendiente de push)
- **Fix P0 de `public/` en App Hosting (`404` masivo en `b7e8846c2`):** `src/app/opengraph-image.tsx` hacía `readFile(join(process.cwd(), 'public/ranoro-logo.png'))`. Eso hizo que `@vercel/nft` creara `.next/standalone/public/` con solo `ranoro-logo.png`, y `@apphosting/adapter-nextjs` saltó la copia del resto de `public/` (todas las fotos WebP, `google-g.svg` de `/login` y los íconos PWA daban `404` en `https://ranoro.mx`). **Solución:** copia del logo para Satori en `assets/brand/ranoro-logo.png` (igual que `assets/fonts/`), `opengraph-image.tsx` lee de `assets/brand/` y nueva prueba de regresión en `tests/unit/site-seo.test.ts` que prohíbe leer de `public/` vía `process.cwd()` desde `src/`.
- **Unificación legal parcial (§1.1):** `WARRANTY_TERMS` y `VALUABLES_NOTICE` extraídos como fuente única en `src/lib/constants/legal-text.ts` y consumidos por `src/app/(site)/legal/terminos/page.tsx`; `src/app/(site)/legal/privacidad/page.tsx` actualizado para declarar que el mapa de Google Maps aparece en inicio, `/cotiza` y `/ubicacion`. La aprobación legal del abogado (D17) sigue bajo decisión del dueño.

## Verificación en producción y simulacros (16-dic, 19:06–19:10)
- **Ya ejecutado en `ranoro-jm8l0`:** IAM de Storage (`service-290934350177@gcp-sa-firebasestorage.iam.gserviceaccount.com` con `roles/firebaserules.firestoreServiceAgent`), 4 índices compuestos `READY`, TTL `rateLimits.expireAt` `ACTIVE`, 2 functions en `nodejs24` (flotilla eliminada), reglas desplegadas, y scripts §1.5 (`migrar-sueldos-hr`, `sanear-usuarios-roles`, `migrar-roles-fleet` aditivo, `normalizar-placas` en 0 pendientes).
- **Pendiente de `--aplicar` por el dueño (medido por simulacro solo-lectura hoy):**
  1. **URGENTE:** `seed-workshop-config.ts` — `workshopConfig/main` aún tiene el teléfono `4491425323` y domicilio de Aguascalientes (16 cambios, contacto interno en documento público).
  2. `sanear-facturacion.ts` — 1 orden con `mock_inv_*` (`BmnpvShWz40tSbz9NDD7`).
  3. `limpiar-copias-publicas.ts` — `--borrar-sin-acceso` (431 copias; 43 con firma) y luego modo limpiar (796 vigentes con campos fuera de lista blanca).
  4. `seed-carroceria.ts` — 4 tipos `carroceria_*` por crear.
  5. `sincronizar-ultimo-servicio.ts` — 94 vehículos por corregir (`rellenar-fecha-entrega` y `cancelar-citas-vencidas` ya midieron 0 pendientes).
  6. `migrar-roles-fleet.ts --quitar-retirados` — 2 roles (`Superadministrador` y `Asesor`, 26 ids retirados).

## Para AGENTS.md
- `opengraph-image.tsx` (y cualquier ruta servidor) lee archivos en disco solo desde `assets/` (`assets/brand/ranoro-logo.png`, `assets/fonts/`), **nunca** desde `public/`: trazar un archivo de `public/` hace que App Hosting omita copiar el resto de `public/`.
