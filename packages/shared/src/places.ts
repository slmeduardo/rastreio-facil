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

/** Refuses empty or whitespace-only text: `z.coerce.number()` would turn it into `0`. */
const coordinate = (min: number, max: number) =>
  z.string().trim().min(1).transform(Number).pipe(z.number().min(min).max(max));

/** Reverse geocoding for a point marked on the map: `GET /places/reverse?lat=&lng=`. */
export const placeReverseQuerySchema = z.object({
  lat: coordinate(-90, 90),
  lng: coordinate(-180, 180),
});
export type PlaceReverseQuery = z.infer<typeof placeReverseQuerySchema>;

export const placeReverseResponseSchema = z.object({ place: placeSchema });
export type PlaceReverseResponse = z.infer<typeof placeReverseResponseSchema>;
