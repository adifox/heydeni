import { z } from "zod";
import type { Evidence } from "./information";

export const itemCategories = ["service", "facility", "faq", "policy"] as const;
export type ItemCategory = (typeof itemCategories)[number];
export type KnowledgeItem = {
  id: string;
  category: ItemCategory;
  title: string;
  content: string;
  sources: Evidence[];
  enabled: boolean;
  manual: boolean;
  alternativeTo?: string;
};
export const MAX_KNOWLEDGE_ITEMS = 100;
export const MAX_ITEMS_BYTES = 200000;
export const itemEditsSchema = z
  .array(
    z
      .object({
        id: z.string().min(1).max(80),
        content: z.string().trim().min(1).max(4000),
        enabled: z.boolean(),
      })
      .strict(),
  )
  .max(MAX_KNOWLEDGE_ITEMS)
  .refine(
    (items) => new Set(items.map((item) => item.id)).size === items.length,
    "Hay elementos repetidos.",
  )
  .refine(
    (items) =>
      new TextEncoder().encode(JSON.stringify(items)).length <= MAX_ITEMS_BYTES,
    "La información supera el límite de esta prueba.",
  );
export type ItemEdit = z.infer<typeof itemEditsSchema>[number];

export function applyItemEdits(
  current: KnowledgeItem[],
  edits: ItemEdit[],
): KnowledgeItem[] {
  const byId = new Map(current.map((item) => [item.id, item]));
  if (edits.some((edit) => !byId.has(edit.id)))
    throw new Error("No se puede editar información ajena a esta ficha.");
  const changes = new Map(edits.map((item) => [item.id, item]));
  return mergeKnowledgeItems(
    [],
    current.map((item) => {
      const change = changes.get(item.id);
      if (!change) return item;
      return {
        ...item,
        content: change.content,
        enabled: change.enabled,
        manual:
          item.manual ||
          change.content !== item.content ||
          change.enabled !== item.enabled,
      };
    }),
  );
}

export function mergeKnowledgeItems(
  previous: KnowledgeItem[],
  incoming: KnowledgeItem[],
): KnowledgeItem[] {
  const merged = new Map(previous.map((item) => [item.id, item]));
  for (const item of incoming) {
    const stored = merged.get(item.id);
    if (stored?.manual) continue;
    if (stored?.sources.some((source) => source.document) && !item.sources.some((source) => source.document))
      continue;
    merged.set(item.id, item);
  }
  const result = [...merged.values()];
  if (
    result.length > MAX_KNOWLEDGE_ITEMS ||
    new TextEncoder().encode(JSON.stringify(result)).length > MAX_ITEMS_BYTES
  )
    throw new Error("La información recuperada supera el límite de la ficha.");
  return result;
}
