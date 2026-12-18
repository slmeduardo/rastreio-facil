import { distanceMeters, type Place, type Position } from "@rastreio/shared";
import { type Env, FAKE_GEOCODER_REQUIRES_LOCAL_DEV, isLocalDev } from "../config/env.js";
import { Geocoder, PLACE_RESULTS_LIMIT } from "./geocoder.js";

/** Within this distance from a catalog place, reverse search uses its label. */
const REVERSE_MAX_DISTANCE_METERS = 1000;

/** Fixed catalog with made-up coordinates close to the real places. */
const CATALOG: readonly Place[] = [
  { label: "Avenida Paulista, 1000 - São Paulo, SP", lat: -23.5646, lng: -46.6527 },
  { label: "Rua XV de Novembro, 500 - Curitiba, PR", lat: -25.4302, lng: -49.2712 },
  { label: "Porto de Santos - Santos, SP", lat: -23.9535, lng: -46.3335 },
  { label: "Avenida Brasil, 2000 - Rio de Janeiro, RJ", lat: -22.8868, lng: -43.2268 },
  { label: "Avenida Afonso Pena, 1500 - Belo Horizonte, MG", lat: -19.9245, lng: -43.9352 },
  { label: "Rodovia Anhanguera, km 100 - Campinas, SP", lat: -22.8806, lng: -47.1366 },
  { label: "Avenida Assis Brasil, 3000 - Porto Alegre, RS", lat: -30.0076, lng: -51.1573 },
];

const normalize = (text: string) =>
  text
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase();

/** Local development and tests only: no network and no key. */
export class FakeGeocoder extends Geocoder {
  constructor(config: { nodeEnv: Env["NODE_ENV"]; databaseUrl: string }) {
    super();
    if (!isLocalDev(config.nodeEnv, config.databaseUrl)) {
      throw new Error(FAKE_GEOCODER_REQUIRES_LOCAL_DEV);
    }
  }

  search(query: string): Promise<Place[]> {
    const words = normalize(query).split(/\s+/);
    const found = CATALOG.filter(({ label }) => {
      const text = normalize(label);
      return words.every((word) => text.includes(word));
    });
    return Promise.resolve(found.slice(0, PLACE_RESULTS_LIMIT));
  }

  reverse(position: Position): Promise<Place> {
    let label = `Ponto no mapa (${position.lat.toFixed(5)}, ${position.lng.toFixed(5)})`;
    let nearestMeters = Number.POSITIVE_INFINITY;
    for (const place of CATALOG) {
      const meters = distanceMeters(position, place);
      if (meters <= REVERSE_MAX_DISTANCE_METERS && meters < nearestMeters) {
        nearestMeters = meters;
        label = place.label;
      }
    }
    return Promise.resolve({ label, lat: position.lat, lng: position.lng });
  }
}
