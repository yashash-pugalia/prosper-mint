import {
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
	name: text('name')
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
	type: text('type').$type<'savings' | 'credit'>().default('savings').notNull(),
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
	availableLimit: real('availableLimit')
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
	source: text('source').$type<'manual' | 'csv' | 'email'>().default('manual').notNull(),
	gmailMessageId: text('gmailMessageId').unique(),
	gmailConnectionId: integer('gmailConnectionId').references(() => gmailConnectionTable.id, {
		onDelete: 'set null'
	})
});

export const investmentTable = pgTable('investmentTable', {
	id: serial('id').primaryKey(),
	createdAt: timestamp('createdAt').defaultNow().notNull(),
	userId: integer('userId')
		.notNull()
		.references(() => userTable.id, { onDelete: 'cascade' }),
	amount: real('amount').notNull(),
	name: text('name').notNull(),
	type: text('type').notNull(), // stock mf fd
	quantity: integer('quantity').notNull()
});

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
