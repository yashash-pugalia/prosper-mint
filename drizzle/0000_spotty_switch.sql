CREATE TABLE IF NOT EXISTS "bankTable" (
	"id" serial PRIMARY KEY NOT NULL,
	"accountNo" text NOT NULL,
	"balance" real DEFAULT 10000 NOT NULL,
	"ifsc" text,
	"name" text NOT NULL,
	"swift" text,
	"userId" integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "investmentTable" (
	"id" serial PRIMARY KEY NOT NULL,
	"createdAt" timestamp DEFAULT now() NOT NULL,
	"userId" integer NOT NULL,
	"amount" real NOT NULL,
	"name" text NOT NULL,
	"type" text NOT NULL,
	"quantity" integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "oauthAccountTable" (
	"providerId" text NOT NULL,
	"providerUserId" text NOT NULL,
	"userId" integer NOT NULL,
	CONSTRAINT "oauthAccountTable_providerId_providerUserId_pk" PRIMARY KEY("providerId","providerUserId")
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "sessionTable" (
	"id" text PRIMARY KEY NOT NULL,
	"expiresAt" timestamp with time zone NOT NULL,
	"userId" integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "transactionTable" (
	"id" serial PRIMARY KEY NOT NULL,
	"amount" real NOT NULL,
	"bankId" integer NOT NULL,
	"userId" integer NOT NULL,
	"createdAt" timestamp DEFAULT now() NOT NULL,
	"merchant" text,
	"notes" text,
	"tag" text
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "userTable" (
	"id" serial PRIMARY KEY NOT NULL,
	"createdAt" timestamp DEFAULT now() NOT NULL,
	"email" text,
	"name" text,
	CONSTRAINT "userTable_email_unique" UNIQUE("email")
);
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "bankTable" ADD CONSTRAINT "bankTable_userId_userTable_id_fk" FOREIGN KEY ("userId") REFERENCES "public"."userTable"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "investmentTable" ADD CONSTRAINT "investmentTable_userId_userTable_id_fk" FOREIGN KEY ("userId") REFERENCES "public"."userTable"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "oauthAccountTable" ADD CONSTRAINT "oauthAccountTable_userId_userTable_id_fk" FOREIGN KEY ("userId") REFERENCES "public"."userTable"("id") ON DELETE no action ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "sessionTable" ADD CONSTRAINT "sessionTable_userId_userTable_id_fk" FOREIGN KEY ("userId") REFERENCES "public"."userTable"("id") ON DELETE no action ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "transactionTable" ADD CONSTRAINT "transactionTable_bankId_bankTable_id_fk" FOREIGN KEY ("bankId") REFERENCES "public"."bankTable"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "transactionTable" ADD CONSTRAINT "transactionTable_userId_userTable_id_fk" FOREIGN KEY ("userId") REFERENCES "public"."userTable"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
