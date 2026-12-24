CREATE TABLE "catalogue_jobs" (
	"board_id" uuid NOT NULL,
	"owner_id" uuid NOT NULL,
	"path" text NOT NULL,
	"title" text NOT NULL,
	"location" text NOT NULL,
	"posted_on" date,
	"first_seen_at" timestamp with time zone NOT NULL,
	"last_seen_at" timestamp with time zone NOT NULL,
	CONSTRAINT "catalogue_jobs_board_id_path_pk" PRIMARY KEY("board_id","path")
);
--> statement-breakpoint
ALTER TABLE "boards" ADD COLUMN "indexed_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "boards" ADD COLUMN "indexed_jobs" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "catalogue_jobs" ADD CONSTRAINT "catalogue_jobs_board_id_boards_id_fk" FOREIGN KEY ("board_id") REFERENCES "public"."boards"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "catalogue_jobs" ADD CONSTRAINT "catalogue_jobs_owner_id_owners_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."owners"("id") ON DELETE no action ON UPDATE no action;