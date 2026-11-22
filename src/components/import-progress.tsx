import type { ImportSummary } from "@/lib/information";
import { Icon } from "./icons";

export function ImportProgress({
  job,
  website,
}: {
  job: ImportSummary;
  website: string;
}) {
  const queued = job.status === "queued";
  return (
    <div className="import-progress" aria-labelledby="import-progress-title">
      <div className="import-progress-hero">
        <div className="import-progress-copy">
          <p className="eyebrow">TU HOTEL EMPIEZA AQUÍ</p>
          <h1 id="import-progress-title">Deni está conociendo tu hotel</h1>
          <p className="import-progress-description">
            Buscamos sus datos, servicios y preguntas frecuentes para preparar
            una ficha que después podrás revisar y completar.
          </p>
          <div className="import-progress-website">
            <Icon name="link" size={17} />
            <span>{website}</span>
          </div>
        </div>
        <div className="import-progress-art" aria-hidden="true">
          <div className="import-orbit import-orbit-outer" />
          <div className="import-orbit import-orbit-inner" />
          <span className="import-deni">
            d
            <span className="import-deni-spark">
              <Icon name="spark" size={18} />
            </span>
          </span>
          <span className="import-page import-page-hotel">
            <Icon name="hotel" size={19} />
            Datos del hotel
          </span>
          <span className="import-page import-page-services">
            <Icon name="book" size={19} />
            Servicios
          </span>
          <span className="import-page import-page-faq">
            <Icon name="chat" size={19} />
            Preguntas frecuentes
          </span>
        </div>
      </div>
      <div className="import-progress-details">
        <div
          className="import-progress-status"
          role="status"
          aria-live="polite"
        >
          <span className="import-activity" aria-hidden="true">
            <i />
            <i />
            <i />
          </span>
          <strong>
            {queued
              ? "Preparando la lectura de tu web…"
              : "Recopilando la información del hotel…"}
          </strong>
        </div>
        <ol
          className="import-progress-steps"
          aria-label="Estado de la importación"
        >
          <li className="is-complete">
            <span className="import-step-mark">
              <Icon name="check" size={16} />
            </span>
            Web conectada
          </li>
          <li className="is-current" aria-current="step">
            <span className="import-step-mark">2</span>
            {queued ? "Preparar la importación" : "Recopilar información"}
          </li>
          <li>
            <span className="import-step-mark">3</span>Revisar y completar
          </li>
        </ol>
        <p className="import-progress-note">
          Puedes cerrar esta página. La importación continuará y podrás revisar
          los datos al volver.
        </p>
      </div>
    </div>
  );
}
