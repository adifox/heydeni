import { processOneImport } from "../src/lib/import-jobs";
import { localConfig } from "../src/lib/local-config";
localConfig();
let stopping = false;
for (const signal of ["SIGINT", "SIGTERM"])
  process.on(signal, () => {
    stopping = true;
  });
while (!stopping) {
  try {
    await processOneImport();
  } catch {
    /* El siguiente ciclo recupera la conexión o trabajos pendientes; no registrar PII. */
  }
  if (!stopping) await new Promise((resolve) => setTimeout(resolve, 1000));
}
process.exit(0);
