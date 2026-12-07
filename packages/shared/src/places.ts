import { z } from "zod";

export const PLACE_QUERY_MIN_LENGTH = 3;

export const placeSearchQuerySchema = z.object({
  q: z.string().trim().min(PLACE_QUERY_MIN_LENGTH).max(200),
});
export type PlaceSearchQuery = z.infer<typeof placeSearchQuerySchema>;

/** One result of the address search (rule 5.1). */
export const placeSchema = z.object({ label: z.string(), lat: z.number(), lng: z.number() });
export type Place = z.infer<typeof placeSchema>;

export const placeSearchResponseSchema = z.object({ places: z.array(placeSchema) });
export type PlaceSearchResponse = z.infer<typeof placeSearchResponseSchema>;
