CREATE TABLE "app3_audit"."audit_director_assignments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"project_id" uuid,
	"department_id" uuid,
	"user_id" uuid NOT NULL,
	"effective_from" date NOT NULL,
	"effective_to" date,
	"created_by_id" uuid,
	"ended_by_id" uuid,
	"status" text DEFAULT 'active' NOT NULL,
	"deleted_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "app3_audit"."audit_director_assignments" ADD CONSTRAINT "audit_director_assignments_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "shared"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app3_audit"."audit_director_assignments" ADD CONSTRAINT "audit_director_assignments_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "shared"."projects"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app3_audit"."audit_director_assignments" ADD CONSTRAINT "audit_director_assignments_department_id_master_data_values_id_fk" FOREIGN KEY ("department_id") REFERENCES "shared"."master_data_values"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app3_audit"."audit_director_assignments" ADD CONSTRAINT "audit_director_assignments_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "shared"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app3_audit"."audit_director_assignments" ADD CONSTRAINT "audit_director_assignments_created_by_id_users_id_fk" FOREIGN KEY ("created_by_id") REFERENCES "shared"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app3_audit"."audit_director_assignments" ADD CONSTRAINT "audit_director_assignments_ended_by_id_users_id_fk" FOREIGN KEY ("ended_by_id") REFERENCES "shared"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "audit_director_assignments_org_project_dates_idx" ON "app3_audit"."audit_director_assignments" USING btree ("organization_id","project_id","effective_from");--> statement-breakpoint
CREATE INDEX "audit_director_assignments_org_department_dates_idx" ON "app3_audit"."audit_director_assignments" USING btree ("organization_id","department_id","effective_from");--> statement-breakpoint
CREATE INDEX "audit_director_assignments_user_idx" ON "app3_audit"."audit_director_assignments" USING btree ("organization_id","user_id");