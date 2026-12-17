import { parseApiBaseUrl } from "./parse-api-base-url";

// Read statically: Expo only inlines `process.env.EXPO_PUBLIC_*` written exactly like this.
export const API_BASE_URL = parseApiBaseUrl(process.env.EXPO_PUBLIC_API_URL, { isDev: __DEV__ });
