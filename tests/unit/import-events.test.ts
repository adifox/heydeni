import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ process: vi.fn(), read: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("../../src/lib/import-jobs", () => ({ processOneImport: mocks.process }));
vi.mock("../../src/lib/firebase", () => ({
  firebase: () => ({ db: { collection: () => ({ doc: () => ({ get: mocks.read }) }) } }),
}));

import { importEventStatus } from "../../src/lib/import-events";

const projectId = "heydeni-example";
const jobId = "c789ec72-6eb8-4483-83ae-670ac76f525f";
const headers = {
  "ce-specversion": "1.0",
  "ce-type": "google.cloud.firestore.document.v1.created",
  "ce-source": `//firestore.googleapis.com/projects/${projectId}/databases/(default)`,
  "ce-document": `imports/${jobId}`,
};

beforeEach(() => vi.resetAllMocks());

describe("eventos de importación web", () => {
  it("procesa y confirma solo el trabajo indicado por Firestore", async () => {
    mocks.process.mockResolvedValue(true);
    expect(await importEventStatus(headers, projectId)).toBe(204);
    expect(mocks.process).toHaveBeenCalledExactlyOnceWith(undefined, jobId);
    expect(mocks.read).not.toHaveBeenCalled();
  });

  it("admite el identificador de documento en el subject de CloudEvents", async () => {
    mocks.process.mockResolvedValue(true);
    expect(await importEventStatus({
      ...headers,
      "ce-document": undefined,
      "ce-subject": `documents/imports/${jobId}`,
    }, projectId)).toBe(204);
    expect(mocks.process).toHaveBeenCalledExactlyOnceWith(undefined, jobId);
  });

  it.each([
    { "ce-source": "//firestore.googleapis.com/projects/otro-proyecto/databases/(default)" },
    { "ce-type": "google.cloud.firestore.document.v1.updated" },
    { "ce-document": `hotels/${jobId}` },
    { "ce-document": `imports/${jobId}/subcollection/other` },
  ])("ignora eventos ajenos a la cola", async (overrides) => {
    expect(await importEventStatus({ ...headers, ...overrides }, projectId)).toBe(204);
    expect(mocks.process).not.toHaveBeenCalled();
  });

  it.each([["running", 503], ["queued", 503], ["completed", 204], ["failed", 204], [undefined, 204]])(
    "responde según el estado del trabajo duplicado (%s)", async (status, response) => {
      mocks.process.mockResolvedValue(false);
      mocks.read.mockResolvedValue({ get: () => status });
      expect(await importEventStatus(headers, projectId)).toBe(response);
    },
  );

  it("pide un reintento tras un fallo de infraestructura", async () => {
    mocks.process.mockRejectedValue(new Error("Firestore no disponible"));
    expect(await importEventStatus(headers, projectId)).toBe(503);
  });
});
