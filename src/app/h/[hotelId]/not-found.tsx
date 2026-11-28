import { Brand } from "@/components/icons";
import styles from "./guest.module.css";

export default function GuestPageUnavailable() {
  return (
    <main className={styles.shell}>
      <header className={styles.brand}>
        <Brand />
      </header>
      <div className={styles.hero}>
        <h1>Página no disponible</h1>
        <p>Pide en recepción el enlace actualizado de tu hotel.</p>
      </div>
    </main>
  );
}
