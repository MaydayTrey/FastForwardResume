CREATE TABLE "boards" (
	"id" uuid PRIMARY KEY NOT NULL,
	"owner_id" uuid NOT NULL,
	"source" text NOT NULL,
	"token" text NOT NULL,
	"company" text NOT NULL,
	"added_at" timestamp with time zone NOT NULL,
	"last_fetched_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "listing_requirements" (
	"listing_id" uuid PRIMARY KEY NOT NULL,
	"owner_id" uuid NOT NULL,
	"requirements" jsonb NOT NULL,
	"min_years_experience" integer,
	"extracted_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
ALTER TABLE "listings" ADD COLUMN "source" text DEFAULT 'user' NOT NULL;--> statement-breakpoint
ALTER TABLE "listings" ADD COLUMN "apply_link" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "listings" ADD COLUMN "posted_on" date;--> statement-breakpoint
ALTER TABLE "listings" ADD COLUMN "level" text;--> statement-breakpoint
ALTER TABLE "listings" ADD COLUMN "employment_type" text;--> statement-breakpoint
ALTER TABLE "boards" ADD CONSTRAINT "boards_owner_id_owners_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."owners"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "listing_requirements" ADD CONSTRAINT "listing_requirements_listing_id_listings_id_fk" FOREIGN KEY ("listing_id") REFERENCES "public"."listings"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "listing_requirements" ADD CONSTRAINT "listing_requirements_owner_id_owners_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."owners"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "boards_token" ON "boards" USING btree ("owner_id","source","token");