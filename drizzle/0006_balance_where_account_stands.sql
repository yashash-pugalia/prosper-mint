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
WHERE a."id" = l."accountId" AND a."type" = 'credit';
