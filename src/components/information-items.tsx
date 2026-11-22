"use client";
import type { KnowledgeItem } from "@/lib/information-items";
export function InformationItems({
  items,
  disabled,
  onChange,
}: {
  items: KnowledgeItem[];
  disabled: boolean;
  onChange: (
    id: string,
    change: { content?: string; enabled?: boolean },
  ) => void;
}) {
  return (
    <div className="knowledge-items">
      {items.map((item) => (
        <article
          key={item.id}
          className={`knowledge-item ${item.enabled ? "" : "excluded"}`}
        >
          <div className="knowledge-item-heading">
            <h3>{item.title}</h3>
            <label className="checkbox-label">
              <input
                type="checkbox"
                checked={item.enabled}
                disabled={disabled}
                onChange={(event) =>
                  onChange(item.id, { enabled: event.target.checked })
                }
              />
              <span>Incluir</span>
            </label>
          </div>
          <p className="knowledge-item-content">{item.content}</p>
          <details>
            <summary>Corregir información</summary>
            <label className="stack">
              Detalle de {item.title}
              <textarea
                value={item.content}
                maxLength={4000}
                rows={4}
                disabled={disabled}
                onChange={(event) =>
                  onChange(item.id, { content: event.target.value })
                }
              />
            </label>
          </details>
          <details className="field-sources">
            <summary>Ver fuentes ({item.sources.length})</summary>
            {item.sources.map((source, index) => (
              <div key={`${source.url}-${index}`}>
                <a href={source.url} target="_blank" rel="noreferrer">
                  {new URL(source.url).hostname}
                  {new URL(source.url).pathname}
                </a>
                <p>{source.excerpt}</p>
                <span>
                  Consultada el{" "}
                  {new Date(source.fetchedAt).toLocaleDateString("es-ES")}
                </span>
              </div>
            ))}
          </details>
          {!item.enabled && (
            <p className="field-help">
              Este contenido no se incluirá al publicar.
            </p>
          )}
        </article>
      ))}
      {!items.length && (
        <p className="empty-note">
          No se ha recuperado información de este apartado. Puedes volver a
          importar la web.
        </p>
      )}
    </div>
  );
}
