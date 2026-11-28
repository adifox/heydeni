"use client";

export function PrintCardButton() {
  return (
    <button
      type="button"
      className="button primary"
      onClick={() => window.print()}
    >
      Imprimir tarjeta
    </button>
  );
}
