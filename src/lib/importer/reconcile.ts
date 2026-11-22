import type { Proposals } from "../information";
import { combineProposals } from "./extract";

// Las redacciones de texto libre no son valores escalares comparables por igualdad.
// La IA propone su resumen para revisión; los datos operativos conservan las alternativas.
export function reconcileAgentProposals(
  basic: Proposals,
  agent: Proposals,
): Proposals {
  const combined = structuredClone(basic);
  const additions = structuredClone(agent);
  if (agent.description?.length === 1 && (basic.description?.length ?? 0) <= 1)
    delete combined.description;
  for (const id of ["services", "facilities"] as const) {
    const original = basic[id];
    const proposed = agent[id];
    if (original?.length !== 1 || proposed?.length !== 1) continue;
    // Conservar lo encontrado por reglas: un resumen breve del modelo puede omitir servicios.
    const before = original[0].value.trim();
    const after = proposed[0].value.trim();
    const value = before.includes(after)
      ? before
      : after.includes(before)
        ? after
        : `${before}\n\n${after}`;
    if (value.length > 1500) continue; // No truncar condiciones: dejar alternativas para revisar.
    combined[id] = [
      {
        value,
        sources: [
          ...proposed[0].sources.slice(0, 1),
          ...original[0].sources,
        ].slice(0, 3),
      },
    ];
    delete additions[id];
  }
  combineProposals(combined, additions);
  const addresses = combined.address;
  if (addresses && addresses.length > 1) {
    const key = (value: string) =>
      value
        .toLowerCase()
        .replace(/[^\p{L}\p{N}]+/gu, " ")
        .trim();
    const longest = [...addresses].sort(
      (a, b) => key(b.value).length - key(a.value).length,
    )[0];
    const complete = key(longest.value);
    if (
      addresses.every((item) => {
        const partial = key(item.value);
        return (
          partial.length >= 12 &&
          (complete === partial || complete.startsWith(`${partial} `))
        );
      })
    ) {
      combined.address = [
        {
          ...longest,
          sources: addresses.flatMap((item) => item.sources).slice(0, 3),
        },
      ];
    }
  }
  return combined;
}
