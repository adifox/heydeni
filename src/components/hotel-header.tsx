"use client";
import { useEffect, useRef, useState } from "react";
import Image from "next/image";
import type { Hotel } from "@/lib/contracts";
import { requestJson } from "@/lib/client";
import { Icon } from "./icons";

type Cover = { imageUrl: string | null };
export function HotelHeader({ hotel }: { hotel: Hotel }) {
  const [imageUrl, setImageUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const dialog = useRef<HTMLDialogElement>(null);
  const manualChoice = useRef(false);
  const endpoint = `/api/hotels/${hotel.id}/cover`;
  useEffect(() => {
    let current = true;
    fetch(endpoint)
      .then(async (response) => {
        if (!response.ok) return;
        const cover = (await response.json()) as Cover;
        if (current && !manualChoice.current) {
          setImageUrl(cover.imageUrl);
        }
      })
      .catch(() => {
        /* La cabecera gráfica sigue disponible. */
      });
    return () => {
      current = false;
    };
  }, [endpoint]);
  async function savePhoto(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      const cover = await requestJson<Cover>(endpoint, "PATCH", {
        imageUrl: draft.trim() || null,
      });
      manualChoice.current = true;
      setImageUrl(cover.imageUrl);
      setFailed(false);
      setNotice(
        cover.imageUrl
          ? "Foto de portada guardada."
          : "Foto de portada eliminada.",
      );
      dialog.current?.close();
    } catch (error) {
      setError(
        error instanceof Error
          ? error.message
          : "No se ha podido guardar la foto.",
      );
    } finally {
      setBusy(false);
    }
  }
  const hostname = new URL(hotel.website).hostname.replace(/^www\./, "");
  return (
    <>
      <section
        className={`hotel-cover ${imageUrl && !failed ? "has-photo" : ""}`}
        aria-label="Cabecera del hotel"
      >
        {imageUrl && !failed ? (
          <Image
            src={imageUrl}
            alt={`Vista de ${hotel.name}`}
            fill
            unoptimized
            loading="eager"
            sizes="(max-width: 760px) 100vw, 1100px"
            referrerPolicy="no-referrer"
            onError={() => setFailed(true)}
            className="hotel-cover-photo"
          />
        ) : (
          <svg
            className="hotel-cover-illustration"
            viewBox="0 0 520 280"
            fill="none"
            aria-hidden="true"
          >
            <circle cx="393" cy="69" r="42" fill="currentColor" opacity=".09" />
            <path
              d="M40 244h445M111 244V105l91-36 91 36v139M293 244V145l84-28 64 28v99M145 244v-34h40v34M218 244v-34h40v34M132 128h22v24h-22zm47 0h22v24h-22zm47 0h22v24h-22zm-94 45h22v24h-22zm47 0h22v24h-22zm47 0h22v24h-22zm96-8h26v25h-26zm56 0h26v25h-26zm-56 46h26v33h-26zm56 0h26v33h-26z"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinejoin="round"
            />
            <path
              d="M75 244v-48m0 13c-22-17-32-13-38-4m38 4c15-25 30-28 39-20m338 55v-65m0 16c-20-23-31-22-40-14m40 14c18-25 33-23 42-14"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
            />
          </svg>
        )}
        <div className="hotel-cover-shade" />
        <div className="hotel-cover-content">
          <span className="hotel-cover-label">TU HOTEL, CON DENI</span>
          <h1>{hotel.name}</h1>
          <a
            href={hotel.website}
            target="_blank"
            rel="noopener noreferrer"
            className="hotel-cover-website"
          >
            <Icon name="link" size={16} />
            {hostname}
          </a>
        </div>
        <button
          type="button"
          className="hotel-cover-edit"
          onClick={() => {
            setDraft(imageUrl ?? "");
            setError("");
            dialog.current?.showModal();
          }}
        >
          <Icon name="camera" size={17} />
          {imageUrl && !failed ? "Cambiar foto" : "Añadir foto"}
        </button>
      </section>
      {notice && (
        <p className="cover-notice" role="status">
          {notice}
        </p>
      )}
      <dialog
        ref={dialog}
        className="cover-dialog"
        aria-labelledby="cover-dialog-title"
      >
        <form onSubmit={savePhoto} className="stack">
          <div>
            <h2 id="cover-dialog-title">La primera imagen de tu hotel</h2>
            <p className="muted">
              Elige una foto que represente tu establecimiento.
            </p>
          </div>
          <label>
            URL de la foto
            <input
              name="imageUrl"
              type="url"
              maxLength={2048}
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
              placeholder="https://tuhotel.com/foto.jpg"
            />
          </label>
          <p className="field-help">
            Pega el enlace directo a una imagen de tu hotel. Deja el campo vacío
            si prefieres una cabecera sin foto.
          </p>
          {error && (
            <p className="message error" role="alert">
              {error}
            </p>
          )}
          <div className="cover-dialog-actions">
            <button
              type="button"
              className="button secondary"
              disabled={busy}
              onClick={() => dialog.current?.close()}
            >
              Cancelar
            </button>
            <button type="submit" className="button primary" disabled={busy}>
              {busy ? "Guardando…" : "Guardar foto"}
            </button>
          </div>
        </form>
      </dialog>
    </>
  );
}
