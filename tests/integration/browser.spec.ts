import { test, expect, type Page } from "@playwright/test";
import { randomBytes, randomUUID } from "node:crypto";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { pdfDocument } from "../fixtures/hotel-documents";

function sectionLink(page: Page, name: string) {
  return page.getByRole("navigation", { name: "Secciones del dashboard" })
    .getByRole("link", { name, exact: true });
}

test("Mi espacio muestra una sección y conserva la edición al volver", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  await page.getByRole("button", { name: "Entrar con un hotel de ejemplo" }).click();
  const information = sectionLink(page, "Información del hotel");
  const guestPage = sectionLink(page, "Página y QR");
  const chat = sectionLink(page, "Probar Deni");
  const name = page.getByLabel("Nombre del hotel", { exact: true });
  const hotelHeading = page
    .getByRole("region", { name: "Cabecera del hotel" })
    .getByRole("heading", { name: "Hotel Brisa", exact: true });
  const panel = page.getByRole("region", { name: "Página para huéspedes" });
  const conversation = page.getByLabel("Conversación de prueba");

  await expect(information).toHaveAttribute("aria-current", "location");
  await expect(hotelHeading).toBeVisible();
  await expect(panel).toBeHidden();
  await expect(conversation).toBeHidden();
  await name.fill("Hotel Brisa por revisar");

  await guestPage.click();
  await expect(page).toHaveURL(/#pagina-huespedes$/);
  await expect(guestPage).toHaveAttribute("aria-current", "location");
  await expect(hotelHeading).toBeVisible();
  await expect(panel).toBeVisible();
  await expect(name).toBeHidden();
  await expect(conversation).toBeHidden();

  await chat.click();
  await expect(chat).toHaveAttribute("aria-current", "location");
  await expect(hotelHeading).toBeVisible();
  await expect(conversation).toBeVisible();
  await expect(panel).toBeHidden();
  await expect(name).toBeHidden();
  await page.goBack();
  await expect(panel).toBeVisible();
  await information.click();
  await expect(name).toBeVisible();
  await expect(name).toHaveValue("Hotel Brisa por revisar");
});

test("página para huéspedes y QR estables, con datos aprobados y acceso revocable", async ({
  page,
  browser,
  baseURL,
}, testInfo) => {
  await page.goto("/");
  await page
    .getByRole("button", { name: "Entrar con un hotel de ejemplo" })
    .click();
  await sectionLink(page, "Página y QR").click();
  const panel = page.getByRole("region", { name: "Página para huéspedes" });
  await expect(panel.getByRole("status")).toHaveText("Página oculta");
  await panel
    .getByRole("button", { name: "Activar página", exact: true })
    .click();
  await expect(panel.getByRole("status")).toHaveText("Página activa");
  const path = (await panel
    .getByRole("link", { name: "Abrir página" })
    .getAttribute("href"))!;
  const hotelId = path.split("/").at(-1)!;
  const address = "Dirección de prueba del hotel";
  const endpoint = `/api/hotels/${hotelId}/knowledge`;
  const knowledge = (await (await page.request.get(endpoint)).json()).knowledge;
  const save = await page.request.put(endpoint, {
    headers: { Origin: baseURL! },
    data: {
      revision: knowledge.revision,
      values: {
        ...knowledge.values,
        name: "Hotel Brisa renovado",
        address,
        checkOut: "11:30",
        additionalInfo: "Marcador interno de prueba",
      },
    },
  });
  expect(save.status()).toBe(200);

  const visitor = await browser.newPage({
    viewport: { width: 360, height: 800 },
    baseURL,
  });
  try {
    await visitor.goto(path);
    await expect(
      visitor.getByRole("heading", { name: "Hotel Brisa", exact: true }),
    ).toBeVisible();
    await expect(visitor.getByText(address)).toHaveCount(0);
    await expect(visitor.getByText("Hasta las 11:30")).toHaveCount(0);
    await expect(
      visitor.getByRole("link", { name: "Escribir a recepción" }),
    ).toHaveAttribute(
      "href",
      `mailto:${knowledge.published.values.receptionEmail}`,
    );
    const whatsapp = visitor.getByRole("link", {
      name: "Hablar con Deni por WhatsApp",
    });
    const number = process.env.WHATSAPP_CONTACT_NUMBER;
    if (number) {
      const link = new URL((await whatsapp.getAttribute("href"))!);
      expect(link.origin).toBe("https://wa.me");
      expect(link.pathname).toBe(`/${number}`);
      expect(link.searchParams.get("text")).toContain(`Ref: ${hotelId}`);
    } else {
      await expect(whatsapp).toHaveCount(0);
      await expect(
        visitor.getByText(/El chat por WhatsApp aún no está disponible/),
      ).toBeVisible();
    }

    const revision = (await save.json()).knowledge.revision;
    expect(
      (
        await page.request.post(`${endpoint}/publish`, {
          headers: { Origin: baseURL! },
          data: { revision, confirmed: true },
        })
      ).status(),
    ).toBe(200);
    await visitor.reload();
    await expect(
      visitor.getByRole("heading", { name: "Hotel Brisa renovado" }),
    ).toBeVisible();
    await expect(visitor.getByText(address)).toBeVisible();
    await expect(visitor.getByText("Hasta las 11:30")).toBeVisible();
    expect(await visitor.locator("body").innerText()).not.toContain(
      "Marcador interno de prueba",
    );
    expect(
      await visitor.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);

    await panel.getByRole("link", { name: "Ver tarjeta y QR" }).click();
    await expect(
      page.getByRole("heading", { name: "Hotel Brisa renovado" }),
    ).toBeVisible();
    await expect(
      page.getByRole("link", {
        name: new URL(path, baseURL).href,
        exact: true,
      }),
    ).toBeVisible();
    const downloadPromise = page.waitForEvent("download");
    await page.getByRole("link", { name: "Descargar QR" }).click();
    const download = await downloadPromise;
    expect(download.suggestedFilename()).toBe("heydeni-qr.png");
    await download.saveAs(testInfo.outputPath("qr.png"));
    await page.pdf({
      path: testInfo.outputPath("tarjeta.pdf"),
      preferCSSPageSize: true,
    });
    await page.getByRole("link", { name: "Volver al dashboard" }).click();
    await expect(
      panel.getByRole("link", { name: "Abrir página" }),
    ).toHaveAttribute("href", path);
    await panel.getByRole("button", { name: "Ocultar página" }).click();
    await expect(panel.getByRole("status")).toHaveText("Página oculta");
    expect((await visitor.reload())?.status()).toBe(404);
    await expect(
      visitor.getByRole("heading", { name: "Página no disponible" }),
    ).toBeVisible();
  } finally {
    await visitor.close();
  }
});

