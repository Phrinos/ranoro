import Link from 'next/link';
import { BUSINESS, formatBusinessAddress } from '@/lib/constants/business';
import { breadcrumbGraph } from '@/lib/site/json-ld';
import { siteMetadata } from '@/lib/site/metadata';
import { JsonLd } from '../../_components/json-ld';
import { LegalDocument } from '../../_components/legal-document';

const TITLE = 'Aviso de privacidad';
const PATH = '/legal/privacidad';

export const metadata = siteMetadata({
  path: PATH,
  title: TITLE,
  description: `Cómo trata ${BUSINESS.name} tus datos personales al cotizar, reparar y pintar tu vehículo en ${BUSINESS.address.city}, y cómo ejercer tus derechos ARCO.`,
});

export default function PrivacidadPage() {
  const address = formatBusinessAddress();
  const email = (
    <a href={`mailto:${BUSINESS.email}`}>{BUSINESS.email}</a>
  );

  return (
    <>
      <LegalDocument title={TITLE} updatedAt="16 de diciembre de 2026">
        <h2>Quién es responsable de tus datos</h2>
        <p>
          {BUSINESS.privacyResponsible}, quien opera el taller de enderezado y pintura {BUSINESS.name}, con domicilio en{' '}
          {address}, es responsable del uso y la protección de tus datos personales. Para cualquier tema de privacidad
          puedes escribir a {email}.
        </p>

        <h2>Qué datos recabamos</h2>
        <p>Para atender tu vehículo podemos recabar los siguientes datos:</p>
        <ul>
          <li>
            <strong>Identificación y contacto:</strong> nombre, teléfono y correo electrónico.
          </li>
          <li>
            <strong>Datos del vehículo:</strong> marca, modelo, año, color y, cuando se anotan en la orden, placas y
            número de serie.
          </li>
          <li>
            <strong>Fotografías:</strong> del vehículo y de las piezas dañadas, tanto las que tomamos en el taller como
            las que nos mandes desde «Cotiza con fotos».
          </li>
          <li>
            <strong>Firma:</strong> la que registras en el enlace de tu orden al aceptar la recepción o la entrega de tu
            vehículo.
          </li>
          <li>
            <strong>Datos fiscales:</strong> solo si pides factura (nombre o razón social, RFC, régimen fiscal, código
            postal y uso del comprobante).
          </li>
          <li>
            <strong>Pagos y anticipos:</strong> montos, fechas, forma de pago y referencias. No guardamos los datos
            completos de tu tarjeta.
          </li>
        </ul>
        <p>No te pedimos datos personales sensibles.</p>

        <h2>Para qué usamos tus datos</h2>
        <p>Usamos tus datos para estas finalidades, que son necesarias para darte el servicio:</p>
        <ul>
          <li>Cotizar y valorar la reparación y pintura de cada pieza.</li>
          <li>Abrir tu orden de servicio y darle seguimiento hasta la entrega.</li>
          <li>Agendar y confirmar tus citas de valoración y de ingreso.</li>
          <li>Registrar tu anticipo y cobrar el saldo de tu orden.</li>
          <li>
            Darte el enlace de tu orden, donde ves la etapa en que va tu vehículo, su fecha compromiso y donde firmas y
            confirmas.
          </li>
          <li>Atender la garantía y cualquier aclaración sobre el trabajo.</li>
          <li>Emitir tu factura cuando la pidas y el servicio de facturación esté disponible.</li>
          <li>Cumplir las obligaciones que nos imponen las leyes.</li>
        </ul>
        <p>
          No usamos tus datos para finalidades secundarias como publicidad, mercadotecnia o prospección comercial. Si
          algún día quisiéramos hacerlo, te pediríamos antes tu consentimiento.
        </p>

        <h2>Con quién compartimos tus datos</h2>
        <p>
          No vendemos ni cedemos tus datos. Para operar nos apoyamos en proveedores que los tratan por nuestra cuenta y
          solo para las finalidades de este aviso:
        </p>
        <ul>
          <li>
            Los servicios de nube de Google (Firebase), que alojan la plataforma del taller, este sitio, las fotografías
            y los documentos de tu orden.
          </li>
          <li>El proveedor de facturación electrónica, solo cuando emitimos un comprobante fiscal (CFDI) a tu nombre.</li>
        </ul>
        <p>
          Solo transferimos tus datos a terceros cuando una autoridad competente lo requiere o en los demás casos en que
          la ley lo permite sin tu consentimiento.
        </p>

        <h2>Tus derechos ARCO</h2>
        <p>
          Tienes derecho a conocer qué datos tuyos tenemos y para qué los usamos (Acceso), a pedir que los corrijamos si
          están mal o incompletos (Rectificación), a pedir que los eliminemos cuando ya no sean necesarios
          (Cancelación) y a oponerte a su uso para fines específicos (Oposición). También puedes revocar el
          consentimiento que nos diste y pedir que limitemos el uso o la divulgación de tus datos.
        </p>
        <p>
          Para ejercer cualquiera de estos derechos escribe a {email}. Tu solicitud debe incluir:
        </p>
        <ul>
          <li>Tu nombre y un medio para comunicarte la respuesta.</li>
          <li>
            Una identificación oficial o, si actúas por medio de un representante, el documento que acredite la
            representación.
          </li>
          <li>Una descripción clara de los datos y del derecho que quieres ejercer.</li>
          <li>
            Cualquier dato que nos ayude a localizar tu información, como el folio de tu orden. Si pides una
            rectificación, indica la corrección y, en su caso, el documento que la respalde.
          </li>
        </ul>
        <p>
          Responderemos tu solicitud en los plazos que establece la Ley Federal de Protección de Datos Personales en
          Posesión de los Particulares. Algunos datos podríamos tener que conservarlos el tiempo que exijan nuestras
          obligaciones legales o la relación que tenemos contigo; si es el caso, te lo diremos en la respuesta.
        </p>
        <p>
          Si consideras que tu derecho a la protección de datos personales fue vulnerado, puedes acudir ante la
          autoridad competente en materia de protección de datos personales.
        </p>

        <h2>Cookies y otras tecnologías</h2>
        <p>
          Este sitio no usa herramientas de analítica ni de publicidad. El acceso del personal del taller a la
          plataforma usa almacenamiento técnico del navegador, necesario para mantener su sesión.
        </p>
        <p>
          El sitio (en inicio, <Link href="/cotiza">cotiza</Link> y <Link href="/ubicacion">ubicación</Link>) muestra un
          mapa embebido de Google Maps. Al cargarlo, Google puede usar cookies y recabar datos de navegación conforme a
          su propia política de privacidad.
        </p>

        <h2>Cambios a este aviso</h2>
        <p>
          Si cambiamos este aviso de privacidad, publicaremos la versión nueva en esta página con su fecha de
          actualización.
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
