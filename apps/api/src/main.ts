import "reflect-metadata";
import { ConfigService } from "@nestjs/config";
import { NestFactory } from "@nestjs/core";
import { FastifyAdapter, type NestFastifyApplication } from "@nestjs/platform-fastify";
import { AppModule } from "./app.module.js";
import type { Env } from "./config/env.js";

const app = await NestFactory.create<NestFastifyApplication>(AppModule, new FastifyAdapter());
app.enableShutdownHooks();

const config = app.get<ConfigService, ConfigService<Env, true>>(ConfigService);
await app.listen(config.get("PORT", { infer: true }), "0.0.0.0");
