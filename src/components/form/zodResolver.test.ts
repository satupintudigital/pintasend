import { describe, expect, it } from "vitest";
import { z } from "zod";
import { zodResolver } from "./zodResolver";

describe("zodResolver (Zod v4 compat)", () => {
  const schema = z.object({
    name: z.string().min(2, "Minimal 2 karakter"),
    age: z.coerce.number().int().min(18, "Minimal 18 tahun"),
  });

  it("returns parsed values on valid input", async () => {
    const resolver = zodResolver(schema);
    const result = await resolver(
      { name: "Budi", age: "25" } as unknown as { name: string; age: number },
      undefined,
      { criteriaMode: "firstError", shouldUseNativeValidation: false, fields: {} },
    );
    expect(result.errors).toEqual({});
    expect(result.values).toEqual({ name: "Budi", age: 25 });
  });

  it("maps field errors on invalid input", async () => {
    const resolver = zodResolver(schema);
    const result = await resolver(
      { name: "A", age: 12 },
      undefined,
      { criteriaMode: "firstError", shouldUseNativeValidation: false, fields: {} },
    );
    expect(result.values).toEqual({});
    expect(result.errors.name?.message).toBe("Minimal 2 karakter");
    expect(result.errors.age?.message).toBe("Minimal 18 tahun");
  });
});
