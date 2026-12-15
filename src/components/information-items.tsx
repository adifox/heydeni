"use client";
import type { KnowledgeItem } from "@/lib/information-items";
import { SourceEvidence } from "./source-evidence";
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
          {item.alternativeTo && (
            <p className="field-help">Versión alternativa. Compárala con el elemento del mismo nombre y elige cuál quieres incluir.</p>
          )}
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
              <SourceEvidence source={source} key={`${source.url}-${index}`} />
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
          No se ha recuperado información de este apartado. Puedes actualizar la web o importar un documento.
        </p>
      )}
    </div>
  );
}
