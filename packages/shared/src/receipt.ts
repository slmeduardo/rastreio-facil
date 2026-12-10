import { z } from "zod";

/** Largest accepted photo. Only JPEG, what the app camera produces. */
export const RECEIPT_MAX_BYTES = 5 * 1024 * 1024;

export const receiptRequestSchema = z.object({
  /** Device time of the photo: the official end of the load (section 6.4). */
  takenAt: z.iso.datetime(),
  /** Where the photo was taken. */
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
  isMocked: z.boolean().optional(),
  photoBase64: z
    .string()
    .min(1)
    .max(Math.ceil(RECEIPT_MAX_BYTES / 3) * 4),
});
export type ReceiptRequest = z.infer<typeof receiptRequestSchema>;

/** The receipt as its shipper reads it. */
export const loadReceiptSchema = z.strictObject({
  takenAt: z.string(),
  photoBase64: z.string().min(1),
});
export type LoadReceipt = z.infer<typeof loadReceiptSchema>;
