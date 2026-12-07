import { createContext, type ReactNode, useContext } from "react";

// Shared by form-screen.tsx and form-screen.web.tsx: on the web, "./form-screen" resolves to the
// .web.tsx file itself, so the context lives in a third module both import.

export type FormSubmit = {
  /** Submits the form: the submit button and the "go" key of the last field call this. */
  requestSubmit(): void;
};

export type FormScreenProps = { onSubmit: () => void; children: ReactNode };

export const FormSubmitContext = createContext<FormSubmit | null>(null);

/** The submit of the enclosing `FormScreen`; `null` outside one. */
export function useFormSubmit(): FormSubmit | null {
  return useContext(FormSubmitContext);
}
