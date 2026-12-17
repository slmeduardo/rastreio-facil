import { describe, expect, it } from "vitest";
import { assertDeployable, type Env } from "./env.js";

function env(nodeEnv: Env["NODE_ENV"]): Env {
  return { NODE_ENV: nodeEnv, PORT: 3000, DATABASE_URL: "postgres://localhost:5432/rastreio" };
}

describe("assertDeployable", () => {
  it("refuses production with the draft terms", () => {
    expect(() => assertDeployable(env("production"), "draft")).toThrow(
      'terms version "draft" cannot run in production',
    );
  });

  it.each(["development", "test"] as const)("accepts %s with the draft terms", (nodeEnv) => {
    expect(() => assertDeployable(env(nodeEnv), "draft")).not.toThrow();
  });

  it("accepts production with a published version", () => {
    expect(() => assertDeployable(env("production"), "2027-01-01")).not.toThrow();
  });
});
