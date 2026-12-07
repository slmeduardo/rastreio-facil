CREATE TABLE "route_summaries" (
	"load_id" uuid PRIMARY KEY NOT NULL,
	"point_count" integer NOT NULL,
	"mocked_count" integer NOT NULL,
	"first_recorded_at" timestamp with time zone NOT NULL,
	"last_recorded_at" timestamp with time zone NOT NULL,
	"distance_meters" integer NOT NULL,
	"path" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "route_summaries_counts_valid" CHECK ("route_summaries"."point_count" > 0 and "route_summaries"."mocked_count" between 0 and "route_summaries"."point_count" and "route_summaries"."distance_meters" >= 0)
);
--> statement-breakpoint
ALTER TABLE "route_summaries" ADD CONSTRAINT "route_summaries_load_id_loads_id_fk" FOREIGN KEY ("load_id") REFERENCES "public"."loads"("id") ON DELETE no action ON UPDATE no action;