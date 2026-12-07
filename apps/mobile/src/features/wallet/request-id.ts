/**
 * A UUID v4 for idempotency only (not a secret). The native engine has no `crypto.randomUUID`.
 */
export function newRequestId(): string {
  return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (slot) => {
    const random = Math.floor(Math.random() * 16);
    return (slot === "x" ? random : (random % 4) + 8).toString(16);
  });
}
