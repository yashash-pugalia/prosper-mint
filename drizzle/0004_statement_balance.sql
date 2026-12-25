ALTER TABLE "accountStatementTable" ADD COLUMN "statementBalance" numeric(18, 2);--> statement-breakpoint
-- Hand-written: copy the old columns before they are dropped.
UPDATE "accountStatementTable" s SET
	"statementBalance" = CASE WHEN a."type" = 'credit' THEN s."totalAmountDue" ELSE s."closingBalance" END,
	"amountPaid" = CASE WHEN s."paid" THEN GREATEST(s."amountPaid", s."totalAmountDue") ELSE s."amountPaid" END
FROM "accountTable" a WHERE a."id" = s."accountId";--> statement-breakpoint
-- A card's balance was the last bill's total; it is now everything owed.
UPDATE "accountTable" AS a SET "balance" = l."statementBalance" - l."amountPaid" - coalesce((
	SELECT sum(t."amount") FROM "transactionTable" t
	WHERE t."accountId" = a."id"
		AND (t."createdAt" AT TIME ZONE 'Asia/Kolkata')::date > l."periodEnd"
		AND t."tag" IS DISTINCT FROM 'Credit Bill'
), 0)
FROM (
	SELECT DISTINCT ON ("accountId") "accountId", "statementBalance", "amountPaid", "periodEnd"
	FROM "accountStatementTable"
	WHERE "statementBalance" IS NOT NULL AND "periodEnd" IS NOT NULL
	ORDER BY "accountId", "periodEnd" DESC
) AS l
WHERE a."id" = l."accountId" AND a."type" = 'credit';--> statement-breakpoint
ALTER TABLE "accountStatementTable" DROP COLUMN "totalAmountDue";--> statement-breakpoint
ALTER TABLE "accountStatementTable" DROP COLUMN "closingBalance";--> statement-breakpoint
ALTER TABLE "accountStatementTable" DROP COLUMN "paid";