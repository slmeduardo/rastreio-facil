import { Controller, Get, Header, Query } from "@nestjs/common";
import {
  type PlaceSearchQuery,
  type PlaceSearchResponse,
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
}
