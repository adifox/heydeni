import { z } from "zod";
import { guestAnswerEditsSchema, type GuestAnswer } from "./guest-questions";
import {
  itemEditsSchema,
  mergeKnowledgeItems,
  type KnowledgeItem,
} from "./information-items";

export const fieldDefinitions = {
  name: { label: "Nombre del hotel", group: "general", type: "text" },
  receptionEmail: {
    label: "Email de recepción",
    group: "general",
    type: "email",
  },
  phone: { label: "Teléfono de recepción", group: "general", type: "text" },
  address: { label: "Dirección", group: "general", type: "text" },
  description: {
    label: "Descripción del hotel",
    group: "general",
    type: "textarea",
  },
  breakfastStart: {
    label: "Inicio del desayuno",
    group: "breakfast",
    type: "time",
  },
  breakfastEnd: { label: "Fin del desayuno", group: "breakfast", type: "time" },
  breakfastLocation: {
    label: "Dónde se sirve el desayuno",
    group: "breakfast",
    type: "text",
  },
  checkIn: { label: "Hora de entrada", group: "stay", type: "time" },
  checkOut: { label: "Hora de salida", group: "stay", type: "time" },
  parkingAvailable: {
    label: "¿Hay aparcamiento?",
    group: "services",
    type: "availability",
  },
  parkingLocation: {
    label: "Ubicación del aparcamiento",
    group: "services",
    type: "text",
  },
  parkingConditions: {
    label: "Condiciones del aparcamiento",
    group: "services",
    type: "textarea",
  },
  wifiAvailable: {
    label: "¿Hay wifi?",
    group: "services",
    type: "availability",
  },
  facilities: { label: "Instalaciones", group: "services", type: "textarea" },
  services: { label: "Servicios", group: "services", type: "textarea" },
  additionalInfo: {
    label: "Información adicional",
    group: "services",
    type: "textarea",
  },
} as const;
export type FieldId = keyof typeof fieldDefinitions;
export const fieldIds = Object.keys(fieldDefinitions) as FieldId[];
export const fieldIdSchema = z.enum(fieldIds as [FieldId, ...FieldId[]]);
const text = z.string().trim().max(1500);
const time = z.union([
  z.literal(""),
  z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/),
]);
export const informationSchema = z
  .object({
    name: z.string().trim().max(100),
    receptionEmail: z.union([z.literal(""), z.email().max(254)]),
    phone: z.string().trim().max(80),
    address: text,
    description: text,
    breakfastStart: time,
    breakfastEnd: time,
    breakfastLocation: text,
    checkIn: time,
    checkOut: time,
    parkingAvailable: z.enum(["", "yes", "no"]),
    parkingLocation: text,
    parkingConditions: text,
    wifiAvailable: z.enum(["", "yes", "no"]),
    facilities: text,
    services: text,
    additionalInfo: text,
  })
  .strict();
export type HotelInformation = z.infer<typeof informationSchema>;
export function emptyInformation(): HotelInformation {
  return Object.fromEntries(fieldIds.map((id) => [id, ""])) as HotelInformation;
}
export const saveInformationSchema = z
  .object({
    revision: z.number().int().min(0),
    values: informationSchema,
    items: itemEditsSchema.optional(),
    guestAnswerEdits: guestAnswerEditsSchema.optional(),
  })
  .strict();
export const publishInformationSchema = z
  .object({ revision: z.number().int().min(0), confirmed: z.literal(true) })
  .strict();

