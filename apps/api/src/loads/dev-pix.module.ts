import { Module } from "@nestjs/common";
import { FakePixProvider } from "../payments/fake-pix-provider.js";
import { PaymentsModule } from "../payments/payments.module.js";
import { PixProvider } from "../payments/pix-provider.js";
import { DevPixController } from "./dev-pix.controller.js";
import { LoadsModule } from "./loads.module.js";

/**
 * The payment simulation. AppModule imports it only with `PIX_PROVIDER=fake`, and it refuses to
 * start with any other provider.
 */
@Module({
  imports: [LoadsModule, PaymentsModule],
  controllers: [DevPixController],
})
export class DevPixModule {
  constructor(provider: PixProvider) {
    if (!(provider instanceof FakePixProvider)) {
      throw new Error("DevPixModule requires PIX_PROVIDER=fake");
    }
  }
}
