import { BadRequestException, type PipeTransform } from "@nestjs/common";
import type { ApiError } from "@rastreio/shared";
import type { z } from "zod";

/**
 * Validates a request body against a shared Zod schema.
 * On failure the response lists only the paths of the invalid fields, never their values
 * (the password must never come back in a response).
 */
export class ZodValidationPipe<T extends z.ZodType> implements PipeTransform<unknown, z.output<T>> {
  constructor(private readonly schema: T) {}

  transform(value: unknown): z.output<T> {
    const result = this.schema.safeParse(value);
    if (!result.success) {
      const paths = result.error.issues.map((issue) => issue.path.join("."));
      // A body that is not an object at all has an empty path: it lists no field.
      const fields = [...new Set(paths.filter((path) => path !== ""))];
      const body: ApiError = { code: "invalid_body", fields };
      throw new BadRequestException(body);
    }
    return result.data;
  }
}
