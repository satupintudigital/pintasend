import type { FieldErrors, FieldValues, Resolver } from "react-hook-form";
import type { z } from "zod";

/**
 * Zod v4-compatible Resolver wrapper for react-hook-form.
 * Avoids version mismatch issues between @hookform/resolvers builds and Zod v4.
 */
export function zodResolver<TFieldValues extends FieldValues>(
  schema: z.ZodType<TFieldValues>,
): Resolver<TFieldValues> {
  return async (values) => {
    const parsed = await schema.safeParseAsync(values);
    if (parsed.success) {
      return { values: parsed.data, errors: {} };
    }
    const errors: Record<string, { type: string; message: string }> = {};
    for (const issue of parsed.error.issues) {
      const path = issue.path.map(String).join(".");
      if (!path || errors[path]) continue;
      errors[path] = { type: issue.code, message: issue.message };
    }
    return {
      values: {} as Record<string, never>,
      errors: errors as FieldErrors<TFieldValues>,
    };
  };
}