async function importFixture(jobId: string, origin: string, scenario: string) {
  await promisify(execFile)(
    process.execPath,
    [
      "--conditions=react-server",
      "--import",
      "tsx",
      "tests/fixtures/process-import.ts",
      jobId,
      scenario,
    ],
    {
      env: {
        ...process.env,
        HEYDENI_TEST: "1",
        FIREBASE_PROJECT_ID: "demo-heydeni",
        FIREBASE_AUTH_EMULATOR_HOST: process.env.FIREBASE_AUTH_EMULATOR_HOST ?? "127.0.0.1:9099",
        FIRESTORE_EMULATOR_HOST: process.env.FIRESTORE_EMULATOR_HOST ?? "127.0.0.1:8080",
        APP_ORIGIN: origin,
      },
      timeout: 15000,
    },
  );
}

test("completa una pregunta de huésped tras importar y Deni la usa al publicar", async ({ page, baseURL }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  await page.getByRole("button", { name: "Entrar con un hotel de ejemplo" }).click();
  await page.locator(".hotel-switcher > summary").click();
  await page.getByRole("link", { name: "Añadir hotel", exact: true }).click();
  await page.getByLabel("Web del hotel").fill("https://hotel.example.com/terra/");
  const queued = page.waitForResponse((response) =>
    response.url().endsWith("/imports") && response.request().method() === "POST",
  );
  await page.getByRole("button", { name: "Conectar e importar" }).click();
  const response = await queued;
  expect(response.status()).toBe(202);
  const { job } = await response.json();
  await expect(page.getByText(/Puedes cerrar esta página/)).toHaveCount(0);
  await importFixture(job.id, baseURL!, "guest-questions");

  const tab = page.getByRole("button", { name: /Preguntas por completar/ });
  await tab.click();
  const question = "¿Qué horario tiene «Restaurante Terra»?";
  const reply = "De 18:00 a 22:00.";
  const restaurantGroup = page.locator(".guest-questions details").filter({ hasText: "Restaurante Terra" });
  const restaurantSummary = restaurantGroup.locator("summary");
  if ((await restaurantGroup.getAttribute("open")) === null) await restaurantSummary.click();
  await page.getByLabel(question, { exact: true }).fill(reply);
  await expect(page.locator(".guest-questions summary").filter({ hasText: "Gimnasio exterior" })).toBeVisible();
  const pool = page.locator(".guest-questions details").filter({ has: page.locator("summary", { hasText: "Pools" }) });
  await expect(pool).toContainText("¿Cuál es el horario de las piscinas?");
  await expect(pool).not.toContainText("¿Hay alguna piscina climatizada?");
  await expect(page.locator(".guest-questions summary").filter({ hasText: /24-Hour reception|Wi-Fi common area/ })).toHaveCount(0);
  await expect(page.locator(".guest-questions summary").filter({ hasText: /Alquiler de bicicletas|Bicycle rental/ })).toHaveCount(1);
  await expect(page.getByText("¿Hay que reservar las bicicletas de alquiler con antelación?", { exact: true })).toHaveCount(1);
  await expect(page.locator(".guest-questions summary").filter({ hasText: /Lavandería|Laundry/ })).toHaveCount(1);
  await expect(page.getByText("¿Usar la lavandería tiene coste adicional?", { exact: true })).toHaveCount(1);
  const save = page.getByRole("button", { name: "Guardar borrador" });
  await save.click();
  const form = page.locator("form").filter({ has: save });
  await expect(form.getByRole("status").filter({ hasText: "Borrador guardado" })).toBeInViewport();
  expect((await (await page.request.get(`/api/hotels/${job.hotelId}/knowledge`)).json()).knowledge.published).toBeNull();

  await page.getByRole("checkbox", { name: /He revisado la ficha/ }).check();
  await page.getByRole("button", { name: "Publicar información" }).click();
  await expect(page.getByText("Información revisada y publicada para Deni.")).toBeVisible();
  await sectionLink(page, "Probar Deni").click();
  await page.getByLabel("Pregunta para Deni").fill(question);
  await page.getByRole("button", { name: "Enviar", exact: true }).click();
  await expect(page.getByLabel("Conversación de prueba")).toContainText(reply);
});

