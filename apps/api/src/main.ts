import "reflect-metadata";
import "./load-env.js";
import { NestFactory } from "@nestjs/core";
import type { NestFastifyApplication } from "@nestjs/platform-fastify";
import { AppModule } from "./app.module.js";
import { createFastifyAdapter, readBootEnv } from "./app-setup.js";

const env = readBootEnv(process.env);
const app = await NestFactory.create<NestFastifyApplication>(AppModule, createFastifyAdapter(env));
app.enableShutdownHooks();
await app.listen(env.PORT, "0.0.0.0");
