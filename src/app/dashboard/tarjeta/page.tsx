import Image from "next/image";
import { notFound, redirect } from "next/navigation";
import { toDataURL } from "qrcode";
import { Brand } from "@/components/icons";
import { PrintCardButton } from "@/components/print-card-button";
import { currentUser } from "@/lib/auth";
import { guestPageUrl, readGuestPage } from "@/lib/guest-page";
import { ownedHotels } from "@/lib/hotels";
import styles from "./card.module.css";

export const dynamic = "force-dynamic";

export default async function GuestCardPage({
  searchParams,
}: {
  searchParams: Promise<{ hotel?: string | string[] }>;
}) {
  const user = await currentUser();
  if (!user) redirect("/");
  const hotels = await ownedHotels(user.uid);
  const { hotel: hotelId } = await searchParams;
  const hotel =
    hotelId === undefined ? hotels[0] : hotels.find(({ id }) => id === hotelId);
  if (!hotel) notFound();
  const guestPage = await readGuestPage(hotel.id);
  if (!guestPage) notFound();

  const url = guestPageUrl(hotel.id);
  const qr = await toDataURL(url, {
    errorCorrectionLevel: "M",
    scale: 12,
    margin: 4,
  });

  return (
    <main className={styles.workspace}>
      <header className={styles.controls}>
        <a href={`/dashboard?hotel=${hotel.id}#pagina-huespedes`}>
          Volver al dashboard
        </a>
        <h1>Tarjeta para huéspedes</h1>
        <p>
          Imprime en A6 (105 × 148 mm), a escala del 100 % y sin encabezados ni
          pies. También puedes guardar la tarjeta como PDF desde el diálogo de
          impresión.
        </p>
        <p className="field-help">
          Este QR apunta al entorno local y se puede abrir desde este ordenador.
        </p>
        <div className={styles.actions}>
          <PrintCardButton />
          <a className="button secondary" href={qr} download="heydeni-qr.png">
            Descargar QR
          </a>
        </div>
      </header>
      <article
        className={`${styles.card} ${guestPage.name.length > 60 ? styles.longName : ""}`}
        aria-label="Tarjeta imprimible"
      >
        <Brand />
        <h2>{guestPage.name}</h2>
        <p>Escanea el QR para consultar la información de tu estancia.</p>
        <Image
          width={240}
          height={240}
          priority
          className={styles.qr}
          src={qr}
          unoptimized
          alt="Código QR de la página del hotel"
        />
        <a className={styles.url} href={url}>
          {url}
        </a>
      </article>
    </main>
  );
}
