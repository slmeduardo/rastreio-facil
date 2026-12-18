import { Controller, Get, Header, Query } from "@nestjs/common";
import {
  type PlaceReverseQuery,
  type PlaceReverseResponse,
  type PlaceSearchQuery,
  type PlaceSearchResponse,
  placeReverseQuerySchema,
  placeSearchQuerySchema,
} from "@rastreio/shared";
import { Roles } from "../auth/access.decorators.js";
import { ZodValidationPipe } from "../common/zod-validation.pipe.js";
import { Geocoder } from "./geocoder.js";

@Controller("places")
@Roles("shipper")
export class PlacesController {
  constructor(private readonly geocoder: Geocoder) {}

  @Get("search")
  @Header("Cache-Control", "no-store")
  async search(
    @Query(new ZodValidationPipe(placeSearchQuerySchema)) { q }: PlaceSearchQuery,
  ): Promise<PlaceSearchResponse> {
    return { places: await this.geocoder.search(q) };
  }

  @Get("reverse")
  @Header("Cache-Control", "no-store")
  async reverse(
    @Query(new ZodValidationPipe(placeReverseQuerySchema)) { lat, lng }: PlaceReverseQuery,
  ): Promise<PlaceReverseResponse> {
    return { place: await this.geocoder.reverse({ lat, lng }) };
  }
}
