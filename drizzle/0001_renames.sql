ALTER TABLE "bankTable" RENAME TO "accountTable";--> statement-breakpoint
ALTER TABLE "accountTable" RENAME COLUMN "name" TO "institution";--> statement-breakpoint
ALTER TABLE "transactionTable" RENAME COLUMN "bankId" TO "accountId";--> statement-breakpoint
ALTER TABLE "accountTable" DROP CONSTRAINT "bankTable_userId_userTable_id_fk";
--> statement-breakpoint
ALTER TABLE "transactionTable" DROP CONSTRAINT "transactionTable_bankId_bankTable_id_fk";
--> statement-breakpoint
ALTER TABLE "accountTable" ADD CONSTRAINT "accountTable_userId_userTable_id_fk" FOREIGN KEY ("userId") REFERENCES "public"."userTable"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "transactionTable" ADD CONSTRAINT "transactionTable_accountId_accountTable_id_fk" FOREIGN KEY ("accountId") REFERENCES "public"."accountTable"("id") ON DELETE cascade ON UPDATE no action;