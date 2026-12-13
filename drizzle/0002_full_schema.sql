CREATE TABLE "accountStatementTable" (
	"id" serial PRIMARY KEY NOT NULL,
	"userId" integer NOT NULL,
	"accountId" integer NOT NULL,
	"periodStart" date,
	"periodEnd" date,
	"dueDate" date,
	"totalAmountDue" numeric(18, 2) DEFAULT 0 NOT NULL,
	"minimumAmountDue" numeric(18, 2),
	"closingBalance" numeric(18, 2),
	"amountPaid" numeric(18, 2) DEFAULT 0 NOT NULL,
	"paid" boolean DEFAULT false NOT NULL,
	"source" text DEFAULT 'email' NOT NULL,
	"gmailConnectionId" integer,
	"gmailMessageId" text,
	"filename" text,
	"storageKey" text,
	"sha256" text
);
--> statement-breakpoint
CREATE TABLE "emailOtpTable" (
	"id" serial PRIMARY KEY NOT NULL,
	"email" text NOT NULL,
	"codeHash" text NOT NULL,
	"expiresAt" timestamp with time zone NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "emailOtpTable_email_unique" UNIQUE("email")
);
--> statement-breakpoint
CREATE TABLE "gmailConnectionTable" (
	"id" serial PRIMARY KEY NOT NULL,
	"userId" integer NOT NULL,
	"email" text NOT NULL,
	"accessToken" text,
	"refreshToken" text,
	"tokenExpiresAt" timestamp with time zone,
	"lastSyncedAt" timestamp with time zone,
	"status" text DEFAULT 'active' NOT NULL,
	"createdAt" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "investmentTable" DISABLE ROW LEVEL SECURITY;--> statement-breakpoint
DROP TABLE "investmentTable" CASCADE;--> statement-breakpoint
ALTER TABLE "accountTable" ALTER COLUMN "balance" SET DATA TYPE numeric(18, 2);--> statement-breakpoint
ALTER TABLE "accountTable" ALTER COLUMN "balance" SET DEFAULT 0;--> statement-breakpoint
ALTER TABLE "transactionTable" ALTER COLUMN "amount" SET DATA TYPE numeric(18, 2);--> statement-breakpoint
ALTER TABLE "transactionTable" ALTER COLUMN "createdAt" SET DATA TYPE timestamp with time zone;--> statement-breakpoint
ALTER TABLE "transactionTable" ALTER COLUMN "createdAt" SET DEFAULT now();--> statement-breakpoint
ALTER TABLE "userTable" ALTER COLUMN "createdAt" SET DATA TYPE timestamp with time zone;--> statement-breakpoint
ALTER TABLE "userTable" ALTER COLUMN "createdAt" SET DEFAULT now();--> statement-breakpoint
ALTER TABLE "accountTable" ADD COLUMN "type" text DEFAULT 'savings' NOT NULL;--> statement-breakpoint
ALTER TABLE "accountTable" ADD COLUMN "creditLimit" numeric(18, 2);--> statement-breakpoint
ALTER TABLE "accountTable" ADD COLUMN "availableLimit" numeric(18, 2);--> statement-breakpoint
ALTER TABLE "accountTable" ADD COLUMN "productName" text;--> statement-breakpoint
ALTER TABLE "accountTable" ADD COLUMN "includeInNetWorth" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "accountTable" ADD COLUMN "status" text DEFAULT 'active' NOT NULL;--> statement-breakpoint
ALTER TABLE "accountTable" ADD COLUMN "pdfPassword" text;--> statement-breakpoint
ALTER TABLE "accountTable" ADD COLUMN "lastSyncedAt" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "transactionTable" ADD COLUMN "source" text DEFAULT 'manual' NOT NULL;--> statement-breakpoint
ALTER TABLE "transactionTable" ADD COLUMN "gmailMessageId" text;--> statement-breakpoint
ALTER TABLE "transactionTable" ADD COLUMN "gmailConnectionId" integer;--> statement-breakpoint
ALTER TABLE "transactionTable" ADD COLUMN "excludeFromCashflow" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "transactionTable" ADD COLUMN "linkedStatementId" integer;--> statement-breakpoint
ALTER TABLE "userTable" ADD COLUMN "dob" date;--> statement-breakpoint
ALTER TABLE "userTable" ADD COLUMN "phone" text;--> statement-breakpoint
ALTER TABLE "accountStatementTable" ADD CONSTRAINT "accountStatementTable_userId_userTable_id_fk" FOREIGN KEY ("userId") REFERENCES "public"."userTable"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "accountStatementTable" ADD CONSTRAINT "accountStatementTable_accountId_accountTable_id_fk" FOREIGN KEY ("accountId") REFERENCES "public"."accountTable"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "accountStatementTable" ADD CONSTRAINT "accountStatementTable_gmailConnectionId_gmailConnectionTable_id_fk" FOREIGN KEY ("gmailConnectionId") REFERENCES "public"."gmailConnectionTable"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "gmailConnectionTable" ADD CONSTRAINT "gmailConnectionTable_userId_userTable_id_fk" FOREIGN KEY ("userId") REFERENCES "public"."userTable"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "account_statement_msg_idx" ON "accountStatementTable" USING btree ("accountId","gmailMessageId");--> statement-breakpoint
CREATE UNIQUE INDEX "account_statement_sha_idx" ON "accountStatementTable" USING btree ("accountId","sha256");--> statement-breakpoint
CREATE UNIQUE INDEX "gmail_connection_user_email_idx" ON "gmailConnectionTable" USING btree ("userId","email");--> statement-breakpoint
ALTER TABLE "transactionTable" ADD CONSTRAINT "transactionTable_gmailConnectionId_gmailConnectionTable_id_fk" FOREIGN KEY ("gmailConnectionId") REFERENCES "public"."gmailConnectionTable"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "transactionTable" ADD CONSTRAINT "transactionTable_linkedStatementId_accountStatementTable_id_fk" FOREIGN KEY ("linkedStatementId") REFERENCES "public"."accountStatementTable"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "transactionTable" ADD CONSTRAINT "transactionTable_gmailMessageId_unique" UNIQUE("gmailMessageId");