test("importa un documento PDF y Deni usa el dato tras publicarlo", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  await page.getByRole("button", { name: "Entrar con un hotel de ejemplo" }).click();
  await page.getByText("Importar documento", { exact: true }).click();
  const question = "¿A qué hora abre la terraza?";
  const answer = "La terraza abre de 17:00 a 21:00.";
  await page.getByLabel("Documento del hotel").setInputFiles({
    name: "guia-del-hotel.pdf",
    mimeType: "application/pdf",
    buffer: pdfDocument([question, answer]),
  });
  await page.getByRole("button", { name: "Añadir al borrador" }).click();
  await expect(page.getByText(/Documento importado/)).toBeVisible();
  await page.getByRole("button", { name: "Preguntas frecuentes", exact: true }).click();
  const item = page.locator(".knowledge-item").filter({ hasText: question });
  await expect(item).toContainText(answer);
  await item.getByText("Ver fuentes (1)").click();
  await expect(item.getByText("guia-del-hotel.pdf · Página 1")).toBeVisible();
  await page.getByRole("checkbox", { name: /He revisado la ficha/ }).check();
  await page.getByRole("button", { name: "Publicar información" }).click();
  await expect(page.getByText("Información revisada y publicada para Deni.")).toBeVisible();
  await sectionLink(page, "Probar Deni").click();
  await page.getByLabel("Pregunta para Deni").fill(question);
  await page.getByRole("button", { name: "Enviar", exact: true }).click();
  await expect(page.getByLabel("Conversación de prueba")).toContainText(answer);
});

test("gestiona tres hoteles desde el selector y conserva la ficha, el chat y el QR de cada uno", async ({
  page,
  baseURL,
}) => {
  await page.goto("/");
  await page
    .getByRole("button", { name: "Entrar con un hotel de ejemplo" })
    .click();
  await expect(
    page.getByLabel("Nombre del hotel", { exact: true }),
  ).toHaveValue("Hotel Brisa");
  const summary = page.locator(".hotel-switcher > summary");
  const options = page.getByRole("navigation", {
    name: "Hoteles de tu cuenta",
  });
  await sectionLink(page, "Página y QR").click();
  const panel = page.getByRole("region", { name: "Página para huéspedes" });
  await panel
    .getByRole("button", { name: "Activar página", exact: true })
    .click();
  const brisaUrl = await panel
    .getByRole("link", { name: "Abrir página" })
    .getAttribute("href");
  await sectionLink(page, "Probar Deni").click();
  const chat = page.getByLabel("Conversación de prueba");
  await page
    .getByLabel("Pregunta para Deni")
    .fill("¿A qué hora es el desayuno?");
  await page.getByRole("button", { name: "Enviar", exact: true }).click();
  await expect(chat).toContainText("07:30 a 10:30");

  async function addHotel(website: string) {
    await summary.click();
    await options
      .getByRole("link", { name: "Añadir hotel", exact: true })
      .click();
    await expect(
      page.getByRole("heading", { name: "Añade otro hotel." }),
    ).toBeVisible();
    await page.getByLabel("Web del hotel").fill(website);
    const queued = page.waitForResponse(
      (response) =>
        response.url().endsWith("/imports") &&
        response.request().method() === "POST",
    );
    await page.getByRole("button", { name: "Conectar e importar" }).click();
    const response = await queued;
    expect(response.status()).toBe(202);
    await expect(
      page.getByRole("heading", { name: "Deni está conociendo tu hotel" }),
    ).toBeVisible();
    return (await response.json()).job as { id: string; hotelId: string };
  }

  const second = await addHotel("https://hotel.example.com/costa/");
  const third = await addHotel("https://hotel.example.com/playa/");
  await expect(page).toHaveURL(new RegExp(`hotel=${third.hotelId}$`));
  await page.setViewportSize({ width: 390, height: 844 });
  await summary.click();
  await expect(options.getByRole("link")).toHaveCount(4);
  await options
    .getByRole("link", { name: "hotel.example.com/costa", exact: true })
    .click();
  await expect(page).toHaveURL(new RegExp(`hotel=${second.hotelId}$`));
  await expect(
    page.getByRole("heading", { name: "Deni está conociendo tu hotel" }),
  ).toBeVisible();
  await importFixture(second.id, baseURL!, "onboarding");
  await expect(
    page.getByLabel("Nombre del hotel", { exact: true }),
  ).toHaveValue("Hotel de prueba");
  await sectionLink(page, "Probar Deni").click();
  await expect(chat).toBeVisible();
  await expect(chat).not.toContainText("07:30 a 10:30");
  const endpoint = `/api/hotels/${second.hotelId}/knowledge`;
  const { knowledge } = await (await page.request.get(endpoint)).json();
  expect(
    (
      await page.request.post(`${endpoint}/publish`, {
        headers: { Origin: baseURL! },
        data: { revision: knowledge.revision, confirmed: true },
      })
    ).status(),
  ).toBe(200);
  await page.reload();
  await sectionLink(page, "Página y QR").click();
  await panel
    .getByRole("button", { name: "Activar página", exact: true })
    .click();
  await panel.getByRole("link", { name: "Ver tarjeta y QR" }).click();
  await expect(
    page.getByRole("link", {
      name: new URL(`/h/${second.hotelId}`, baseURL).href,
      exact: true,
    }),
  ).toBeVisible();
  await page.getByRole("link", { name: "Volver al dashboard" }).click();
  await expect(page).toHaveURL(
    new RegExp(`hotel=${second.hotelId}#pagina-huespedes$`),
  );

  await summary.click();
  await options.getByRole("link", { name: "Hotel Brisa", exact: true }).click();
  await expect(
    page.getByLabel("Nombre del hotel", { exact: true }),
  ).toHaveValue("Hotel Brisa");
  await sectionLink(page, "Página y QR").click();
  await expect(
    panel.getByRole("link", { name: "Abrir página" }),
  ).toHaveAttribute("href", brisaUrl!);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
});

