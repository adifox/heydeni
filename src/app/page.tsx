import { redirect } from "next/navigation";
import { currentUser } from "@/lib/auth";
import { AuthForm } from "@/components/auth-form";
import { Brand, Icon } from "@/components/icons";
import { appConfig } from "@/lib/app-config";
export const dynamic = "force-dynamic";
export default async function Home() {
  if (await currentUser()) redirect("/dashboard");
  const local = appConfig().mode === "emulator";
  return (
    <main className="auth-layout">
      <section className="auth-story">
        <Brand />
        <div className="story-body">
          <span className="pill light">EL CONCIERGE DE TU HOTEL</span>
          <h2>
            Más tiempo para{" "}
            <br />
            recibir.
            <br />
            <em>Menos para repetir.</em>
          </h2>
          <p>
            Ayuda a tus huéspedes a resolver dudas sobre el desayuno, los
            horarios y los servicios del hotel durante su estancia.
          </p>
          <div className="story-chat">
            <div className="story-chat-head">
              <span className="deni-avatar">d</span>
              <span>
                <strong>Deni</strong>
                <small>Concierge del hotel</small>
              </span>
            </div>
            <div className="bubble guest">¿Hasta qué hora puedo desayunar?</div>
            <div className="bubble deni">
              El desayuno se sirve de 7:30 a 10:30 en la planta baja. ¡Que lo
              disfrutes!
            </div>
            <span className="example-caption">
              Ejemplo con información ficticia
            </span>
          </div>
        </div>
        <div className="story-footer">
          <Icon name="book" size={18} />
          La información de tu hotel. Siempre a mano.
        </div>
      </section>
      <section className="auth-content">
        <div className="local-badge">{local ? "Entorno de prueba local" : "Entorno de pruebas"}</div>
        <AuthForm local={local} />
        <footer>HeyDeni · Hecho para la hospitalidad.</footer>
      </section>
    </main>
  );
}
