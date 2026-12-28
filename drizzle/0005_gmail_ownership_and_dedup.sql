ALTER TABLE "transactionTable" DROP CONSTRAINT "transactionTable_gmailMessageId_unique";--> statement-breakpoint
DROP INDEX "gmail_connection_user_email_idx";--> statement-breakpoint
CREATE UNIQUE INDEX "gmail_connection_email_idx" ON "gmailConnectionTable" USING btree ("email");--> statement-breakpoint
CREATE UNIQUE INDEX "transaction_user_msg_idx" ON "transactionTable" USING btree ("userId","gmailMessageId");