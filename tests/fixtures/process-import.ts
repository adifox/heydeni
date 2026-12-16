// Solo lo ejecutan los tests: descarga inyectada, sin red ni secretos persistentes.
import { processOneImport } from "../../src/lib/import-jobs";
import { firebase } from "../../src/lib/firebase";
import { readKnowledge, saveInformation } from "../../src/lib/knowledge";
import { crawlHotel } from "../../src/lib/importer/crawl";
import type { ImportJob } from "../../src/lib/information";
const [jobId, scenario] = process.argv.slice(2);
const profile = scenario === "profile-first"
  ? { name: "Hotel Brisa", email: "recepcion@brisa.example.test", image: "brisa.jpg" }
  : scenario === "profile-refresh"
    ? { name: "Hotel Brisa Renovado", email: "reservas@brisa.example.test", image: "brisa-nueva.jpg" }
    : null;
if (!jobId) throw new Error("Se necesita un trabajo de prueba.");
const ref = firebase().db.collection("imports").doc(jobId);
const job = (await ref.get()).data() as ImportJob;
if (!job) throw new Error("Trabajo de prueba no disponible.");
if (scenario === "recover")
  await ref.update({
    status: "running",
    leaseUntil: Date.now() - 1,
    attempts: 1,
  });
await processOneImport(async (url) => {
  if (scenario === "concurrent") {
    const current = await readKnowledge(job.requestedBy, job.hotelId);
    await saveInformation(job.requestedBy, job.hotelId, current.revision, {
      ...current.values,
      address: "Dirección manual conservada",
    });
  }
  return crawlHotel(url, async (target) => {
    const robots = target.endsWith("/robots.txt");
    return {
      url: target,
      status: 200,
      contentType: robots ? "text/plain" : "text/html",
      body: Buffer.from(
        robots
          ? "User-agent: *\nAllow: /"
          : profile
            ? `<meta property="og:image" content="https://images.example.com/${profile.image}"><h1>${profile.name}</h1><a href="mailto:${profile.email}">Recepción</a>`
          : scenario === "guest-questions"
            ? '<h1>Hotel de prueba</h1><a href="mailto:recepcion@horizonte.example.test">Recepción</a>' +
              [
                ["Restaurante Terra", "Restaurante con vistas al jardín."],
                ["Gimnasio exterior", "Gimnasio al aire libre para adultos."],
                ["Pools", "We have a heated pool in winter."],
                ["24-Hour reception", "Available day and night."],
                ["Wi-Fi common area", "Free connection in the rooms and common areas."],
                ["Alquiler de bicicletas", "Bicicletas disponibles."],
                ["Bicycle rental", "Bicycles available for hire."],
                ["Lavandería", "Servicio disponible para huéspedes."],
                ["Laundry", "Laundry is available for guests."],
              ].map(([title, detail]) => `<article class="service-item"><h3 class="service-title">${title}</h3><p>${detail}</p></article>`).join("")
            : scenario === "inventory"
            ? '<h1>Hotel de prueba</h1><article class="service-item"><h3 class="service-title">Laundry</h3><p>Self-service laundry with an extra charge.</p></article><article class="service-item"><h3 class="service-title">Bicycle rental</h3><p>Bicycles are available at reception.</p></article><p>Access to NOVA FITNESS CLUB at the adjoining Hotel B is complimentary for Adults Only guests and has a reduced rate for family-area guests.</p>' +
              Array.from(
                { length: 5 },
                (_, i) =>
                  `<div class="faq-item"><span class="faq-question">Question ${i + 1}?</span><p class="faq-answer">Answer ${i + 1} with its complete condition.</p></div>`,
              ).join("")
            : target.endsWith("/contacto")
              ? scenario === "conflict"
                ? "<p>Desayuno de 8:00 a 11:00.</p>"
                : "<p>Salida antes de las 12:00.</p>"
              : '<h1>Hotel de prueba</h1><p>Desayuno de 7:00 a 10:00.</p><p>El desayuno se sirve en el salón.</p><a href="/contacto">Contacto</a>' +
                (scenario === "onboarding"
                  ? '<a href="mailto:recepcion@horizonte.example.test">Recepción</a>'
                  : ""),
      ),
    };
  });
}, jobId);
if (scenario === "profile-first")
  await ref.update({ createdAt: new Date(Date.now() - 61_000).toISOString() });
await firebase().db.terminate();
