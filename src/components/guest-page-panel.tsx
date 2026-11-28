"use client";
import { useState } from "react";
import { requestJson } from "@/lib/client";
import { Icon } from "./icons";

export function GuestPagePanel({
  hotelId,
  enabled,
  hasPublication,
  onVisibilityChange,
}: {
  hotelId: string;
  enabled: boolean;
  hasPublication: boolean;
  onVisibilityChange: (enabled: boolean) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function changeVisibility() {
    setBusy(true);
    setError("");
    try {
      const result = await requestJson<{ enabled: boolean }>(
        `/api/hotels/${hotelId}/guest-page`,
        "PATCH",
        { enabled: !enabled },
      );
      onVisibilityChange(result.enabled);
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : "No se ha podido cambiar la visibilidad de la página.",
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <section
      className="panel guest-page-panel"
      id="pagina-huespedes"
      aria-labelledby="guest-page-title"
    >
      <div className="section-heading">
        <span className="section-icon">
          <Icon name="link" />
        </span>
        <div>
          <h2 id="guest-page-title">Página para huéspedes</h2>
          <p role="status">{enabled ? "Página activa" : "Página oculta"}</p>
        </div>
      </div>
      {hasPublication ? (
        <>
          <p className="guest-page-help">
            {enabled
              ? "La página muestra la última ficha publicada. El QR conserva el mismo enlace cuando actualizas la información."
              : "Al activarla, el enlace mostrará el nombre, la dirección, los horarios de entrada y salida y el email de recepción de la ficha publicada."}
          </p>
          {enabled && (
            <div className="guest-page-actions">
              <a
                className="button primary"
                href={`/dashboard/tarjeta?hotel=${hotelId}`}
              >
                Ver tarjeta y QR
              </a>
              <a
                className="button secondary"
                href={`/h/${hotelId}`}
                target="_blank"
                rel="noopener noreferrer"
              >
                Abrir página
              </a>
            </div>
          )}
          <button
            type="button"
            className={`button ${enabled ? "secondary" : "primary"}`}
            onClick={changeVisibility}
            disabled={busy}
          >
            {busy
              ? "Guardando…"
              : enabled
                ? "Ocultar página"
                : "Activar página"}
          </button>
        </>
      ) : (
        <p className="guest-page-help">
          Publica la información del hotel para poder activar la página y
          generar el QR.
        </p>
      )}
      {error && (
        <p className="message error" role="alert">
          {error}
        </p>
      )}
    </section>
  );
}
