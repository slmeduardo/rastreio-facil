/** Hostnames, as `URL` writes them, that point to this machine. */
export const LOCAL_HOSTS: ReadonlySet<string> = new Set(["localhost", "127.0.0.1", "[::1]"]);

export function isLocalDatabaseUrl(databaseUrl: string): boolean {
  const url = URL.parse(databaseUrl);
  return url !== null && LOCAL_HOSTS.has(url.hostname);
}
