import { APP_HOME } from "@/navigation/route-names";

// The home goes below a route of the group opened directly (a reload of /account) or replaced in
// (the "Pedir um novo link" of /verify-email), like the login of (auth): "back" always exists.
export const unstable_settings = { anchor: APP_HOME };

export { AccountStack as default } from "@/navigation/account-stack";
