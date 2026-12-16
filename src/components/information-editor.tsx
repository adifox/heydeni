"use client";
import { useEffect, useMemo, useState } from "react";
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
import { guestServiceQuestions, MAX_GUEST_ANSWER_LENGTH } from "@/lib/guest-questions";
import { Icon } from "./icons";
import { InformationItems } from "./information-items";
import { ImportProgress } from "./import-progress";
import { SourceEvidence } from "./source-evidence";
import type { KnowledgeItem } from "@/lib/information-items";

export function InformationEditor({
  hotel,
  initial,
  initialImport,
  webImportEnabled,
  onChange,
  onWebsiteChange,
  onImportChange,
}: {
  hotel: Hotel;
  initial: Knowledge | null;
  initialImport: ImportSummary | null;
  webImportEnabled: boolean;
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
  const [guestAnswerDrafts, setGuestAnswerDrafts] = useState<Record<string, string>>({});
  const [job, setJob] = useState(initialImport);
  const [group, setGroup] = useState("general");
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [confirmed, setConfirmed] = useState(false);
  const [notice, setNotice] = useState<{ text: string; at: "sources" | "save" | "publish" } | null>(null);
  const [error, setError] = useState("");
  const [manualMode, setManualMode] = useState(false);
  const [sourceForm, setSourceForm] = useState<"website" | "document" | null>(null);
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
          setGuestAnswerDrafts({});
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
    setNotice(null);
    setError("");
  }
  function editItem(
    id: string,
    change: { content?: string; enabled?: boolean },
  ) {
    setItems((previous) => {
      const selected = previous.find((item) => item.id === id);
      const family = selected?.alternativeTo ?? id;
      return previous.map((item) => {
        if (item.id === id) return { ...item, ...change };
        if (change.enabled && (item.alternativeTo ?? item.id) === family)
          return { ...item, enabled: false };
        return item;
      });
    });
    setDirty(true);
    setConfirmed(false);
    setNotice(null);
    setError("");
  }
  function editGuestAnswer(id: string, answer: string) {
    setGuestAnswerDrafts((previous) => ({ ...previous, [id]: answer }));
    setDirty(true);
    setConfirmed(false);
    setNotice(null);
    setError("");
  }
  async function save(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError("");
    setNotice(null);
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
          guestAnswerEdits: Object.entries(guestAnswerDrafts).map(([id, answer]) => ({ id, answer })),
        },
      );
      setKnowledge(data.knowledge);
      setValues(data.knowledge.values);
      setItems(data.knowledge.items ?? []);
      setGuestAnswerDrafts({});
      setDirty(false);
      setConfirmed(false);
      setNotice({ text: "Borrador guardado.", at: "save" });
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
    setNotice(null);
    try {
      const data = await requestJson<{ knowledge: Knowledge }>(
        `/api/hotels/${hotel.id}/knowledge/publish`,
        "POST",
        { revision: knowledge.revision, confirmed },
      );
      setKnowledge(data.knowledge);
      setConfirmed(false);
      onChange(data.knowledge);
      setNotice({ text: "Información revisada y publicada para Deni.", at: "publish" });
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
    setNotice(null);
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
  async function importDocument(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || importing || dirty) return;
    const form = event.currentTarget;
    const data = new FormData(form);
    data.set("revision", String(knowledge.revision));
    setBusy(true);
    setUploading(true);
    setError("");
    setNotice(null);
    setConfirmed(false);
    try {
      const response = await fetch(`/api/hotels/${hotel.id}/documents`, { method: "POST", body: data });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error);
      setKnowledge(result.knowledge);
      setValues(result.knowledge.values);
      setItems(result.knowledge.items ?? []);
      setGuestAnswerDrafts({});
      setNotice({ text: result.notice, at: "sources" });
      onChange(result.knowledge);
      form.reset();
      setSourceForm(null);
    } catch (error) {
      setError(error instanceof Error ? error.message : "No se ha podido importar el documento.");
    } finally {
      setUploading(false);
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
    setNotice(null);
    try {
      await onWebsiteChange(website);
      setSourceForm(null);
      setNotice({ text: "Web actualizada. Puedes volver a importar la información.", at: "sources" });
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
  const guestQuestions = useMemo(
    () => guestServiceQuestions(items, knowledge.guestAnswers, { values }),
    [items, knowledge.guestAnswers, values],
  );
  const guestAnswer = (id: string, saved: string) => guestAnswerDrafts[id] ?? saved;
  const guestPending = guestQuestions.reduce((total, { questions }) =>
    total + questions.filter(({ id, answer }) => !guestAnswer(id, answer).trim()).length, 0,
  );
  const conflicts = Object.keys(knowledge.conflicts).length;
  const webSuggestions = knowledge.webIdentitySuggestions?.website === hotel.website
    ? knowledge.webIdentitySuggestions.fields
    : undefined;
  const completedImport = job?.status === "completed" && job.applied ? job : null;
  const sourceActionsDisabled = busy || dirty;
  const hasImportedInformation =
    job?.status === "completed" ||
    Object.keys(knowledge.sources).length > 0 ||
    items.length > 0;
  const showFields =
    !importing &&
    (!webImportEnabled || manualMode ||
      job?.status === "completed" ||
      knowledge.revision > 0 ||
      fieldIds.some((id) => Boolean(knowledge.values[id])));
  return (
    <>
      {importing && job ? (
        <ImportProgress job={job} website={hotel.website} />
      ) : (
        <>
          <div className="import-source" role="group" aria-label="Fuentes de información">
            <div className="import-source-row">
              <span className="import-source-icon">
                <Icon name="link" />
              </span>
              <div className="import-source-copy">
                <h3>Web de origen</h3>
                <a
                  href={hotel.website}
                  title={hotel.website}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  {new URL(hotel.website).hostname.replace(/^www\./, "")}
                </a>
                {completedImport && (
                  <p role="status">
                    {completedImport.pagesRead}{" "}
                    {completedImport.pagesRead === 1 ? "página consultada" : "páginas consultadas"}
                    {Boolean(completedImport.coverage?.itemsFound) &&
                      ` · ${completedImport.coverage?.itemsFound} elementos recuperados`}
                    {Boolean(completedImport.coverage?.faqFound) &&
                      ` · ${completedImport.coverage?.faqFound} preguntas frecuentes`}
                  </p>
                )}
              </div>
              <div className="import-source-actions">
                {webImportEnabled && (
                  <button
                    type="button"
                    className="button secondary"
                    onClick={importWeb}
                    disabled={sourceActionsDisabled}
                  >
                    {hasImportedInformation ? "Actualizar desde la web" : "Importar desde la web"}
                  </button>
                )}
                <button
                  type="button"
                  className="import-source-link"
                  aria-expanded={sourceForm === "website"}
                  aria-controls="hotel-website-form"
                  onClick={() => setSourceForm(sourceForm === "website" ? null : "website")}
                  disabled={sourceActionsDisabled}
                >
                  Cambiar web
                </button>
              </div>
              <form id="hotel-website-form" onSubmit={saveWebsite} className="import-source-form" hidden={sourceForm !== "website"}>
                <label>
                  Web del hotel
                  <input name="website" type="url" required maxLength={500}
                    defaultValue={hotel.website} key={hotel.website} disabled={sourceActionsDisabled}
                  />
                </label>
                <button className="button secondary" disabled={sourceActionsDisabled}>Guardar web</button>
              </form>
            </div>
            <div className="import-source-row">
              <span className="import-source-icon">
                <Icon name="document" />
              </span>
              <div className="import-source-copy">
                <h3>Documentos del hotel</h3>
                <p>PDF con texto o Word (.docx) · Hasta 4&nbsp;MB</p>
              </div>
              <div className="import-source-actions">
                <button
                  type="button"
                  className="button primary"
                  aria-expanded={sourceForm === "document"}
                  aria-controls="hotel-document-form"
                  onClick={() => setSourceForm(sourceForm === "document" ? null : "document")}
                  disabled={sourceActionsDisabled}
                >
                  Importar documento
                </button>
              </div>
              <form id="hotel-document-form" onSubmit={importDocument} className="import-source-form" hidden={sourceForm !== "document"}>
                <label>
                  Documento del hotel
                  <input name="file" type="file" accept=".pdf,.docx" required disabled={sourceActionsDisabled} />
                </label>
                <button className="button secondary" disabled={sourceActionsDisabled}>
                  {uploading ? "Leyendo el documento…" : "Añadir al borrador"}
                </button>
                {uploading && <p className="field-help" role="status">Estamos leyendo el documento.</p>}
              </form>
            </div>
          </div>
          {dirty && <p className="field-help import-source-note">Guarda el borrador antes de modificar las fuentes de información.</p>}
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
      {notice?.at === "sources" && (
        <p className="message success" role="status">
          {notice.text}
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
              ["guest-questions", `Preguntas por completar${guestPending ? ` (${guestPending})` : ""}`],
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
                const suggestions = webSuggestions?.[id];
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
                          Las fuentes ofrecen datos distintos. Elige o escribe el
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
                    {!!suggestions?.length && (
                      <div className="stack">
                        <strong>Encontrado en la web</strong>
                        {suggestions.map((candidate) => (
                          <div key={candidate.value}>
                            <button
                              type="button"
                              className="candidate-button"
                              onClick={() => edit(id, candidate.value)}
                              disabled={busy || importing || values[id] === candidate.value}
                            >
                              Usar {candidate.value}
                            </button>
                            {!!candidate.sources.length && (
                              <details className="field-sources">
                                <summary>Ver fuentes ({candidate.sources.length})</summary>
                                {candidate.sources.map((source, index) => (
                                  <SourceEvidence source={source} key={`${source.url}-${index}`} />
                                ))}
                              </details>
                            )}
                          </div>
                        ))}
                        <span className="field-help">Guarda el borrador para aplicar el cambio.</span>
                      </div>
                    )}
                    {knowledge.sources[id]?.length ? (
                      <details className="field-sources">
                        <summary>
                          Ver fuentes ({knowledge.sources[id]!.length})
                        </summary>
                        {knowledge.sources[id]!.map((source, index) => (
                          <SourceEvidence source={source} key={`${source.url}-${index}`} />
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
            {group === "guest-questions" && (
              <div className="knowledge-items guest-questions">
                {guestQuestions.length ? (
                  <>
                    <p className="field-help">
                      Completa los datos que conozcas. Las respuestas se incorporarán a Deni al publicar la ficha.
                    </p>
                    {guestQuestions.map(({ id, title, questions }, index) => {
                      const pending = questions.filter((question) =>
                        !guestAnswer(question.id, question.answer).trim(),
                      ).length;
                      return (
                        <details className="knowledge-item" key={id} open={index === 0}>
                          <summary>
                            {title}<span> · {pending ? `${pending} por completar` : "Completado"}</span>
                          </summary>
                          {questions.map(({ id: questionId, question, answer, alternativeAnswers }) => (
                            <div className="guest-question" key={questionId}>
                              <label htmlFor={`guest-answer-${questionId}`}>{question}</label>
                              {alternativeAnswers && (
                                <div className="conflict-note">
                                  <span>Hay varias respuestas guardadas. Elige una o escribe la correcta.</span>
                                  {alternativeAnswers.map((alternative) => (
                                    <button type="button" className="candidate-button" key={alternative}
                                      disabled={busy || importing} onClick={() => editGuestAnswer(questionId, alternative)}>
                                      {alternative}
                                    </button>
                                  ))}
                                </div>
                              )}
                              <textarea
                                id={`guest-answer-${questionId}`}
                                value={guestAnswer(questionId, answer)}
                                onChange={(event) => editGuestAnswer(questionId, event.target.value)}
                                maxLength={MAX_GUEST_ANSWER_LENGTH}
                                rows={2}
                                disabled={busy || importing}
                              />
                            </div>
                          ))}
                        </details>
                      );
                    })}
                  </>
                ) : <p className="empty-note">No hay preguntas pendientes en los servicios incluidos.</p>}
              </div>
            )}
            {notice?.at === "save" && <p className="message success" role="status">{notice.text}</p>}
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
            {notice?.at === "publish" && <p className="message success" role="status">{notice.text}</p>}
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
