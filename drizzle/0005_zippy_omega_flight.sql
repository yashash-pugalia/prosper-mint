ALTER TABLE "oauthAccountTable" DROP CONSTRAINT "oauthAccountTable_userId_userTable_id_fk";
--> statement-breakpoint
ALTER TABLE "sessionTable" DROP CONSTRAINT "sessionTable_userId_userTable_id_fk";
--> statement-breakpoint
ALTER TABLE "oauthAccountTable" ADD CONSTRAINT "oauthAccountTable_userId_userTable_id_fk" FOREIGN KEY ("userId") REFERENCES "public"."userTable"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sessionTable" ADD CONSTRAINT "sessionTable_userId_userTable_id_fk" FOREIGN KEY ("userId") REFERENCES "public"."userTable"("id") ON DELETE cascade ON UPDATE no action;