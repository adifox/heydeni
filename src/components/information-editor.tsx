"use client";
import { useEffect, useRef, useState } from "react";
import type { Hotel } from "@/lib/contracts";
import {
  emptyInformation,
  fieldDefinitions,
  fieldIds,
  type FieldId,
  type HotelInformation,
  type ImportSummary,
  type Knowledge,
} from "@/lib/information";
import { requestJson } from "@/lib/client";
import { Icon } from "./icons";
import { InformationItems } from "./information-items";
import { ImportProgress } from "./import-progress";
import type { KnowledgeItem } from "@/lib/information-items";

export function InformationEditor({
  hotel,
  initial,
  initialImport,
  onChange,
  onWebsiteChange,
  onImportChange,
}: {
  hotel: Hotel;
  initial: Knowledge | null;
  initialImport: ImportSummary | null;
  onChange: (value: Knowledge) => void;
  onWebsiteChange: (website: string) => Promise<void>;
  onImportChange: (job: ImportSummary | null) => void;
}) {
  const [knowledge, setKnowledge] = useState<Knowledge>(
    () =>
      initial ?? {
        hotelId: hotel.id,
        revision: 0,
        values: {
          ...emptyInformation(),
          name: hotel.name,
          receptionEmail: hotel.receptionEmail,
        },
        sources: {},
        manualFields: (["name", "receptionEmail"] as const).filter((id) =>
          Boolean(hotel[id]),
        ),
        conflicts: {},
        published: null,
        updatedAt: null,
      },
  );
  const [values, setValues] = useState(knowledge.values);
  const [items, setItems] = useState<KnowledgeItem[]>(knowledge.items ?? []);
  const [job, setJob] = useState(initialImport);
  const [group, setGroup] = useState("general");
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(false);
  const [confirmed, setConfirmed] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [manualMode, setManualMode] = useState(false);
  const websiteEditor = useRef<HTMLDetailsElement>(null);
  const importing = job?.status === "queued" || job?.status === "running";

  useEffect(() => {
    if (!dirty) return;
    function warnBeforeLeaving(event: BeforeUnloadEvent) {
      event.preventDefault();
      event.returnValue = true;
    }
    window.addEventListener("beforeunload", warnBeforeLeaving);
    return () => window.removeEventListener("beforeunload", warnBeforeLeaving);
  }, [dirty]);

  useEffect(() => {
    if (!importing) return;
    let cancelled = false;
    const timer = setInterval(async () => {
      try {
        const response = await fetch(`/api/hotels/${hotel.id}/imports`, {
          cache: "no-store",
        });
        if (!response.ok)
          throw new Error(
            "No se puede consultar la importación. Recarga la página para recuperar su estado.",
          );
        const data = (await response.json()) as {
          job: ImportSummary | null;
          knowledge: Knowledge;
        };
        if (cancelled) return;
        setJob(data.job);
        onImportChange(data.job);
        setError("");
        if (data.job && !["queued", "running"].includes(data.job.status)) {
          setKnowledge(data.knowledge);
          setValues(data.knowledge.values);
          setItems(data.knowledge.items ?? []);
          setConfirmed(false);
          setDirty(false);
          onChange(data.knowledge);
        }
      } catch (error) {
        if (!cancelled)
          setError(
            error instanceof Error
              ? error.message
              : "No se ha podido consultar el estado.",
          );
      }
    }, 1500);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [hotel.id, importing, onChange, onImportChange]);

  function edit(id: FieldId, value: string) {
    setValues((previous) => ({ ...previous, [id]: value }) as HotelInformation);
    setDirty(true);
    setConfirmed(false);
    setNotice("");
    setError("");
  }
  function editItem(
    id: string,
    change: { content?: string; enabled?: boolean },
  ) {
    setItems((previous) =>
      previous.map((item) => (item.id === id ? { ...item, ...change } : item)),
    );
    setDirty(true);
    setConfirmed(false);
    setNotice("");
    setError("");
  }
  async function save(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const data = await requestJson<{ knowledge: Knowledge }>(
        `/api/hotels/${hotel.id}/knowledge`,
        "PUT",
        {
          revision: knowledge.revision,
          values,
          items: items.map(({ id, content, enabled }) => ({
            id,
            content,
            enabled,
          })),
        },
      );
      setKnowledge(data.knowledge);
      setValues(data.knowledge.values);
      setItems(data.knowledge.items ?? []);
      setDirty(false);
      setConfirmed(false);
      setNotice(
        "Borrador guardado. Revisa los campos y publica cuando estén listos.",
      );
      onChange(data.knowledge);
    } catch (error) {
      setError(
        error instanceof Error ? error.message : "No se ha podido guardar.",
      );
    } finally {
      setBusy(false);
    }
  }
  async function publish() {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const data = await requestJson<{ knowledge: Knowledge }>(
        `/api/hotels/${hotel.id}/knowledge/publish`,
        "POST",
        { revision: knowledge.revision, confirmed },
      );
      setKnowledge(data.knowledge);
      setConfirmed(false);
      onChange(data.knowledge);
      setNotice("Información revisada y publicada para Deni.");
    } catch (error) {
      setError(
        error instanceof Error ? error.message : "No se ha podido publicar.",
      );
    } finally {
      setBusy(false);
    }
  }
  async function importWeb() {
    setBusy(true);
    setError("");
    setNotice("");
    setConfirmed(false);
    try {
      const data = await requestJson<{ job: ImportSummary }>(
        `/api/hotels/${hotel.id}/imports`,
        "POST",
        {},
      );
      setJob(data.job);
      onImportChange(data.job);
    } catch (error) {
      setError(
        error instanceof Error
          ? error.message
          : "No se ha podido iniciar la importación.",
      );
    } finally {
      setBusy(false);
    }
  }
  async function saveWebsite(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || importing || dirty) return;
    const website = String(
      new FormData(event.currentTarget).get("website") ?? "",
    ).trim();
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await onWebsiteChange(website);
      if (websiteEditor.current) websiteEditor.current.open = false;
      setNotice("Web actualizada. Puedes volver a importar la información.");
    } catch (error) {
      setError(
        error instanceof Error
          ? error.message
          : "No se ha podido cambiar la web.",
      );
    } finally {
      setBusy(false);
    }
  }
  const missing = fieldIds.filter((id) => !values[id]).length;
  const conflicts = Object.keys(knowledge.conflicts).length;
  const hasImportedInformation =
    job?.status === "completed" ||
    Object.keys(knowledge.sources).length > 0 ||
    items.length > 0;
  const showFields =
    !importing &&
    (manualMode ||
      job?.status === "completed" ||
      knowledge.revision > 0 ||
      fieldIds.some((id) => Boolean(knowledge.values[id])));
  return (
    <>
      {importing && job ? (
        <ImportProgress job={job} website={hotel.website} />
      ) : (
        <>
          <div className="import-source">
            <div className="import-source-origin">
              <span>Web de origen</span>
              <a
                href={hotel.website}
                title={hotel.website}
                target="_blank"
                rel="noopener noreferrer"
              >
                {new URL(hotel.website).hostname.replace(/^www\./, "")}
              </a>
            </div>
            <button
              className="button secondary"
              onClick={importWeb}
              disabled={busy || importing || dirty}
            >
              <Icon name="link" size={16} />
              {hasImportedInformation
                ? "Actualizar desde la web"
                : "Importar desde la web"}
            </button>
            <details ref={websiteEditor} className="import-website-edit">
              <summary>Cambiar web</summary>
              <form onSubmit={saveWebsite} className="stack">
                <label>
                  Web del hotel
                  <input
                    name="website"
                    type="url"
                    required
                    maxLength={500}
                    defaultValue={hotel.website}
                    disabled={busy || importing || dirty}
                  />
                </label>
                <button
                  className="button secondary"
                  disabled={busy || importing || dirty}
                >
                  Guardar web
                </button>
              </form>
            </details>
            {dirty && (
              <p className="field-help">
                Guarda el borrador antes de actualizar los datos o cambiar la
                web.
              </p>
            )}
          </div>
          {job &&
            (job.status === "failed" ||
              !job.applied ||
              job.warnings.length > 0) && (
              <div
                className={`import-status ${job.status === "failed" ? "error" : ""}`}
                role="status"
              >
                {job.status === "failed"
                  ? job.error
                  : job.applied
                    ? "Revisa los avisos de la importación."
                    : "La importación ha terminado sin cambiar la ficha. Revisa el aviso antes de volver a importar."}
                {job.warnings.map((warning) => (
                  <p key={warning}>{warning}</p>
                ))}
              </div>
            )}
        </>
      )}
      {showFields && (
        <div className="information-summary">
          <span>
            {knowledge.published
              ? "Hay una versión publicada"
              : "Aún sin publicar"}
          </span>
          <span>
            {missing} campos sin completar
            {items.length
              ? ` · ${items.filter((item) => item.enabled).length} elementos incluidos`
              : ""}
            {conflicts ? ` · ${conflicts} por aclarar` : ""}
          </span>
        </div>
      )}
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
      {showFields ? (
        <>
          <div className="topic-tabs" aria-label="Apartados de la ficha">
            {[
              ["general", "Datos básicos"],
              ["breakfast", "Desayuno"],
              ["stay", "Entrada y salida"],
              ["services", "Servicios"],
              ["faq", "Preguntas frecuentes"],
              ["policy", "Condiciones"],
            ].map(([id, label]) => (
              <button
                type="button"
                key={id}
                className={group === id ? "active" : ""}
                onClick={() => setGroup(id)}
              >
                {label}
              </button>
            ))}
          </div>
          <form onSubmit={save} className="stack">
            {fieldIds
              .filter(
                (id) =>
                  fieldDefinitions[id].group === group &&
                  !(
                    items.some(
                      (item) =>
                        item.category === "service" ||
                        item.category === "facility",
                    ) && ["services", "facilities"].includes(id)
                  ),
              )
              .map((id) => {
                const definition = fieldDefinitions[id];
                const candidates = knowledge.conflicts[id];
                return (
                  <div className="information-field" key={id}>
                    <label htmlFor={`info-${id}`}>{definition.label}</label>
                    {definition.type === "textarea" ? (
                      <textarea
                        id={`info-${id}`}
                        value={values[id]}
                        onChange={(event) => edit(id, event.target.value)}
                        maxLength={1500}
                        rows={3}
                        disabled={busy || importing}
                      />
                    ) : definition.type === "availability" ? (
                      <select
                        id={`info-${id}`}
                        value={values[id]}
                        onChange={(event) => edit(id, event.target.value)}
                        disabled={busy || importing}
                      >
                        <option value="">Sin información confirmada</option>
                        <option value="yes">Sí</option>
                        <option value="no">No</option>
                      </select>
                    ) : (
                      <input
                        id={`info-${id}`}
                        type={definition.type}
                        value={values[id]}
                        onChange={(event) => edit(id, event.target.value)}
                        maxLength={
                          id === "name"
                            ? 100
                            : id === "receptionEmail"
                              ? 254
                              : 1500
                        }
                        disabled={busy || importing}
                      />
                    )}
                    {!values[id] && !candidates && (
                      <span className="field-help">
                        Pendiente de completar si dispones del dato.
                      </span>
                    )}
                    {candidates && (
                      <div className="conflict-note">
                        <strong>
                          La web ofrece datos distintos. Elige o escribe el
                          correcto.
                        </strong>
                        {candidates.map((candidate) => (
                          <button
                            type="button"
                            className="candidate-button"
                            key={candidate.value}
                            onClick={() => edit(id, candidate.value)}
                            disabled={busy || importing}
                          >
                            {candidate.value === "yes"
                              ? "Sí"
                              : candidate.value === "no"
                                ? "No"
                                : candidate.value}
                          </button>
                        ))}
                        <span className="field-help">
                          Guarda el borrador para confirmar tu elección.
                        </span>
                      </div>
                    )}
                    {knowledge.sources[id]?.length ? (
                      <details className="field-sources">
                        <summary>
                          Ver fuentes ({knowledge.sources[id]!.length})
                        </summary>
                        {knowledge.sources[id]!.map((source, index) => (
                          <div key={`${source.url}-${index}`}>
                            <a
                              href={source.url}
                              target="_blank"
                              rel="noreferrer"
                            >
                              {new URL(source.url).hostname}
                              {new URL(source.url).pathname}
                            </a>
                            <p>{source.excerpt}</p>
                            <span>
                              Consultada el{" "}
                              {new Date(source.fetchedAt).toLocaleDateString(
                                "es-ES",
                              )}
                            </span>
                          </div>
                        ))}
                      </details>
                    ) : values[id] ? (
                      <span className="field-help">
                        Información aportada por el hotel.
                      </span>
                    ) : null}
                  </div>
                );
              })}
            {["services", "faq", "policy"].includes(group) && (
              <InformationItems
                items={items.filter((item) =>
                  group === "services"
                    ? ["service", "facility"].includes(item.category)
                    : item.category === group,
                )}
                disabled={busy || importing}
                onChange={editItem}
              />
            )}
            <div className="form-footer">
              <span className="field-help">
                Guardar no cambia la versión que utiliza Deni.
              </span>
              <button className="button secondary" disabled={busy || importing}>
                {busy ? "Guardando…" : "Guardar borrador"}
              </button>
            </div>
          </form>
          <div className="publish-box">
            <label className="checkbox-label">
              <input
                type="checkbox"
                checked={confirmed}
                onChange={(event) => setConfirmed(event.target.checked)}
                disabled={dirty || importing || busy || conflicts > 0}
              />
              <span>
                He revisado la ficha y autorizo que se use con Deni y en la
                página para huéspedes, si está activa.
              </span>
            </label>
            <button
              type="button"
              className="button primary full"
              onClick={publish}
              disabled={
                !confirmed || dirty || importing || busy || conflicts > 0
              }
            >
              Publicar información
            </button>
            <p className="field-help">
              Los campos vacíos seguirán sin respuesta. Deni facilitará el
              contacto de recepción cuando falte información.
            </p>
          </div>
        </>
      ) : (
        !importing && (
          <div className="import-manual-option">
            <p>
              También puedes completar la ficha si no conseguimos recuperar la
              información de tu web.
            </p>
            <button
              type="button"
              className="button secondary"
              onClick={() => setManualMode(true)}
            >
              Completar manualmente
            </button>
          </div>
        )
      )}
    </>
  );
}
