/** Spec 018 · What gets hidden before a statement leaves the app. Every number here is made up. */
import { describe, expect, it } from "vitest";
import { maskSensitive } from "@/domain/statement-mask";

describe("maskSensitive", () => {
  it.each([
    ["4111 1111 1111 1234", "••••1234"],
    ["4111-1111-1111-1234", "••••1234"],
    ["4111111111111234", "••••1234"],
    ["3700 000000 01234", "••••1234"],
    ["000 180 00000000123 4", "••••1234"],
    ["000180000000001234", "••••1234"],
    ["XAXX010101000", "[RFC]"],
    ["ABC010101AB1", "[RFC]"],
    ["XEXX010101HNEXXXA4", "[CURP]"],
    ["persona.demo+1@example.com.mx", "[CORREO]"],
    ["Referencia 123456789012", "Referencia ••••9012"],
  ])("hides %s", (input, expected) => {
    expect(maskSensitive(input)).toBe(expected);
  });

  it.each(["12/10/2026", "2026-10-12", "$12,345,678.90", "2 de 12", "SUPER 2000 SUC 1234"])(
    "leaves %s alone",
    (text) => {
      expect(maskSensitive(text)).toBe(text);
    },
  );

  it("hides the owner's words without minding accents or case, from 3 letters", () => {
    expect(maskSensitive("JOSÉ PÉREZ, Calle Ficticia 5", ["jose", "calle ficticia", "de"])).toBe(
      "[OCULTO] PÉREZ, [OCULTO] 5",
    );
    expect(maskSensitive("de la o", ["de", "la"])).toBe("de la o");
  });
});
