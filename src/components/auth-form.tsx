"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { requestJson } from "@/lib/client";
import { Icon } from "./icons";

export function AuthForm({ local }: { local: boolean }) {
  const router = useRouter();
  const [mode, setMode] = useState<"register" | "login" | "reset">("register");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError("");
    setNotice("");
    const data = new FormData(event.currentTarget);
    try {
      await requestJson(`/api/auth/${mode}`, "POST", {
        email: data.get("email"),
        ...(mode === "reset" ? {} : { password: data.get("password") }),
      });
      if (mode === "reset")
        setNotice(
          local
            ? "Si la cuenta existe, el enlace de recuperación estará disponible en la salida del emulador."
            : "Si la cuenta existe, recibirás un email para restablecer tu contraseña.",
        );
      else {
        router.push("/dashboard");
        router.refresh();
      }
    } catch (error) {
      setError(
        error instanceof Error ? error.message : "No se ha podido acceder.",
      );
    } finally {
      setBusy(false);
    }
  }
  async function demo() {
    setBusy(true);
    setError("");
    try {
      await requestJson("/api/auth/demo", "POST", { variant: "brisa" });
      router.push("/dashboard");
      router.refresh();
    } catch (error) {
      setError(
        error instanceof Error
          ? error.message
          : "No se ha podido abrir el hotel de ejemplo. Vuelve a intentarlo.",
      );
      setBusy(false);
    }
  }
  function change(next: typeof mode) {
    setMode(next);
    setError("");
    setNotice("");
  }
  return (
    <div className="auth-panel">
      <div className="eyebrow">TU HOTEL, EN BUENAS MANOS</div>
      <h1>
        {mode === "register"
          ? "Dale la bienvenida\na una forma más fácil."
          : mode === "login"
            ? "Qué bien verte\nde nuevo."
            : "Recupera tu acceso."}
      </h1>
      <p className="muted">
        {mode === "register"
          ? "Crea tu espacio y prepara a Deni, el concierge de tu hotel."
          : mode === "login"
            ? "Entra para mantener al día la información de tu hotel."
            : "Introduce el email con el que creaste tu cuenta."}
      </p>
      {mode !== "reset" && (
        <div className="tabs" aria-label="Acceso">
          <button
            type="button"
            className={mode === "register" ? "active" : ""}
            onClick={() => change("register")}
          >
            Crear cuenta
          </button>
          <button
            type="button"
            className={mode === "login" ? "active" : ""}
            onClick={() => change("login")}
          >
            Iniciar sesión
          </button>
        </div>
      )}
      <form onSubmit={submit} className="stack">
        <label>
          Email de trabajo
          <input
            name="email"
            type="email"
            autoComplete="email"
            placeholder="tu@hotel.com"
            maxLength={254}
            required
          />
        </label>
        {mode !== "reset" && (
          <label>
            Contraseña
            <input
              name="password"
              type="password"
              minLength={12}
              maxLength={128}
              autoComplete={
                mode === "register" ? "new-password" : "current-password"
              }
              placeholder="Al menos 12 caracteres"
              required
            />
            <span className="field-help">
              Utiliza una contraseña exclusiva para esta prueba local.
            </span>
          </label>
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
        <button className="button primary full" disabled={busy}>
          {busy
            ? "Un momento…"
            : mode === "register"
              ? "Crear mi cuenta"
              : mode === "login"
                ? "Entrar a mi hotel"
                : local ? "Generar enlace de recuperación" : "Enviar email de recuperación"}
        </button>
      </form>
      <button
        className="text-button"
        onClick={() => change(mode === "reset" ? "login" : "reset")}
      >
        {mode === "reset" ? "Volver al acceso" : "¿Has olvidado tu contraseña?"}
      </button>
      {local && (
        <>
          <div className="divider">
            <span>¿Solo quieres echar un vistazo?</span>
          </div>
          <button className="button secondary full" onClick={demo} disabled={busy}>
            <Icon name="spark" size={18} />
            Entrar con un hotel de ejemplo
          </button>
          <p className="privacy-note">
            <Icon name="shield" size={16} />
            Prueba local. Datos ficticios y sin envíos de WhatsApp.
          </p>
        </>
      )}
    </div>
  );
}
