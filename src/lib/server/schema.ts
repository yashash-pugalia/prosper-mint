import {
	boolean,
	date,
	integer,
	pgTable,
	primaryKey,
	real,
	serial,
	text,
	timestamp,
	uniqueIndex
} from 'drizzle-orm/pg-core';

export const userTable = pgTable('userTable', {
	id: serial('id').primaryKey(),
	createdAt: timestamp('createdAt').defaultNow().notNull(),
	email: text('email').unique(),
	name: text('name'),
	dob: date('dob', { mode: 'string' }),
	phone: text('phone')
});
export const sessionTable = pgTable('sessionTable', {
	id: text('id').primaryKey(),
	expiresAt: timestamp('expiresAt', { withTimezone: true, mode: 'date' }).notNull(),
	userId: integer('userId')
		.notNull()
		.references(() => userTable.id)
});
export const oauthAccountTable = pgTable(
	'oauthAccountTable',
	{
		providerId: text('providerId').notNull(),
		providerUserId: text('providerUserId').notNull(),
		userId: integer('userId')
			.notNull()
			.references(() => userTable.id)
	},
	(table) => ({ pk: primaryKey({ columns: [table.providerId, table.providerUserId] }) })
);

export const accountTable = pgTable('accountTable', {
	id: serial('id').primaryKey(),
	type: text('type').$type<'savings' | 'credit' | 'cash'>().default('savings').notNull(),
	accountNo: text('accountNo').notNull(),
	balance: real('balance').default(0).notNull(),
	// TODO: feat? balance history an array storing balance and timestamp?
	ifsc: text('ifsc'),
	institution: text('institution').notNull(),
	swift: text('swift'),
	userId: integer('userId')
		.notNull()
		.references(() => userTable.id, { onDelete: 'cascade' }),
	creditLimit: real('creditLimit'),
	availableLimit: real('availableLimit'),
	productName: text('cardName'),
	minimumDue: real('minimumDue'),
	dueDate: date('dueDate', { mode: 'string' }),
	statementDate: date('statementDate', { mode: 'string' }),
	includeInNetWorth: boolean('includeInNetWorth').default(true).notNull(),
	status: text('status').$type<'active' | 'closed'>().default('active').notNull(),
	pdfPassword: text('pdfPassword'),
	lastSyncedAt: timestamp('lastSyncedAt', { withTimezone: true, mode: 'date' })
});

export const transactionTable = pgTable('transactionTable', {
	id: serial('id').primaryKey(),
	amount: real('amount').notNull(),
	accountId: integer('accountId')
		.references(() => accountTable.id, { onDelete: 'cascade' })
		.notNull(),
	userId: integer('userId')
		.notNull()
		.references(() => userTable.id, { onDelete: 'cascade' }),
	createdAt: timestamp('createdAt').defaultNow().notNull(),
	merchant: text('merchant'),
	notes: text('notes'),
	tag: text('tag'),
	source: text('source').$type<'manual' | 'email'>().default('manual').notNull(),
	gmailMessageId: text('gmailMessageId').unique(),
	gmailConnectionId: integer('gmailConnectionId').references(() => gmailConnectionTable.id, {
		onDelete: 'set null'
	}),
	excludeFromCashflow: boolean('excludeFromCashflow').default(false).notNull(),
	linkedCcBillAccountId: integer('linkedCcBillAccountId').references(() => accountTable.id, {
		onDelete: 'set null'
	})
});

export const accountStatementTable = pgTable(
	'accountStatementTable',
	{
		id: serial('id').primaryKey(),
		userId: integer('userId')
			.notNull()
			.references(() => userTable.id, { onDelete: 'cascade' }),
		accountId: integer('accountId')
			.notNull()
			.references(() => accountTable.id, { onDelete: 'cascade' }),
		statementDate: date('statementDate', { mode: 'string' }),
		periodStart: date('periodStart', { mode: 'string' }),
		dueDate: date('dueDate', { mode: 'string' }),
		totalAmountDue: real('totalAmountDue').default(0).notNull(),
		minimumAmountDue: real('minimumAmountDue'),
		closingBalance: real('closingBalance'),
		amountPaid: real('amountPaid').default(0).notNull(),
		paid: boolean('paid').default(false).notNull(),
		source: text('source').$type<'gmail' | 'upload'>().default('gmail').notNull(),
		gmailConnectionId: integer('gmailConnectionId').references(() => gmailConnectionTable.id, {
			onDelete: 'set null'
		}),
		gmailMessageId: text('gmailMessageId'),
		filename: text('filename'),
		storageKey: text('storageKey'),
		sha256: text('sha256'),
		sizeBytes: integer('sizeBytes'),
		createdAt: timestamp('createdAt').defaultNow().notNull()
	},
	(table) => ({
		accountMessageIdx: uniqueIndex('cc_cycle_account_msg_idx').on(
			table.accountId,
			table.gmailMessageId
		),
		accountShaIdx: uniqueIndex('cc_cycle_account_sha_idx').on(table.accountId, table.sha256)
	})
);

export const gmailConnectionTable = pgTable(
	'gmailConnectionTable',
	{
		id: serial('id').primaryKey(),
		userId: integer('userId')
			.notNull()
			.references(() => userTable.id, { onDelete: 'cascade' }),
		email: text('email').notNull(),
		accessToken: text('accessToken'),
		refreshToken: text('refreshToken'),
		tokenExpiresAt: timestamp('tokenExpiresAt', { withTimezone: true, mode: 'date' }),
		historyId: text('historyId'),
		lastSyncedAt: timestamp('lastSyncedAt', { withTimezone: true, mode: 'date' }),
		status: text('status').$type<'active' | 'revoked' | 'error'>().default('active').notNull(),
		createdAt: timestamp('createdAt').defaultNow().notNull()
	},
	(table) => ({
		userEmailIdx: uniqueIndex('gmail_connection_user_email_idx').on(table.userId, table.email)
	})
);

export const emailOtpTable = pgTable('emailOtpTable', {
	id: serial('id').primaryKey(),
	email: text('email').notNull().unique(),
	codeHash: text('codeHash').notNull(),
	expiresAt: timestamp('expiresAt', { withTimezone: true, mode: 'date' }).notNull(),
	attempts: integer('attempts').default(0).notNull()
});
