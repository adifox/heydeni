import { notFound } from "next/navigation";
import { Brand, Icon } from "@/components/icons";
import { guestWhatsAppLink, readGuestPage } from "@/lib/guest-page";
import styles from "./guest.module.css";

export const dynamic = "force-dynamic";

export default async function GuestPage({
  params,
}: {
  params: Promise<{ hotelId: string }>;
}) {
  const { hotelId } = await params;
  const hotel = await readGuestPage(hotelId);
  if (!hotel) notFound();
  const whatsapp = await guestWhatsAppLink(hotelId);
  const stayDetails = [
    { label: "Dirección", value: hotel.address },
    { label: "Entrada", value: hotel.checkIn && `Desde las ${hotel.checkIn}` },
    { label: "Salida", value: hotel.checkOut && `Hasta las ${hotel.checkOut}` },
  ].filter(({ value }) => value);

  return (
    <main className={styles.shell}>
      <header className={styles.brand}>
        <Brand />
      </header>
      <div className={styles.hero}>
        <span className={styles.mark} aria-hidden="true">
          d
        </span>
        <h1>{hotel.name}</h1>
        <p className={styles.intro}>
          Hola, soy Deni, tu concierge durante la estancia.
        </p>
        {whatsapp ? (
          <>
            <p>
              Pregúntame por el desayuno, el wifi o la hora de salida. Si
              necesitas ayuda del equipo del hotel, te doy el contacto de
              recepción.
            </p>
            <a
              className={`button primary ${styles.action}`}
              href={whatsapp}
              rel="noreferrer"
            >
              <Icon name="chat" /> Hablar con Deni por WhatsApp
            </a>
            <p className={styles.hint}>
              Envía el mensaje preparado en WhatsApp para iniciar la
              conversación.
            </p>
          </>
        ) : (
          <p>
            Consulta los datos de tu estancia y escribe a recepción si necesitas
            ayuda. El chat por WhatsApp aún no está disponible.
          </p>
        )}
      </div>
      {stayDetails.length > 0 && (
        <section className={styles.stay} aria-labelledby="stay-title">
          <h2 id="stay-title">Tu estancia</h2>
          <dl>
            {stayDetails.map(({ label, value }) => (
              <div key={label}>
                <dt>{label}</dt>
                <dd>{value}</dd>
              </div>
            ))}
          </dl>
        </section>
      )}
      <footer className={styles.contact}>
        <a href={`mailto:${hotel.receptionEmail}`}>Escribir a recepción</a>
      </footer>
    </main>
  );
}
