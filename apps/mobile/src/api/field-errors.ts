// Only the mechanism: each form declares its own texts (login-field-messages.ts and the ones of
// plans 0011 and 0012), so a new form never edits this module.

/** The part of a zod issue read here (the app has no zod dependency, only the shared schemas). */
export type FieldIssue = {
  path: readonly PropertyKey[];
  code: string;
  minimum?: number | bigint;
};

/** The text of each field; `null` when the API reported the field (`400 invalid_body`). */
export type FieldMessages<F extends string> = Record<F, (issue: FieldIssue | null) => string>;

export type FieldErrors<F extends string> = Partial<Record<F, string>>;

function isField<F extends string>(key: unknown, messages: FieldMessages<F>): key is F {
  return typeof key === "string" && Object.hasOwn(messages, key);
}

/**
 * The first issue of each field wins (`path[0]`). Paths outside `messages` are ignored: the screen
 * shows the general `invalid_body` message.
 */
export function fieldErrorsFrom<F extends string>(
  issues: readonly FieldIssue[],
  messages: FieldMessages<F>,
): FieldErrors<F> {
  const errors: FieldErrors<F> = {};
  for (const issue of issues) {
    const field = issue.path[0];
    if (isField(field, messages) && errors[field] === undefined) {
      errors[field] = messages[field](issue);
    }
  }
  return errors;
}

/** The `fields` of a `400 invalid_body` (app and API out of sync), with the API text of each field. */
export function fieldErrorsFromApi<F extends string>(
  fields: readonly string[],
  messages: FieldMessages<F>,
): FieldErrors<F> {
  const errors: FieldErrors<F> = {};
  for (const field of fields) {
    if (isField(field, messages) && errors[field] === undefined) {
      errors[field] = messages[field](null);
    }
  }
  return errors;
}

/** The errors without `field`: editing a field clears only its own error. */
export function withoutField<F extends string>(errors: FieldErrors<F>, field: F): FieldErrors<F> {
  const rest = { ...errors };
  delete rest[field];
  return rest;
}