export type Evidence = {
  url: string;
  excerpt: string;
  fetchedAt: string;
  document?: { name: string; page?: number };
};
export type Candidate = { value: string; sources: Evidence[] };
export type Proposals = Partial<Record<FieldId, Candidate[]>>;
export type FieldSources = Partial<Record<FieldId, Evidence[]>>;
export function limitSources(sources: Evidence[]): Evidence[] {
  return [
    ...new Map(
      sources.map((source) => [`${source.url}\n${source.excerpt}`, source]),
    ).values(),
  ].slice(0, 3);
}
export type PublishedInformation = {
  items?: KnowledgeItem[];
  hotelId: string;
  version: number;
  values: HotelInformation;
  sources: FieldSources;
  approvedBy: string;
  approvedAt: string;
};
export type Knowledge = {
  guestPageEnabled?: boolean;
  items?: KnowledgeItem[];
  guestAnswers?: GuestAnswer[];
  hotelId: string;
  revision: number;
  values: HotelInformation;
  sources: FieldSources;
  manualFields: FieldId[];
  conflicts: Proposals;
  webIdentitySuggestions?: { website: string; fields: Proposals };
  published: PublishedInformation | null;
  updatedAt: string | null;
};
export type ImportJob = {
  items?: KnowledgeItem[];
  coverage?: {
    itemsFound: number;
    faqFound: number;
    pagesForAI: number;
    pagesRead: number;
    omittedAICharacters: number;
  };
  aiRequested?: boolean;
  expiresAt?: number;
  id: string;
  hotelId: string;
  requestedBy: string;
  url: string;
  baseRevision: number;
  status: "queued" | "running" | "completed" | "failed";
  attempts: number;
  createdAt: string;
  updatedAt: string;
  leaseUntil: number;
  leaseToken: string | null;
  pagesRead: number;
  warnings: string[];
  error: string | null;
  applied: boolean;
  proposals: Proposals;
};
export type ImportSummary = Pick<
  ImportJob,
  | "id"
  | "hotelId"
  | "status"
  | "createdAt"
  | "updatedAt"
  | "pagesRead"
  | "warnings"
  | "error"
  | "applied"
  | "coverage"
>;
export function importSummary(job: ImportJob | null): ImportSummary | null {
  if (!job) return null;
  const {
    id,
    hotelId,
    status,
    createdAt,
    updatedAt,
    pagesRead,
    warnings,
    error,
    applied,
    coverage,
  } = job;
  return {
    id,
    hotelId,
    status,
    createdAt,
    updatedAt,
    pagesRead,
    warnings,
    error,
    applied,
    ...(coverage ? { coverage } : {}),
  };
}

export function mergeImport(
  knowledge: Knowledge,
  proposals: Proposals,
  items?: KnowledgeItem[],
): Knowledge {
  const next: Knowledge = structuredClone(knowledge);
  if (items) next.items = mergeKnowledgeItems(next.items ?? [], items);
  for (const id of fieldIds) {
    let candidates = proposals[id];
    // La importación nunca pisa los datos aportados por el hotel.
    if (!candidates?.length || next.manualFields.includes(id)) continue;
    const sources = next.sources[id] ?? [];
    const addingDocument = candidates.some(({ sources }) => sources.some((source) => source.document));
    const previous = next.conflicts[id] ?? (next.values[id] ? [{ value: next.values[id], sources }] : []);
    const kept = addingDocument ? previous : previous.filter(({ sources }) => sources.some((source) => source.document));
    if (kept.length) {
      const byValue = new Map<string, Candidate>();
      for (const candidate of [...candidates, ...kept]) {
        const key = candidate.value.trim().toLowerCase();
        const same = byValue.get(key);
        byValue.set(key, same ? { ...same, sources: limitSources([...same.sources, ...candidate.sources]) } : candidate);
      }
      candidates = [...byValue.values()].slice(0, 5);
    }
    if (candidates.length > 1) {
      next.values[id] = "";
      next.conflicts[id] = candidates;
      next.sources[id] = limitSources(
        candidates.flatMap((candidate) => candidate.sources),
      );
    } else {
      next.values = informationSchema.parse({
        ...next.values,
        [id]: candidates[0].value,
      });
      next.sources[id] = candidates[0].sources;
      delete next.conflicts[id];
    }
  }
  return next;
}

export function mergeWebImport(
  knowledge: Knowledge,
  website: string,
  proposals: Proposals,
  items?: KnowledgeItem[],
): Knowledge {
  const next = mergeImport(knowledge, proposals, items);
  const suggestions: Proposals = {};
  for (const id of ["name", "receptionEmail"] as const) {
    if (!next.manualFields.includes(id)) continue;
    const candidates = proposals[id]?.filter(
      ({ value }) => value.trim().toLowerCase() !== next.values[id].trim().toLowerCase(),
    );
    if (candidates?.length) suggestions[id] = candidates;
  }
  if (Object.keys(suggestions).length) next.webIdentitySuggestions = { website, fields: suggestions };
  else delete next.webIdentitySuggestions;
  return next;
}
