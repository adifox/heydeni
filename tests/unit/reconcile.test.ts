import { describe, expect, it } from "vitest";
import { reconcileAgentProposals } from "../../src/lib/importer/reconcile";
const candidate = (value: string) => ({ value, sources: [] });
describe("combinar extracción básica e IA", () => {
  it("utiliza un resumen narrativo sin crear conflictos por redacción", () => {
    const basic = {
      services: [candidate("Pool; shuttle")],
      description: [candidate("A fictional hotel")],
    };
    const result = reconcileAgentProposals(basic, {
      services: [candidate("Pool and free beach shuttle.")],
    });
    expect(result.services).toHaveLength(1);
    expect(result.services?.[0].value).toContain("Pool; shuttle");
    expect(result.services?.[0].value).toContain(
      "Pool and free beach shuttle.",
    );
    expect(result.description).toEqual(basic.description);
    expect(basic.services).toHaveLength(1);
  });
  it("conserva alternativas narrativas cuando el agente detecta contradicción", () => {
    expect(
      reconcileAgentProposals(
        {},
        {
          services: [
            candidate("Shuttle included"),
            candidate("Shuttle not included"),
          ],
        },
      ).services,
    ).toHaveLength(2);
  });
  it("no borra alternativas previas ni trunca condiciones para hacer caber un resumen", () => {
    const different = [candidate("One option"), candidate("Another option")];
    expect(
      reconcileAgentProposals(
        { services: different },
        { services: [candidate("New summary")] },
      ).services,
    ).toHaveLength(3);
    expect(
      reconcileAgentProposals(
        { services: [candidate("a".repeat(1000))] },
        { services: [candidate("b".repeat(1000))] },
      ).services,
    ).toHaveLength(2);
  });
  it("mantiene discrepancias operativas de contacto, horarios y disponibilidad", () => {
    const basic = {
      phone: [candidate("+1 202 555 0101")],
      checkIn: [candidate("14:00")],
      wifiAvailable: [candidate("yes")],
    };
    const agent = {
      phone: [candidate("+1 202 555 0102")],
      checkIn: [candidate("16:00")],
      wifiAvailable: [candidate("no")],
    };
    const result = reconcileAgentProposals(basic, agent);
    expect(result.phone).toHaveLength(2);
    expect(result.checkIn).toHaveLength(2);
    expect(result.wifiAvailable).toHaveLength(2);
  });
  it("conserva la dirección más completa cuando la otra solo es un prefijo", () => {
    expect(
      reconcileAgentProposals(
        { address: [candidate("C/ Ejemplo 12, 35000, Ciudad")] },
        { address: [candidate("C/ Ejemplo 12, 35000")] },
      ).address?.[0].value,
    ).toBe("C/ Ejemplo 12, 35000, Ciudad");
  });
  it("no equipara distintas direcciones ni prefijos que cortan un número", () => {
    expect(
      reconcileAgentProposals(
        { address: [candidate("C/ Ejemplo 12, 35000")] },
        { address: [candidate("C/ Distinta 12, 35000")] },
      ).address,
    ).toHaveLength(2);
    expect(
      reconcileAgentProposals(
        { address: [candidate("Calle Ejemplo 123, Ciudad")] },
        { address: [candidate("Calle Ejemplo 12")] },
      ).address,
    ).toHaveLength(2);
  });
});
