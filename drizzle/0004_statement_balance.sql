ALTER TABLE "accountStatementTable" ADD COLUMN "statementBalance" numeric(18, 2);--> statement-breakpoint
UPDATE "accountStatementTable" s SET
	"statementBalance" = CASE WHEN a."type" = 'credit' THEN s."totalAmountDue" ELSE s."closingBalance" END,
	"amountPaid" = CASE WHEN s."paid" THEN GREATEST(s."amountPaid", s."totalAmountDue") ELSE s."amountPaid" END
FROM "accountTable" a WHERE a."id" = s."accountId";
