import Link from 'next/link';
import { BUSINESS, PROMO, formatBusinessAddress } from '@/lib/constants/business';
import {
  BUSINESS_DAYS_RULE,
  CANCELLATION_TEXT,
  DEPOSIT_TEXT,
  PROMISE_DAYS_TEXT,
  PROMISE_START_TEXT,
  PROMO_LINE,
  WARRANTY_TEXT,
  capitalize,
} from '@/lib/site/content';
import { breadcrumbGraph } from '@/lib/site/json-ld';
import { siteMetadata } from '@/lib/site/metadata';
import { JsonLd } from '../../_components/json-ld';
import { LegalDocument } from '../../_components/legal-document';

const TITLE = 'Términos y condiciones';
const PATH = '/legal/terminos';

export const metadata = siteMetadata({
  path: PATH,
  title: TITLE,
  description: `Condiciones del servicio de enderezado y pintura de ${BUSINESS.name} en ${BUSINESS.address.city}: cotización por pieza, promoción, anticipo, plazo de entrega, cancelación y garantía.`,
});

export default function TerminosPage() {
  const address = formatBusinessAddress();
  const email = <a href={`mailto:${BUSINESS.email}`}>{BUSINESS.email}</a>;

  return (
    <>
      <LegalDocument title={TITLE} updatedAt="15 de diciembre de 2026">
        <p>
          Estos términos explican cómo trabajamos cuando reparamos y pintamos tu vehículo. Al autorizar una cotización
          aceptas estas condiciones.
        </p>

        <h2>Quién presta el servicio</h2>
        <p>
          El servicio de enderezado y pintura lo presta {BUSINESS.name}, taller ubicado en {address}, a cargo de{' '}
          {BUSINESS.privacyResponsible}.
        </p>

        <h2>Cotización y valoración</h2>
        <p>
          Cotizamos pieza por pieza. Con las fotos que nos mandas te damos una cotización preliminar; la cotización
          definitiva se confirma en la valoración en el taller, donde revisamos el daño, el color y las piezas de tu
          vehículo. Los precios incluyen IVA.
        </p>

        <h2>Promoción por pieza</h2>
        <p>{PROMO_LINE}.</p>
        <ul>
          {PROMO.conditions.map((condition) => (
            <li key={condition}>{condition}</li>
          ))}
        </ul>
        <p>La promoción no tiene fecha de término.</p>

        <h2>Anticipo y saldo</h2>
        <ul>
          <li>
            El anticipo es del {DEPOSIT_TEXT} del total de tu orden y es fijo. Lo dejas en la valoración, en el taller.
          </li>
          <li>Con el anticipo autorizas el trabajo y nosotros mandamos preparar tu pintura y pedimos las piezas.</li>
          <li>Al entregarte el vehículo pagas el saldo: el total de tu orden menos el anticipo.</li>
          <li>Si después cambia la cotización, el anticipo no se recalcula.</li>
        </ul>

        <h2>Pintura y piezas</h2>
        <p>
          Preparamos la pintura para el color de tu auto y pedimos las piezas que haya que reemplazar. Las piezas de
          reemplazo no entran en la promoción y se cotizan aparte.
        </p>

        <h2>Cita de ingreso</h2>
        <p>
          Cuando la pintura y las piezas están listas, el taller te propone la fecha de ingreso de tu vehículo. Tú la
          confirmas o la rechazas desde el enlace de tu orden; si la rechazas, te proponemos otra.
        </p>

        <h2>Plazo de entrega</h2>
        <p>
          La reparación toma {PROMISE_DAYS_TEXT}, {PROMISE_START_TEXT}. {BUSINESS_DAYS_RULE}
        </p>
        <p>
          La fecha compromiso de entrega queda fija en tu orden y solo cambia por un motivo que se registra en la misma
          orden.
        </p>

        <h2>Cancelación</h2>
        <p>{CANCELLATION_TEXT}</p>
        <p>Toda cancelación queda registrada en tu orden con su motivo.</p>

        <h2>Garantía</h2>
        <ul>
          <li>{capitalize(WARRANTY_TEXT)}, sobre los trabajos anotados en tu orden, a partir de la entrega del vehículo.</li>
          <li>Se hace válida en el taller presentando tu orden de servicio.</li>
          <li>
            No cubre daños por accidentes, mal uso o negligencia, ni piezas que otro taller haya intervenido después de
            nuestro trabajo.
          </li>
        </ul>

        <h2>Objetos de valor</h2>
        <p>El taller no se hace responsable por objetos de valor que se dejen en el interior del vehículo.</p>

        <h2>Medios electrónicos</h2>
        <p>
          Cada orden tiene un enlace propio. Desde él ves el avance y la fecha compromiso, confirmas o rechazas tus
          citas y firmas la recepción y la entrega de tu vehículo. Al autorizar tu cotización aceptas usar este medio
          electrónico para esas confirmaciones y firmas.
        </p>

        <h2>Datos personales</h2>
        <p>
          Tratamos tus datos conforme a nuestro <Link href="/legal/privacidad">aviso de privacidad</Link>.
        </p>

        <h2>Ley aplicable</h2>
        <p>
          Estos términos se rigen por las leyes de los Estados Unidos Mexicanos, en particular por la Ley Federal de
          Protección al Consumidor. En la vía administrativa puedes acudir a la Procuraduría Federal del Consumidor.
          Para cualquier controversia judicial, las partes se someten a los tribunales de la ciudad de{' '}
          {BUSINESS.address.city}, {BUSINESS.address.stateAbbr}
        </p>

        <h2>Contacto</h2>
        <p>
          Correo: {email}
          <br />
          Domicilio: {address}
        </p>
      </LegalDocument>
      <JsonLd
        data={breadcrumbGraph([
          { name: 'Inicio', path: '/' },
          { name: TITLE, path: PATH },
        ])}
      />
    </>
  );
}
