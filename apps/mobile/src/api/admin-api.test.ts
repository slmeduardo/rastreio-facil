import { releaseCpf, searchUsers } from "./admin-api";
import { createApiClient, type FetchInit, type FetchLike, type FetchResponseLike } from "./client";

const ADMIN_TOKEN = "A".repeat(43);
const USER_ID = "2b3c4d5e-6f7a-4b8c-9d0e-2f3a4b5c6d7e";

function respond(status: number, body: string): FetchResponseLike {
  return {
    status,
    headers: { get: () => null },
    text: () => Promise.resolve(body),
  };
}

function clientRecording(response: FetchResponseLike) {
  const calls: { url: string; init: FetchInit }[] = [];
  const fetch: FetchLike = (url, init) => {
    calls.push({ url, init });
    return Promise.resolve(response);
  };
  const client = createApiClient({
    baseUrl: "http://localhost:3000",
    fetch,
    getToken: () => null,
    onSessionExpired: () => {},
  });
  return { client, calls };
}

describe("admin-api", () => {
  it("AC-22.5 searches by email with POST /admin/users/search and the email only in the body", async () => {
    const { client, calls } = clientRecording(respond(200, JSON.stringify({ users: [] })));

    const result = await searchUsers(client, ADMIN_TOKEN, "maria@example.com");

    expect(result).toEqual({ ok: true, data: { users: [] } });
    expect(calls).toHaveLength(1);
    expect(calls[0]?.url).toBe("http://localhost:3000/admin/users/search");
    expect(calls[0]?.url).not.toContain("maria");
    expect(calls[0]?.init.method).toBe("POST");
    expect(calls[0]?.init.headers["x-admin-session"]).toBe(ADMIN_TOKEN);
    expect(calls[0]?.init.headers.Authorization).toBeUndefined();
    expect(calls[0]?.init.body).toBe(JSON.stringify({ query: "maria@example.com" }));
  });

  it("AC-22.3 releases a CPF with POST /admin/users/:id/release-cpf and a reason body", async () => {
    const { client, calls } = clientRecording(respond(204, ""));

    const result = await releaseCpf(client, ADMIN_TOKEN, USER_ID, {
      reason: "CPF de outra pessoa",
    });

    expect(result).toEqual({ ok: true, data: undefined });
    expect(calls).toHaveLength(1);
    expect(calls[0]?.url).toBe(`http://localhost:3000/admin/users/${USER_ID}/release-cpf`);
    expect(calls[0]?.init.method).toBe("POST");
    expect(calls[0]?.init.headers["x-admin-session"]).toBe(ADMIN_TOKEN);
    expect(calls[0]?.init.body).toBe(JSON.stringify({ reason: "CPF de outra pessoa" }));
  });
});
