CREATE TABLE "listings" (
	"id" uuid PRIMARY KEY NOT NULL,
	"owner_id" uuid NOT NULL,
	"title" text NOT NULL,
	"company" text NOT NULL,
	"link" text NOT NULL,
	"location" text NOT NULL,
	"arrangement" text,
	"text" text NOT NULL,
	"origin" text NOT NULL,
	"source_file_name" text NOT NULL,
	"dedupe_key" text NOT NULL,
	"added_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
ALTER TABLE "listings" ADD CONSTRAINT "listings_owner_id_owners_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."owners"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "listings_key" ON "listings" USING btree ("owner_id","dedupe_key");