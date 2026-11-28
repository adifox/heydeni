import type { Hotel } from "@/lib/contracts";
import { Icon } from "./icons";

export type HotelOption = Pick<Hotel, "id" | "name" | "website">;

export function hotelLabel(hotel: HotelOption) {
  if (hotel.name) return hotel.name;
  const url = new URL(hotel.website);
  return `${url.hostname}${url.pathname.replace(/\/$/, "")}`;
}

export function HotelSwitcher({
  hotels,
  selectedId,
  selectedName,
}: {
  hotels: HotelOption[];
  selectedId: string | undefined;
  selectedName: string;
}) {
  const identity = (
    <>
      <span className="workspace-icon">
        <Icon name="hotel" />
      </span>
      <span className="workspace-name">
        <strong>{selectedName}</strong>
        <small>
          {hotels.length ? "Cambiar de hotel" : "Espacio de trabajo"}
        </small>
      </span>
    </>
  );
  if (!hotels.length) return <div className="workspace">{identity}</div>;

  return (
    <details className="hotel-switcher">
      <summary className="workspace">{identity}</summary>
      <nav className="hotel-switcher-options" aria-label="Hoteles de tu cuenta">
        {hotels.map((hotel) => (
          <a
            key={hotel.id}
            href={`/dashboard?hotel=${hotel.id}`}
            aria-current={hotel.id === selectedId ? "page" : undefined}
          >
            {hotel.id === selectedId ? selectedName : hotelLabel(hotel)}
          </a>
        ))}
        <a
          href="/dashboard?hotel=nuevo"
          aria-current={selectedId === undefined ? "page" : undefined}
        >
          Añadir hotel
        </a>
      </nav>
    </details>
  );
}
