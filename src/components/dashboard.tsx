"use client";
import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import type { Answer, Hotel } from "@/lib/contracts";
import type { Knowledge, ImportSummary } from "@/lib/information";
import { InformationEditor } from "./information-editor";
import { requestJson } from "@/lib/client";
import { Brand, Icon } from "./icons";
import { HotelHeader } from "./hotel-header";
import { GuestPagePanel } from "./guest-page-panel";
import { HotelSwitcher, hotelLabel, type HotelOption } from "./hotel-switcher";

type Message = {
  role: "guest" | "deni";
  text: string;
  kind?: Answer["kind"];
  sources?: Answer["sources"];
};

export function Dashboard({
  email,
  hotels: initialHotels,
  hotel: initialHotel,
  initialKnowledge,
  initialImport,
  chatAIEnabled,
  webImportEnabled,
}: {
  email: string;
  hotels: HotelOption[];
  hotel: Hotel | null;
  initialKnowledge: Knowledge | null;
  initialImport: ImportSummary | null;
  chatAIEnabled: boolean;
  webImportEnabled: boolean;
}) {
  const router = useRouter();
  const [hotel, setHotel] = useState(initialHotel);
  const [hotels, setHotels] = useState(initialHotels);
  const [knowledge, setKnowledge] = useState(initialKnowledge);
  const [guestPageEnabled, setGuestPageEnabled] = useState(
    initialKnowledge?.guestPageEnabled === true,
  );
  const [importJob, setImportJob] = useState(initialImport);
  const importing =
    importJob?.status === "queued" || importJob?.status === "running";
  useEffect(() => {
    if (importing) window.scrollTo({ top: 0, behavior: "instant" });
  }, [importing]);
  const [active, setActive] = useState(initialHotel ? "contenido" : "hotel");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [messages, setMessages] = useState<Message[]>([]);
  const [question, setQuestion] = useState("");
  const [chatBusy, setChatBusy] = useState(false);
  const completedImport =
    importJob?.status === "completed" && importJob.applied ? importJob : null;
  const hotelName =
    knowledge?.values.name ||
    (hotel ? hotelLabel(hotel) : hotels.length ? "Añadir hotel" : "Tu hotel");
  const chatHotelName = knowledge?.published?.values.name ?? hotelName;
  const updateKnowledge = useCallback((updated: Knowledge) => {
    setKnowledge(updated);
    setMessages([]);
    if (updated.published && updated.published.version === updated.revision) {
      const published = updated.published;
      setHotel((current) =>
        current
          ? {
              ...current,
              name: published.values.name,
              receptionEmail: published.values.receptionEmail,
            }
          : current,
      );
    }
  }, []);
  const publishedCount = knowledge?.published
    ? Object.entries(knowledge.published.values).filter(
        ([id, value]) =>
          value &&
          !(
            knowledge.published?.items?.length &&
            ["services", "facilities"].includes(id)
          ),
      ).length + (knowledge.published.items?.length ?? 0)
    : 0;

  function navigate(section: string) {
    setActive(section);
    document
      .getElementById(section)
      ?.scrollIntoView({ behavior: "smooth", block: "start" });
  }
  async function saveHotel(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError("");
    setNotice("");
    const data = Object.fromEntries(new FormData(event.currentTarget));
    let created: Hotel | null = null;
    try {
      const result = await requestJson<{ hotel: Hotel }>(
        "/api/hotels",
        "POST",
        data,
      );
      created = result.hotel;
      if (!webImportEnabled) {
        setNotice("Hotel creado. Completa la ficha con tus datos o importa un documento.");
        return;
      }
      const imported = await requestJson<{ job: ImportSummary }>(
        `/api/hotels/${created.id}/imports`,
        "POST",
        {},
      );
      setImportJob(imported.job);
      setNotice(
        "Web conectada. Los datos que encontremos quedarán en un borrador que podrás revisar y corregir.",
      );
    } catch (error) {
      setError(
        created
          ? `Tu hotel se ha creado, pero no se ha podido iniciar la importación. ${error instanceof Error ? error.message : "Puedes volver a intentarlo desde la ficha."}`
          : error instanceof Error
            ? error.message
            : "No se ha podido guardar.",
      );
    } finally {
      if (created) {
        setHotel(created);
        const { id, name, website } = created;
        setHotels((previous) => [...previous, { id, name, website }]);
        window.history.replaceState(null, "", `/dashboard?hotel=${id}`);
        setActive("contenido");
      }
      setBusy(false);
    }
  }
  async function ask(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!hotel || !question.trim() || chatBusy) return;
    const text = question.trim();
    setQuestion("");
    setChatBusy(true);
    setMessages((previous) => [...previous, { role: "guest", text }]);
    try {
      const result = await requestJson<{ answer: Answer }>(
        `/api/hotels/${hotel.id}/chat`,
        "POST",
        { question: text, locale: chatAIEnabled ? "auto" : "es" },
      );
      setMessages((previous) => [
        ...previous,
        { role: "deni", ...result.answer },
      ]);
    } catch (error) {
      setMessages((previous) => [
        ...previous,
        {
          role: "deni",
          text:
            error instanceof Error
              ? error.message
              : "No se ha podido responder.",
        },
      ]);
    } finally {
      setChatBusy(false);
    }
  }
  async function logout() {
    setBusy(true);
    setError("");
    try {
      await requestJson("/api/auth/logout", "POST", {});
      router.push("/");
      router.refresh();
    } catch {
      setError("No se ha podido cerrar la sesión. Vuelve a intentarlo.");
      setBusy(false);
    }
  }
  return (
    <div className="app-shell">
      <aside className="sidebar">
        <Brand />
        <HotelSwitcher
          hotels={hotels}
          selectedId={hotel?.id}
          selectedName={hotelName}
        />
        <span className="nav-label">MI ESPACIO</span>
        <nav aria-label="Secciones del dashboard">
          {(
            [
              ["hotel", "hotel", "Mi hotel"],
              ["contenido", "book", "Información del hotel"],
              ["pagina-huespedes", "link", "Página y QR"],
              ["prueba", "chat", "Probar Deni"],
            ] as const
          )
            .filter(
              ([id]) =>
                (id === "prueba" && !importing) ||
                (id === "pagina-huespedes" && Boolean(hotel) && !importing) ||
                (hotel ? id === "contenido" : id === "hotel"),
            )
            .map(([id, icon, label]) => (
              <button
                className={`nav-item ${active === id ? "selected" : ""}`}
                key={id}
                onClick={() => navigate(id)}
              >
                <Icon name={icon} />
                {label}
              </button>
            ))}
        </nav>
        <div className="sidebar-note">
          <span className="mini-deni">d</span>
          <strong>Vamos paso a paso</strong>
          <p>
            Prepara la información de tu hotel y compártela con tus huéspedes.
          </p>
        </div>
        <div className="account">
          <span className="account-avatar">
            {email[0]?.toUpperCase() ?? "H"}
          </span>
          <span>
            <strong>Tu cuenta</strong>
            <small title={email}>{email}</small>
          </span>
          <button
            aria-label="Cerrar sesión"
            title="Cerrar sesión"
            onClick={logout}
            disabled={busy}
          >
            <Icon name="logout" size={18} />
          </button>
        </div>
      </aside>
      <div className="main-area">
        <header className="topbar">
          <span>El concierge de tu hotel</span>
          <span className="local-badge">Prueba local</span>
        </header>
        <main className="dashboard-main">
          {hotel && !importing ? (
            <HotelHeader
              key={`${hotel.id}:${hotel.website}`}
              hotel={{ ...hotel, name: hotelName }}
            />
          ) : !hotel ? (
            <div className="page-heading">
              <div>
                <div className="eyebrow">BIENVENIDO A HEYDENI</div>
                <h1>
                  {hotel
                    ? "Tu hotel tiene mucho que contar."
                    : hotels.length
                      ? "Añade otro hotel."
                      : "Empecemos por tu hotel."}
                </h1>
                <p className="muted">
                  {hotel
                    ? "Dale a Deni la información que compartirías desde recepción."
                    : "Crea su perfil y prepara las primeras respuestas para tus huéspedes."}
                </p>
              </div>
            </div>
          ) : null}
          {!importing && (
            <>
              <div className="setup-banner">
                <span className="banner-icon">
                  <Icon name="spark" size={25} />
                </span>
                <div>
                  <strong>
                    Una buena respuesta empieza con información de confianza.
                  </strong>
                  <p>
                    {webImportEnabled
                      ? "Importa su web, completa los campos y revisa lo que Deni puede compartir."
                      : "Completa la ficha o importa un documento y revisa lo que Deni puede compartir."}
                  </p>
                </div>
                <span className="pill">{publishedCount} datos publicados</span>
              </div>
              {error && (
                <p className="message error" role="alert">
                  {error}
                </p>
              )}
              {notice && (
                <p className="message success" role="status">
                  {notice}
                </p>
              )}
            </>
          )}
          <div className={`dashboard-grid${importing ? " is-importing" : ""}`}>
            <div className="editor-column">
              {!hotel && (
                <section className="panel" id="hotel">
                  <div className="section-heading">
                    <span className="section-icon">
                      <Icon name="hotel" />
                    </span>
                    <div>
                      <h2>Información del hotel</h2>
                      <p>{webImportEnabled ? "Conecta su web para empezar." : "Añade la web de tu hotel para crear la ficha."}</p>
                    </div>
                  </div>
                  <form onSubmit={saveHotel} className="stack">
                    <label>
                      Web del hotel
                      <input
                        name="website"
                        required
                        type="url"
                        maxLength={500}
                        placeholder="https://tuhotel.com"
                      />
                      <span className="field-help">
                        {webImportEnabled
                          ? "Buscaremos el nombre, el contacto y la información del hotel. Podrás corregir los datos y completar lo que falte antes de publicarlos."
                          : "Después podrás completar los datos del hotel o importarlos desde un documento."}
                      </span>
                    </label>
                    <div className="form-footer">
                      <span className="field-help">
                        Solo tu cuenta puede editar este hotel.
                      </span>
                      <button className="button primary" disabled={busy}>
                        {busy ? "Guardando…" : webImportEnabled ? "Conectar e importar" : "Crear ficha"}
                      </button>
                    </div>
                  </form>
                </section>
              )}
              {hotel && (
                <section
                  className={`panel${importing ? " import-panel" : ""}`}
                  id="contenido"
                >
                  {!importing && (
                    <div className="section-heading">
                      <span className="section-icon">
                        <Icon name="book" />
                      </span>
                      <div>
                        <h2>Información del hotel</h2>
                        <p>
                          {completedImport
                            ? "Revisa los datos encontrados y completa lo que falte."
                            : "Completa los datos que Deni puede compartir con tus huéspedes."}
                        </p>
                      </div>
                    </div>
                  )}
                  <InformationEditor
                    key={hotel.id}
                    hotel={hotel}
                    initial={knowledge}
                    initialImport={importJob}
                    webImportEnabled={webImportEnabled}
                    onImportChange={setImportJob}
                    onWebsiteChange={async (website) => {
                      await requestJson(`/api/hotels/${hotel.id}`, "PATCH", {
                        website,
                      });
                      setHotel({ ...hotel, website });
                    }}
                    onChange={updateKnowledge}
                  />
                </section>
              )}
            </div>
            {!importing && (
              <aside className="preview-column">
                {hotel && (
                  <GuestPagePanel
                    hotelId={hotel.id}
                    enabled={guestPageEnabled}
                    hasPublication={Boolean(knowledge?.published)}
                    onVisibilityChange={setGuestPageEnabled}
                  />
                )}
                <section className="chat-panel" id="prueba">
                  <div className="chat-heading">
                    <span className="deni-avatar">d</span>
                    <div>
                      <h2>Una conversación con Deni</h2>
                      <p>{chatHotelName}</p>
                    </div>
                  </div>
                  <div className="chat-disclaimer">
                    {chatAIEnabled
                      ? "Chat de prueba con IA"
                      : "Simulación · IA del chat desactivada"}
                  </div>
                  <div
                    className="chat-messages"
                    aria-live="polite"
                    aria-label="Conversación de prueba"
                  >
                    <div className="bubble deni">
                      {hotel
                        ? `¡Hola! Soy Deni, tu concierge en ${chatHotelName}. Prueba a preguntarme por el desayuno o la hora de salida.`
                        : "Aquí podrás probar las respuestas cuando hayas creado tu hotel."}
                    </div>
                    {messages.map((message, index) => (
                      <div className={`bubble ${message.role}`} key={index}>
                        {message.text}
                        {message.kind && (
                          <span className="source-label">
                            {message.kind === "grounded"
                              ? "Información aprobada"
                              : "Contacto con recepción"}
                          </span>
                        )}
                        {!!message.sources?.length && (
                          <details className="chat-evidence">
                            <summary>Ver información utilizada</summary>
                            {message.sources.map((source, index) => (
                              <div key={index}>
                                <strong>{source.label}</strong>
                                <p>{source.excerpt}</p>
                              </div>
                            ))}
                          </details>
                        )}
                      </div>
                    ))}
                    {chatBusy && (
                      <p className="field-help" role="status">
                        Deni está respondiendo…
                      </p>
                    )}
                  </div>
                  <form className="chat-form" onSubmit={ask}>
                    <label className="sr-only" htmlFor="question">
                      Pregunta para Deni
                    </label>
                    <input
                      id="question"
                      value={question}
                      onChange={(event) => setQuestion(event.target.value)}
                      disabled={!hotel || chatBusy}
                      placeholder="Escribe tu pregunta…"
                      maxLength={500}
                      required
                    />
                    <button
                      className="button primary"
                      disabled={!hotel || !question.trim() || chatBusy}
                    >
                      Enviar
                    </button>
                  </form>
                </section>
                <div className="trust-note">
                  <Icon name="shield" size={20} />
                  <p>
                    Este chat utiliza solo la ficha publicada de tu hotel. Si
                    falta información, ofrece el contacto de recepción.
                  </p>
                </div>
              </aside>
            )}
          </div>
          <footer className="dashboard-footer">
            Hecho para cuidar de tus huéspedes.
            <span>HeyDeni · Primera versión local</span>
          </footer>
        </main>
      </div>
    </div>
  );
}
