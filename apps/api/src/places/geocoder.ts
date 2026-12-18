import type { Place, Position } from "@rastreio/shared";

/** Address search behind a port: the key and the provider stay on the server (rule 5.1). */
export abstract class Geocoder {
  /** Up to `PLACE_RESULTS_LIMIT` places, best first. */
  abstract search(query: string): Promise<Place[]>;
  /** The place of a point marked on the map, with the coordinates that were sent. */
  abstract reverse(position: Position): Promise<Place>;
}

export const PLACE_RESULTS_LIMIT = 5;
