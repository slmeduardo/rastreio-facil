// The link token leaves the URL before the router reads it (plan 0014). Order matters.
import "./links/link-token-capture";
import "expo-router/entry";
// Defines the background location task at bundle load.
import "./features/tracking/location-task";
