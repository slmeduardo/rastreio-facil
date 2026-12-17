import { Module } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import type { Env } from "../config/env.js";
import { FakeGeocoder } from "./fake-geocoder.js";
import { Geocoder } from "./geocoder.js";
import { PlacesController } from "./places.controller.js";

/** Address search; `GEOCODER` chooses the implementation (only `fake` today). */
@Module({
  controllers: [PlacesController],
  providers: [
    {
      provide: Geocoder,
      useFactory: (config: ConfigService<Env, true>) =>
        new FakeGeocoder({
          nodeEnv: config.get("NODE_ENV", { infer: true }),
          databaseUrl: config.get("DATABASE_URL", { infer: true }),
        }),
      inject: [ConfigService],
    },
  ],
})
export class PlacesModule {}