for (const hostname of ["127.0.0.1", "localhost"]) {
  test(`el hotel de ejemplo funciona desde ${hostname}`, async ({
    page,
    baseURL,
  }) => {
    const url = new URL(baseURL!);
    url.hostname = hostname;
    await page.goto(url.origin);
    await page
      .getByRole("button", { name: "Entrar con un hotel de ejemplo" })
      .click();
    await expect(page).toHaveURL(`${url.origin}/dashboard`);
    await expect(
      page.getByLabel("Nombre del hotel", { exact: true }).first(),
    ).toHaveValue("Hotel Brisa");
    await sectionLink(page, "Probar Deni").click();
    await page
      .getByLabel("Pregunta para Deni")
      .fill("¿A qué hora es el desayuno?");
    await page.getByRole("button", { name: "Enviar", exact: true }).click();
    await expect(page.getByLabel("Conversación de prueba")).toContainText(
      "07:30 a 10:30",
    );
  });
}

test("el botón de ejemplo muestra el error concreto del servidor", async ({
  page,
}) => {
  await page.goto("/");
  await page.route("**/api/auth/demo", (route) =>
    route.fulfill({
      status: 429,
      contentType: "application/json",
      body: JSON.stringify({
        error: "Demasiados intentos. Espera un minuto y vuelve a probar.",
      }),
    }),
  );
  await page
    .getByRole("button", { name: "Entrar con un hotel de ejemplo" })
    .click();
  await expect(
    page.getByRole("alert").filter({ hasText: "Demasiados intentos" }),
  ).toHaveText("Demasiados intentos. Espera un minuto y vuelve a probar.");
  await expect(
    page.getByRole("button", { name: "Entrar con un hotel de ejemplo" }),
  ).toBeEnabled();
});

test("el acceso muestra progreso hasta que se abre el dashboard", async ({ page, baseURL }) => {
  const email = `login-${randomUUID()}@example.test`;
  const password = randomBytes(24).toString("hex");
  const registration = await page.request.post("/api/auth/register", {
    headers: { Origin: baseURL! },
    data: { email, password },
  });
  expect(registration.ok()).toBe(true);
  await page.context().clearCookies();
  await page.goto("/");
  await page.getByRole("button", { name: "Iniciar sesión", exact: true }).click();
  await page.getByLabel("Email de trabajo").fill(email);
  await page.getByLabel("Contraseña").fill("contraseña-incorrecta");
  const submit = page.getByRole("button", { name: "Entrar a mi hotel" });
  await submit.click();
  await expect(
    page.getByRole("alert").filter({ hasText: "Comprueba tu email y contraseña" }),
  ).toBeVisible();
  await expect(submit).toBeEnabled();

  const authentication = Promise.withResolvers<void>();
  const dashboard = Promise.withResolvers<void>();
  let openingButtonDisabled = false;
  await page.exposeFunction("recordDashboardProgress", (disabled: boolean) => {
    openingButtonDisabled = disabled;
  });
  await page.evaluate(() => {
    const button = document.querySelector<HTMLButtonElement>(".auth-panel form button")!;
    const observer = new MutationObserver(() => {
      if (button.textContent !== "Abriendo tu espacio…") return;
      observer.disconnect();
      const report = (window as typeof window & {
        recordDashboardProgress?: (disabled: boolean) => Promise<void>;
      }).recordDashboardProgress;
      void report?.(button.disabled);
    });
    observer.observe(button, { childList: true, characterData: true, subtree: true });
  });
  await page.route("**/api/auth/login", async (route) => {
    await authentication.promise;
    await route.continue();
  });
  await page.route("**/dashboard", async (route) => {
    await dashboard.promise;
    await route.continue();
  });
  try {
    await page.getByLabel("Contraseña").fill(password);
    await submit.click();
    await expect(page.getByRole("button", { name: "Iniciando sesión…" })).toBeDisabled();
    authentication.resolve();
    await expect.poll(() => openingButtonDisabled).toBe(true);
  } finally {
    authentication.resolve();
    dashboard.resolve();
  }
  await expect(page).toHaveURL("/dashboard");
  await expect(page.getByLabel("Web del hotel")).toBeVisible();
});

