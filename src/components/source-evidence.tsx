import type { Evidence } from "@/lib/information";

export function SourceEvidence({ source }: { source: Evidence }) {
  const { document, url } = source;
  return (
    <div>
      {document ? (
        <strong>{document.name}{document.page ? ` · Página ${document.page}` : ""}</strong>
      ) : (
        <a href={url} target="_blank" rel="noreferrer">
          {new URL(url).hostname}{new URL(url).pathname}
        </a>
      )}
      <p>{source.excerpt}</p>
      <span>{document ? "Importado" : "Consultada"} el {new Date(source.fetchedAt).toLocaleDateString("es-ES")}</span>
    </div>
  );
}
