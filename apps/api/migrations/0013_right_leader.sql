CREATE TABLE "activity" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"institute_id" uuid NOT NULL,
	"actor_id" uuid,
	"actor" text NOT NULL,
	"action" text NOT NULL,
	"about" text DEFAULT '' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "course_concepts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"institute_id" uuid NOT NULL,
	"course_topic_id" uuid NOT NULL,
	"position" integer NOT NULL,
	"name" text NOT NULL,
	"idea" text NOT NULL,
	"requires" uuid[] NOT NULL,
	CONSTRAINT "course_concepts_place" UNIQUE("course_topic_id","position")
);
--> statement-breakpoint
CREATE TABLE "course_topics" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"institute_id" uuid NOT NULL,
	"course_id" uuid NOT NULL,
	"position" integer NOT NULL,
	"title" text NOT NULL,
	"objective" text NOT NULL,
	"minutes" integer NOT NULL,
	"requires" integer[] NOT NULL,
	CONSTRAINT "course_topics_owner" UNIQUE("institute_id","id"),
	CONSTRAINT "course_topics_place" UNIQUE("course_id","position")
);
--> statement-breakpoint
CREATE TABLE "courses" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"institute_id" uuid NOT NULL,
	"teacher_id" uuid,
	"group_id" uuid,
	"title" text NOT NULL,
	"due_on" date NOT NULL,
	"pass_mark" integer DEFAULT 70 NOT NULL,
	"status" text DEFAULT 'draft' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "courses_owner" UNIQUE("institute_id","id")
);
--> statement-breakpoint
CREATE TABLE "groups" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"institute_id" uuid NOT NULL,
	"name" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "groups_owner" UNIQUE("institute_id","id")
);
--> statement-breakpoint
CREATE TABLE "institutes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"kind" text NOT NULL,
	"city" text NOT NULL,
	"sample" boolean DEFAULT false NOT NULL,
	"visitor" boolean DEFAULT false NOT NULL,
	"paused" boolean DEFAULT false NOT NULL,
	"join_token" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "institutes_join_token_unique" UNIQUE("join_token")
);
--> statement-breakpoint
ALTER TABLE "concepts" ADD COLUMN "course_concept_id" uuid;--> statement-breakpoint
ALTER TABLE "goals" ADD COLUMN "course_id" uuid;--> statement-breakpoint
ALTER TABLE "topics" ADD COLUMN "course_topic_id" uuid;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "role" text DEFAULT 'learner' NOT NULL;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "institute_id" uuid;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "group_id" uuid;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "managed" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "must_change_password" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "last_active_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "activity" ADD CONSTRAINT "activity_institute_id_institutes_id_fk" FOREIGN KEY ("institute_id") REFERENCES "public"."institutes"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "activity" ADD CONSTRAINT "activity_actor_id_users_id_fk" FOREIGN KEY ("actor_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "course_concepts" ADD CONSTRAINT "course_concepts_topic_fk" FOREIGN KEY ("institute_id","course_topic_id") REFERENCES "public"."course_topics"("institute_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "course_topics" ADD CONSTRAINT "course_topics_course_fk" FOREIGN KEY ("institute_id","course_id") REFERENCES "public"."courses"("institute_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "courses" ADD CONSTRAINT "courses_institute_id_institutes_id_fk" FOREIGN KEY ("institute_id") REFERENCES "public"."institutes"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "courses" ADD CONSTRAINT "courses_teacher_id_users_id_fk" FOREIGN KEY ("teacher_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "courses" ADD CONSTRAINT "courses_group_fk" FOREIGN KEY ("institute_id","group_id") REFERENCES "public"."groups"("institute_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "groups" ADD CONSTRAINT "groups_institute_id_institutes_id_fk" FOREIGN KEY ("institute_id") REFERENCES "public"."institutes"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "activity_institute" ON "activity" USING btree ("institute_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "groups_name" ON "groups" USING btree ("institute_id",lower("name"));--> statement-breakpoint
CREATE UNIQUE INDEX "institutes_name_city" ON "institutes" USING btree (lower("name"),lower("city")) WHERE not "institutes"."visitor";--> statement-breakpoint
ALTER TABLE "concepts" ADD CONSTRAINT "concepts_course_concept_id_course_concepts_id_fk" FOREIGN KEY ("course_concept_id") REFERENCES "public"."course_concepts"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "goals" ADD CONSTRAINT "goals_course_id_courses_id_fk" FOREIGN KEY ("course_id") REFERENCES "public"."courses"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "topics" ADD CONSTRAINT "topics_course_topic_id_course_topics_id_fk" FOREIGN KEY ("course_topic_id") REFERENCES "public"."course_topics"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "users" ADD CONSTRAINT "users_institute_id_institutes_id_fk" FOREIGN KEY ("institute_id") REFERENCES "public"."institutes"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "users" ADD CONSTRAINT "users_group_fk" FOREIGN KEY ("institute_id","group_id") REFERENCES "public"."groups"("institute_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "goals_course" ON "goals" USING btree ("course_id");--> statement-breakpoint
CREATE INDEX "users_institute" ON "users" USING btree ("institute_id","role");--> statement-breakpoint
ALTER TABLE "users" ADD CONSTRAINT "users_group_role" CHECK ("users"."group_id" is null or ("users"."institute_id" is not null and "users"."role" = 'learner'));--> statement-breakpoint
ALTER TABLE "users" ADD CONSTRAINT "users_role" CHECK ("users"."role" in ('learner', 'admin', 'super'));--> statement-breakpoint
ALTER TABLE "users" ADD CONSTRAINT "users_role_institute" CHECK (("users"."role" <> 'admin' or "users"."institute_id" is not null) and ("users"."role" <> 'super' or "users"."institute_id" is null) and (not "users"."managed" or "users"."institute_id" is not null));