test("registro, hotel, aprobación, prueba de Deni y cierre de sesión", async ({
  page,
  baseURL,
}) => {
  await page.setViewportSize({ width: 1440, height: 1050 });
  await page.goto("/");
  await page
    .getByLabel("Email de trabajo")
    .fill(`browser-${randomUUID()}@example.test`);
  await page.getByLabel("Contraseña").fill(randomBytes(24).toString("hex"));
  await page.getByRole("button", { name: "Crear mi cuenta" }).click();
  await expect(page).toHaveURL(/dashboard/);
  await expect(
    page.getByLabel("Nombre del hotel", { exact: true }),
  ).toHaveCount(0);
  await expect(
    page.getByLabel("Email de recepción", { exact: true }),
  ).toHaveCount(0);
  await page.getByLabel("Web del hotel").fill("https://horizonte.example.com");
  const queued = page.waitForResponse(
    (response) =>
      response.url().endsWith("/imports") &&
      response.request().method() === "POST",
  );
  await page.getByRole("button", { name: "Conectar e importar" }).click();
  const queuedResponse = await queued;
  expect(queuedResponse.status()).toBe(202);
  const job = (await queuedResponse.json()).job;
  await expect(
    page.getByRole("heading", { name: "Deni está conociendo tu hotel" }),
  ).toBeVisible();
  await expect(
    page.getByLabel("Nombre del hotel", { exact: true }),
  ).toHaveCount(0);
  await expect(page.getByLabel("Apartados de la ficha")).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "Publicar información" }),
  ).toHaveCount(0);
  await expect(page.getByLabel("Conversación de prueba")).toHaveCount(0);
  await page.reload();
  await expect(
    page.getByRole("status").filter({ hasText: "Preparando la lectura" }),
  ).toBeVisible();
  await expect(
    page.getByLabel("Nombre del hotel", { exact: true }),
  ).toHaveCount(0);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await expect(page.locator(".import-deni")).toHaveCSS(
    "animation-name",
    "none",
  );
  await page.screenshot({
    path: "test-results/heydeni-import-desktop.png",
    fullPage: true,
  });
  await page.setViewportSize({ width: 390, height: 844 });
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth,
    ),
  ).toBe(false);
  await page.screenshot({
    path: "test-results/heydeni-import-mobile.png",
    fullPage: true,
  });
  await page.setViewportSize({ width: 1440, height: 1050 });
  await importFixture(job.id, baseURL!, "onboarding");
  await expect(
    page.getByLabel("Nombre del hotel", { exact: true }),
  ).toHaveValue("Hotel de prueba");
  await expect(
    page.getByRole("heading", { name: "Deni está conociendo tu hotel" }),
  ).toHaveCount(0);
  await expect(page.getByLabel("Apartados de la ficha")).toBeVisible();
  await expect(
    page.getByText("Empieza por la web de tu hotel", { exact: true }),
  ).toHaveCount(0);
  await expect(
    page.getByRole("group", { name: "Fuentes de información" }).getByRole("status"),
  ).toContainText("páginas consultadas");
  await expect(
    page
      .locator(".import-source")
      .getByRole("link", { name: "horizonte.example.com", exact: true }),
  ).toHaveAttribute("href", "https://horizonte.example.com");
  await expect(
    page.getByRole("button", { name: "Actualizar desde la web", exact: true }),
  ).toBeVisible();
  await expect(page.locator(".import-status")).toHaveCount(0);
  await page
    .locator("#contenido")
    .screenshot({ path: "test-results/heydeni-review-compact-desktop.png" });
  await page.setViewportSize({ width: 390, height: 844 });
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth,
    ),
  ).toBe(false);
  await page.getByText("Cambiar web", { exact: true }).click();
  await expect(page.getByLabel("Web del hotel")).toBeVisible();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth,
    ),
  ).toBe(false);
  await page.getByText("Cambiar web", { exact: true }).click();
  await page
    .locator("#contenido")
    .screenshot({ path: "test-results/heydeni-review-compact-mobile.png" });
  await page.setViewportSize({ width: 1440, height: 1050 });
  await expect(
    page
      .getByRole("region", { name: "Cabecera del hotel" })
      .getByRole("heading"),
  ).toHaveText("Hotel de prueba");
  await expect(
    page.getByLabel("Email de recepción", { exact: true }),
  ).toHaveValue("recepcion@horizonte.example.test");
  await page
    .getByLabel("Nombre del hotel", { exact: true })
    .fill("Hotel Horizonte ficticio");
  await page.getByRole("button", { name: "Guardar borrador" }).click();
  await expect(
    page
      .getByRole("region", { name: "Cabecera del hotel" })
      .getByRole("heading"),
  ).toHaveText("Hotel Horizonte ficticio");
  await expect(
    page.getByRole("heading", { name: "El perfil de tu hotel" }),
  ).toHaveCount(0);
  await expect(
    page.getByRole("heading", { name: "Información del hotel", exact: true }),
  ).toHaveCount(1);
  await expect(
    page.getByRole("button", { name: "Guardar perfil" }),
  ).toHaveCount(0);
  await page.getByText("Cambiar web", { exact: true }).click();
  await page
    .getByLabel("Web del hotel")
    .fill("https://nuevo-horizonte.example.test");
  await page.getByRole("button", { name: "Guardar web", exact: true }).click();
  await expect(
    page.getByRole("status").filter({ hasText: "Web actualizada" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Desayuno", exact: true }).click();
  await page.getByLabel("Inicio del desayuno").fill("08:00");
  await page.getByLabel("Fin del desayuno").fill("10:30");
  await page.getByLabel("Dónde se sirve el desayuno").fill("el salón");
  await page.getByRole("button", { name: "Guardar borrador" }).click();
  await expect(
    page.getByRole("status").filter({ hasText: "Borrador guardado" }),
  ).toBeVisible();
  await page.getByLabel("He revisado la ficha").check();
  await page.getByRole("button", { name: "Publicar información" }).click();
  await expect(
    page.getByRole("status").filter({ hasText: "publicada" }),
  ).toBeVisible();
  await sectionLink(page, "Probar Deni").click();
  await page
    .getByLabel("Pregunta para Deni")
    .fill("¿Hasta qué hora hay desayuno?");
  await page.getByRole("button", { name: "Enviar", exact: true }).click();
  await expect(page.getByLabel("Conversación de prueba")).toContainText(
    "El desayuno se sirve de 08:00 a 10:30",
  );
  await page
    .getByLabel("Pregunta para Deni")
    .fill("¿Se puede reservar una habitación?");
  await page.getByRole("button", { name: "Enviar", exact: true }).click();
  await expect(page.getByLabel("Conversación de prueba")).toContainText(
    "recepcion@horizonte.example.test",
  );
  await page.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" }));
  await page.screenshot({ path: "test-results/heydeni-dashboard.png" });
  await page.reload();
  await sectionLink(page, "Información del hotel").click();
  await expect(
    page.getByLabel("Nombre del hotel", { exact: true }).first(),
  ).toHaveValue("Hotel Horizonte ficticio");
  await page.getByText("Cambiar web", { exact: true }).click();
  await expect(page.getByLabel("Web del hotel")).toHaveValue(
    "https://nuevo-horizonte.example.test",
  );
  await page.getByRole("button", { name: "Desayuno", exact: true }).click();
  await expect(page.getByLabel("Inicio del desayuno")).toHaveValue("08:00");
  await expect(page.getByLabel("Fin del desayuno")).toHaveValue("10:30");
  await page.getByLabel("Cerrar sesión").click();
  await expect(page).toHaveURL("/");
  await page.goto("/dashboard");
  await expect(page).toHaveURL("/");
});

test("la reimportación muestra el estado en curso y recupera la ficha anterior si falla", async ({
  page,
}) => {
  await page.goto("/");
  await page
    .getByRole("button", { name: "Entrar con un hotel de ejemplo" })
    .click();
  await expect(
    page.getByLabel("Nombre del hotel", { exact: true }),
  ).toHaveValue("Hotel Brisa");
  let failed = false;
  let previousKnowledge: unknown;
  await page.route("**/api/hotels/*/imports", async (route) => {
    const endpoint = new URL(route.request().url()).pathname.replace(
      /\/imports$/,
      "",
    );
    if (route.request().method() === "POST") {
      previousKnowledge = (await (await page.request.get(endpoint)).json())
        .knowledge;
    }
    const job = {
      id: "test-import-progress",
      hotelId: endpoint.split("/").at(-1),
      status:
        route.request().method() === "POST"
          ? "queued"
          : failed
            ? "failed"
            : "running",
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      pagesRead: 0,
      warnings: [],
      error: failed ? "No se ha podido consultar la web de prueba." : null,
      applied: false,
    };
    await route.fulfill({
      status: route.request().method() === "POST" ? 202 : 200,
      contentType: "application/json",
      body: JSON.stringify({ job, knowledge: previousKnowledge }),
    });
  });
  await page
    .getByRole("button", { name: "Importar desde la web", exact: true })
    .click();
  await expect(
    page
      .getByRole("status")
      .filter({ hasText: "Recopilando la información del hotel" }),
  ).toBeVisible();
  await expect(
    page.getByLabel("Nombre del hotel", { exact: true }),
  ).toHaveCount(0);
  await expect(page.getByLabel("Conversación de prueba")).toHaveCount(0);
  failed = true;
  await expect(
    page
      .getByRole("status")
      .filter({ hasText: "No se ha podido consultar la web de prueba" }),
  ).toBeVisible();
  await expect(
    page.getByLabel("Nombre del hotel", { exact: true }),
  ).toHaveValue("Hotel Brisa");
  await expect(
    page.getByRole("button", { name: "Importar desde la web", exact: true }),
  ).toBeEnabled();
  await sectionLink(page, "Probar Deni").click();
  await expect(page.getByLabel("Conversación de prueba")).toBeVisible();
});

test("actualizar desde la web propone otro nombre y correo y refresca la foto", async ({ page, baseURL }) => {
  await page.route("https://images.example.com/brisa*.jpg", (route) => route.fulfill({
    contentType: "image/svg+xml",
    body: '<svg xmlns="http://www.w3.org/2000/svg" width="640" height="320"/>',
  }));
  await page.goto("/");
  await page.getByRole("button", { name: "Entrar con un hotel de ejemplo" }).click();
  await page.getByRole("button", { name: "Cambiar web" }).click();
  await page.getByLabel("Web del hotel", { exact: true }).fill("https://hotel.example.com/brisa/");
  await page.getByRole("button", { name: "Guardar web" }).click();

  async function importWebsite(label: string, scenario: string) {
    const requested = page.waitForResponse((response) =>
      response.url().endsWith("/imports") && response.request().method() === "POST");
    await page.getByRole("button", { name: label, exact: true }).click();
    const response = await requested;
    expect(response.status()).toBe(202);
    await importFixture((await response.json()).job.id, baseURL!, scenario);
    return response.url();
  }

  const header = page.getByRole("region", { name: "Cabecera del hotel" });
  await importWebsite("Importar desde la web", "profile-first");
  await expect(header.getByRole("img")).toHaveAttribute("src", "https://images.example.com/brisa.jpg");
  const endpoint = await importWebsite("Actualizar desde la web", "profile-refresh");
  await expect(header.getByRole("img")).toHaveAttribute("src", "https://images.example.com/brisa-nueva.jpg");
  await expect(page.getByLabel("Nombre del hotel", { exact: true })).toHaveValue("Hotel Brisa");
  await expect(page.getByLabel("Email de recepción", { exact: true })).toHaveValue("recepcion@brisa.example.test");
  await page.getByRole("button", { name: "Usar Hotel Brisa Renovado" }).click();
  await page.getByRole("button", { name: "Usar reservas@brisa.example.test" }).click();
  await page.getByRole("button", { name: "Guardar borrador" }).click();
  await expect(header.getByRole("heading", { name: "Hotel Brisa Renovado" })).toBeVisible();
  const { knowledge } = await (await page.request.get(endpoint)).json();
  expect(knowledge.values.receptionEmail).toBe("reservas@brisa.example.test");
  expect(knowledge.sources.name[0].url).toBe("https://hotel.example.com/brisa/");
  expect(knowledge.published.values.name).toBe("Hotel Brisa");
  expect(knowledge.published.values.receptionEmail).toBe("recepcion@brisa.example.test");
});

test("un fallo al iniciar la importación conserva la ficha para completarla", async ({
  page,
  baseURL,
}) => {
  await page.request.post("/api/auth/register", {
    headers: { Origin: baseURL! },
    data: {
      email: `failed-import-${randomUUID()}@example.test`,
      password: randomBytes(24).toString("hex"),
    },
  });
  await page.route("**/api/hotels/*/imports", (route) =>
    route.fulfill({
      status: 400,
      contentType: "application/json",
      body: JSON.stringify({ error: "Web no disponible para importar." }),
    }),
  );
  await page.goto("/dashboard");
  await page.getByLabel("Web del hotel").fill("https://hotel.example.test");
  await page.getByRole("button", { name: "Conectar e importar" }).click();
  await expect(
    page.getByRole("alert").filter({ hasText: "Tu hotel se ha creado" }),
  ).toBeVisible();
  await expect(
    page.getByLabel("Nombre del hotel", { exact: true }),
  ).toHaveCount(0);
  await page
    .getByRole("button", { name: "Completar manualmente", exact: true })
    .click();
  await expect(
    page.getByLabel("Nombre del hotel", { exact: true }),
  ).toHaveValue("");
  await expect(
    page.getByLabel("Email de recepción", { exact: true }),
  ).toHaveValue("");
  await expect(
    page.getByRole("button", { name: "Importar desde la web", exact: true }),
  ).toBeEnabled();
  await page
    .getByLabel("Nombre del hotel", { exact: true })
    .fill("Hotel Manual");
  await page
    .getByLabel("Email de recepción", { exact: true })
    .fill("manual@example.test");
  await page.getByRole("button", { name: "Guardar borrador" }).click();
  await expect(
    page
      .getByRole("region", { name: "Cabecera del hotel" })
      .getByRole("heading"),
  ).toHaveText("Hotel Manual");
  await page.reload();
  await expect(
    page.getByLabel("Nombre del hotel", { exact: true }),
  ).toHaveValue("Hotel Manual");
});

test("ejemplo usable en móvil, sin desbordamiento ni conexiones externas", async ({
  page,
  baseURL,
}) => {
  const externalRequests: string[] = [];
  page.on("request", (request) => {
    if (!request.url().startsWith(baseURL!))
      externalRequests.push(request.url());
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  await page
    .getByRole("button", { name: "Entrar con un hotel de ejemplo" })
    .click();
  await expect(
    page.getByLabel("Nombre del hotel", { exact: true }).first(),
  ).toHaveValue("Hotel Brisa");
  await sectionLink(page, "Probar Deni").click();
  await page
    .getByLabel("Pregunta para Deni")
    .fill("¿A qué hora es el desayuno?");
  await page.getByRole("button", { name: "Enviar", exact: true }).click();
  await expect(page.getByLabel("Conversación de prueba")).toContainText(
    "07:30 a 10:30",
  );
  const hasOverflow = await page.evaluate(
    () => document.documentElement.scrollWidth > window.innerWidth,
  );
  expect(hasOverflow).toBe(false);
  expect(externalRequests).toEqual([]);
  await page.screenshot({
    path: "test-results/heydeni-mobile.png",
    fullPage: true,
  });
});

test("portada del hotel: guardar, persistir, aislamiento y foto no disponible", async ({
  page,
  playwright,
  baseURL,
}) => {
  const imageUrl = "https://images.example.com/hotel-cover.png";
  await page.route(imageUrl, (route) =>
    route.fulfill({
      contentType: "image/svg+xml",
      body: '<svg xmlns="http://www.w3.org/2000/svg" width="640" height="320"><rect width="640" height="320" fill="#317c6a"/></svg>',
    }),
  );
  let releaseInitialCover!: () => void;
  const initialCover = new Promise<void>((resolve) => {
    releaseInitialCover = resolve;
  });
  let firstCover = true;
  await page.route("**/api/hotels/*/cover", async (route) => {
    if (route.request().method() === "GET" && firstCover) {
      firstCover = false;
      await initialCover;
      await route.fulfill({
        contentType: "application/json",
        body: JSON.stringify({ imageUrl: null }),
      });
    } else await route.continue();
  });
  const coverRequest = page.waitForRequest((request) =>
    /\/api\/hotels\/[^/]+\/cover$/.test(new URL(request.url()).pathname),
  );
  await page.goto("/");
  await page
    .getByRole("button", { name: "Entrar con un hotel de ejemplo" })
    .click();
  const header = page.getByRole("region", { name: "Cabecera del hotel" });
  await expect(
    header.getByRole("heading", { name: "Hotel Brisa", exact: true }),
  ).toBeVisible();
  await header.getByRole("button", { name: "Añadir foto" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("URL de la foto").fill(imageUrl);
  await dialog.getByRole("button", { name: "Guardar foto" }).click();
  await expect(dialog).not.toBeVisible();
  await expect(
    header.getByRole("img", { name: "Vista de Hotel Brisa" }),
  ).toBeVisible();
  await expect
    .poll(() =>
      header
        .locator("img")
        .evaluate((image: HTMLImageElement) => image.naturalWidth),
    )
    .toBeGreaterThan(0);
  const lateResponse = page.waitForResponse(
    (response) =>
      /\/cover$/.test(new URL(response.url()).pathname) &&
      response.request().method() === "GET",
  );
  releaseInitialCover();
  await (await lateResponse).finished();
  await page.evaluate(
    () =>
      new Promise((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(resolve)),
      ),
  );
  await expect(header.locator("img")).toHaveAttribute("src", imageUrl);
  await page.reload();
  await expect(
    header.getByRole("button", { name: "Cambiar foto" }),
  ).toBeVisible();
  await expect(header.locator("img")).toHaveAttribute("src", imageUrl);
  const endpoint = new URL((await coverRequest).url()).pathname;
  const stranger = await playwright.request.newContext({
    baseURL,
    extraHTTPHeaders: { Origin: baseURL! },
  });
  expect((await stranger.get(endpoint)).status()).toBe(401);
  expect((await stranger.post("/api/auth/demo", { data: {} })).status()).toBe(
    200,
  );
  expect((await stranger.get(endpoint)).status()).toBe(404);
  expect(
    (await stranger.patch(endpoint, { data: { imageUrl } })).status(),
  ).toBe(404);
  await stranger.dispose();
  expect(
    (
      await page.request.patch(endpoint, {
        headers: { Origin: baseURL! },
        data: { imageUrl: "http://127.0.0.1/private.jpg" },
      })
    ).status(),
  ).toBe(400);
  expect(
    (
      await page.request.patch(endpoint, {
        headers: { Origin: "https://untrusted.example.com" },
        data: { imageUrl },
      })
    ).status(),
  ).toBe(403);
  await page.route("https://images.example.com/missing.jpg", (route) =>
    route.fulfill({ status: 404, body: "missing" }),
  );
  await header.getByRole("button", { name: "Cambiar foto" }).click();
  await dialog
    .getByLabel("URL de la foto")
    .fill("https://images.example.com/missing.jpg");
  await dialog.getByRole("button", { name: "Guardar foto" }).click();
  await expect(
    header.getByRole("button", { name: "Añadir foto" }),
  ).toBeVisible();
  await expect(header.locator("img")).toHaveCount(0);
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(
    header.getByRole("heading", { name: "Hotel Brisa" }),
  ).toBeVisible();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth > innerWidth,
    ),
  ).toBe(false);
});

test("servicios y FAQ importados: revisar, excluir y publicar desde la ficha", async ({
  page,
  baseURL,
}) => {
  const { execFile } = await import("node:child_process");
  const { promisify } = await import("node:util");
  const origin = baseURL!;
  expect(
    (
      await page.request.post("/api/auth/register", {
        headers: { Origin: origin },
        data: {
          email: `items-${randomUUID()}@example.test`,
          password: randomBytes(24).toString("hex"),
        },
      })
    ).status(),
  ).toBe(200);
  expect(
    (
      await page.request.post("/api/hotels", {
        headers: { Origin: origin },
        data: {
          name: "Hotel Inventario ficticio",
          website: "https://hotel.example.com/",
          receptionEmail: "reception@example.test",
        },
      })
    ).status(),
  ).toBe(201);
  await page.goto("/dashboard");
  const queued = page.waitForResponse(
    (response) =>
      response.url().endsWith("/imports") &&
      response.request().method() === "POST",
  );
  await page
    .getByRole("button", { name: "Importar desde la web", exact: true })
    .click();
  const job = (await (await queued).json()).job;
  await promisify(execFile)(
    process.execPath,
    [
      "--conditions=react-server",
      "--import",
      "tsx",
      "tests/fixtures/process-import.ts",
      job.id,
      "inventory",
    ],
    {
      env: {
        ...process.env,
        HEYDENI_TEST: "1",
        FIREBASE_PROJECT_ID: "demo-heydeni",
        FIREBASE_AUTH_EMULATOR_HOST: "127.0.0.1:9099",
        FIRESTORE_EMULATOR_HOST: "127.0.0.1:8080",
        APP_ORIGIN: origin,
      },
      timeout: 15000,
    },
  );
  await expect(
    page.getByRole("status").filter({ hasText: "5 preguntas frecuentes" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Servicios", exact: true }).click();
  const laundry = page.locator(".knowledge-item").filter({
    has: page.getByRole("heading", { name: "Laundry", exact: true }),
  });
  await expect(laundry).toContainText("extra charge");
  await laundry.getByLabel("Incluir", { exact: true }).uncheck();
  await page
    .getByRole("button", { name: "Guardar borrador", exact: true })
    .click();
  await expect(
    page.getByRole("status").filter({ hasText: "Borrador guardado" }),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "Preguntas frecuentes", exact: true })
    .click();
  await expect(page.locator(".knowledge-item")).toHaveCount(5);
  await page.getByLabel("He revisado la ficha").check();
  await page
    .getByRole("button", { name: "Publicar información", exact: true })
    .click();
  await expect(
    page
      .getByRole("status")
      .filter({ hasText: "Información revisada y publicada" }),
  ).toBeVisible();
  await page.reload();
  await page.getByRole("button", { name: "Servicios", exact: true }).click();
  await expect(
    laundry.getByLabel("Incluir", { exact: true }),
  ).not.toBeChecked();
});
