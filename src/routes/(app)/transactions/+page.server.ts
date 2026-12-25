import { fail } from "@sveltejs/kit";
import {
  and,
  asc,
  desc,
  eq,
  gt,
  gte,
  inArray,
  isNull,
  lt,
  lte,
  or,
  sql,
} from "drizzle-orm";
import { inferTransactionMeta } from "#lib/categories.ts";
import { loadAccounts, moveBalance } from "#lib/server/accounts.ts";
import { db } from "#lib/server/db.ts";
import {
  accountStatementTable,
  accountTable,
  transactionTable,
} from "#lib/server/schema.ts";
import { syncStatementPaid } from "#lib/server/statementPaid.ts";

export const load = async ({ locals, url }) => {
  const userId = locals.user?.id!;
  const sortBy = url.searchParams.get("sortBy") || "desc"; // desc | asc | amount_desc | amount_asc
  const filterTransactionType =
    url.searchParams.get("filterTransactionType") || "all";
  const accountId = Number(url.searchParams.get("accountId")) || 0;
  const timeRange = url.searchParams.get("timeRange") || "all"; // all | this_month | last_month | last_30
  const tag = url.searchParams.get("tag") || "";
  const untagged = url.searchParams.get("untagged") === "1";
  const noMerchant = url.searchParams.get("noMerchant") === "1";

  const now = new Date();
  const dateConditions: ReturnType<typeof gte>[] = [];
  if (timeRange === "this_month") {
    dateConditions.push(
      gte(
        transactionTable.createdAt,
        new Date(now.getFullYear(), now.getMonth(), 1),
      ),
    );
  } else if (timeRange === "last_month") {
    dateConditions.push(
      gte(
        transactionTable.createdAt,
        new Date(now.getFullYear(), now.getMonth() - 1, 1),
      ),
      lte(
        transactionTable.createdAt,
        new Date(now.getFullYear(), now.getMonth(), 0, 23, 59, 59, 999),
      ),
    );
  } else if (timeRange === "last_30") {
    dateConditions.push(
      gte(transactionTable.createdAt, new Date(Date.now() - 30 * 86_400_000)),
    );
  }

  const orderByClause =
    sortBy === "asc"
      ? asc(transactionTable.createdAt)
      : sortBy === "amount_desc"
        ? desc(sql`ABS(${transactionTable.amount})`)
        : sortBy === "amount_asc"
          ? asc(sql`ABS(${transactionTable.amount})`)
          : desc(transactionTable.createdAt);

  const [accounts, transactions, allCounts, ccStatements] = await Promise.all([
    loadAccounts(userId),
    db.query.transactionTable.findMany({
      where: and(
        eq(transactionTable.userId, userId),
        filterTransactionType === "income"
          ? gt(transactionTable.amount, 0)
          : filterTransactionType === "expense"
            ? lt(transactionTable.amount, 0)
            : undefined,
        accountId ? eq(transactionTable.accountId, accountId) : undefined,
        tag ? eq(transactionTable.tag, tag) : undefined,
        untagged
          ? or(isNull(transactionTable.tag), eq(transactionTable.tag, ""))
          : undefined,
        noMerchant
          ? or(
              isNull(transactionTable.merchant),
              eq(transactionTable.merchant, ""),
            )
          : undefined,
        ...dateConditions,
      ),
      orderBy: orderByClause,
    }),
    db
      .select({
        untaggedCount: sql<number>`count(*) filter (where ${transactionTable.tag} is null or ${transactionTable.tag} = '')::int`,
        noMerchantCount: sql<number>`count(*) filter (where ${transactionTable.merchant} is null or ${transactionTable.merchant} = '')::int`,
      })
      .from(transactionTable)
      .where(eq(transactionTable.userId, userId)),
    db
      .select({
        id: accountStatementTable.id,
        dueDate: accountStatementTable.dueDate,
        statementBalance: accountStatementTable.statementBalance,
        institution: accountTable.institution,
        accountNo: accountTable.accountNo,
        productName: accountTable.productName,
      })
      .from(accountStatementTable)
      .innerJoin(
        accountTable,
        eq(accountStatementTable.accountId, accountTable.id),
      )
      .where(
        and(
          eq(accountStatementTable.userId, userId),
          eq(accountTable.type, "credit"),
        ),
      )
      .orderBy(desc(accountStatementTable.dueDate)),
  ]);

  return {
    accounts,
    transactions,
    ccStatements,
    untaggedCount: allCounts[0]?.untaggedCount ?? 0,
    noMerchantCount: allCounts[0]?.noMerchantCount ?? 0,
  };
};

export const actions = {
  add: async ({ request, locals }) => {
    const formData = await request.formData();

    const userId = locals.user?.id!;
    const rawAmount = Number(formData.get("amount"));
    const kind = formData.get("kind")?.toString(); // 'expense' | 'income' | undefined
    const requestedAccountId = Number(formData.get("accountId")) || 0;
    const merchantInput = formData.get("merchant")?.toString().trim() || null;
    const tagInput = formData.get("tag")?.toString().trim() || null;
    const notesInput = formData.get("notes")?.toString().trim() || null;
    const dateInput = formData.get("date")?.toString().trim() || null;

    const allAccounts = await db
      .select()
      .from(accountTable)
      .where(eq(accountTable.userId, userId));
    if (!allAccounts.length)
      return fail(400, { message: "Please add an account first" });

    const accountId =
      allAccounts.find((a) => a.id === requestedAccountId)?.id ??
      allAccounts[0].id;

    if (!rawAmount || Number.isNaN(rawAmount))
      return fail(400, { message: "Amount is required" });
    const amount =
      kind === "expense"
        ? -Math.abs(rawAmount)
        : kind === "income"
          ? Math.abs(rawAmount)
          : rawAmount;

    const meta = inferTransactionMeta(
      `${merchantInput ?? ""} ${notesInput ?? ""}`,
      amount,
    );
    const tag = tagInput || meta.tag;
    const parsedDate = dateInput ? new Date(dateInput) : new Date();
    const createdAt = Number.isNaN(parsedDate.getTime())
      ? new Date()
      : parsedDate;

    try {
      await db.transaction(async (tx) => {
        const rows = await tx
          .insert(transactionTable)
          .values({
            amount,
            merchant: merchantInput,
            tag,
            notes: notesInput,
            excludeFromCashflow: meta.excludeFromCashflow,
            accountId,
            userId,
            createdAt,
            source: "manual",
          })
          .returning();
        await moveBalance(tx, rows, 1);
      });
      return { message: "Transaction added successfully" };
    } catch (e) {
      return fail(500, { message: `Error adding Transaction: ${e}` });
    }
  },

  update: async ({ request, locals }) => {
    const userId = locals.user?.id!;
    const formData = await request.formData();

    const id = Number(formData.get("id"));
    const accountId = Number(formData.get("accountId"));
    const merchant = formData.get("merchant")?.toString();
    const notes = formData.get("notes")?.toString();
    const tag = formData.get("tag")?.toString() || null;
    const linkedRaw = formData.get("linkedStatementId")?.toString() || "";
    // Server guard: only a Credit Bill can link to a statement.
    const linkedStatementId =
      tag === "Credit Bill" && linkedRaw ? Number(linkedRaw) : null;
    const excludeFromCashflow =
      formData.get("excludeFromCashflow") === "on" ||
      linkedStatementId !== null;

    if (!id) return fail(400, { message: "Transaction ID is required." });
    if (!Number.isInteger(accountId) || accountId <= 0) {
      return fail(400, { message: "Valid account ID is required." });
    }

    const [ownedAccount] = await db
      .select({ id: accountTable.id })
      .from(accountTable)
      .where(
        and(eq(accountTable.id, accountId), eq(accountTable.userId, userId)),
      );
    if (!ownedAccount) return fail(400, { message: "Account not found." });
    if (
      linkedStatementId !== null &&
      (!Number.isInteger(linkedStatementId) || linkedStatementId <= 0)
    ) {
      return fail(400, { message: "Invalid linked statement." });
    }
    if (linkedStatementId) {
      const [stmt] = await db
        .select({ id: accountStatementTable.id })
        .from(accountStatementTable)
        .where(
          and(
            eq(accountStatementTable.id, linkedStatementId),
            eq(accountStatementTable.userId, userId),
          ),
        );
      if (!stmt) return fail(400, { message: "Linked statement not found." });
    }

    try {
      const [prev] = await db
        .select()
        .from(transactionTable)
        .where(
          and(eq(transactionTable.id, id), eq(transactionTable.userId, userId)),
        );
      if (
        prev?.linkedStatementId &&
        prev.tag === "Credit Bill" &&
        tag !== "Credit Bill"
      ) {
        return fail(400, {
          message: "Unlink the card bill before changing the tag.",
        });
      }
      // Imported (email/upload) transactions stay on the account they came from.
      await db.transaction(async (tx) => {
        const rows = await tx
          .update(transactionTable)
          .set({
            accountId: prev?.source === "manual" ? accountId : prev?.accountId,
            merchant,
            notes,
            tag,
            linkedStatementId,
            excludeFromCashflow,
          })
          .where(
            and(
              eq(transactionTable.id, id),
              eq(transactionTable.userId, userId),
            ),
          )
          .returning();
        // Undo the transaction's old effect, then apply the new one (its account or tag may have changed).
        if (prev) await moveBalance(tx, [prev], -1);
        await moveBalance(tx, rows, 1);
      });
      await syncStatementPaid([prev?.linkedStatementId, linkedStatementId]);
      return { message: "Transaction details updated successfully" };
    } catch (e) {
      console.error("Error updating transaction:", e);
      return fail(500, { message: "Error updating transaction details." });
    }
  },

  bulkUpdate: async ({ request, locals }) => {
    const userId = locals.user?.id!;
    const formData = await request.formData();
    let ids: number[] = [];
    try {
      ids = JSON.parse(formData.get("ids")?.toString() || "[]")
        .map(Number)
        .filter(Boolean);
    } catch {
      return fail(400, { message: "Invalid selection." });
    }
    if (!ids.length)
      return fail(400, { message: "Select at least one transaction." });

    const actionType = formData.get("actionType")?.toString();
    const value = formData.get("value")?.toString() ?? "";

    const patch: Partial<typeof transactionTable.$inferInsert> = {};
    if (actionType === "tag") patch.tag = value || null;
    else if (actionType === "removeTag") patch.tag = null;
    else if (actionType === "merchant") patch.merchant = value || null;
    else if (actionType === "removeMerchant") patch.merchant = null;
    else if (actionType === "exclude") patch.excludeFromCashflow = true;
    else if (actionType === "include") patch.excludeFromCashflow = false;
    else return fail(400, { message: "Unknown bulk action." });

    // A linked card bill keeps its 'Credit Bill' tag.
    const retag = patch.tag !== undefined && patch.tag !== "Credit Bill";
    const selected = and(
      eq(transactionTable.userId, userId),
      inArray(transactionTable.id, ids),
      retag ? isNull(transactionTable.linkedStatementId) : undefined,
    );
    const updated = await db.transaction(async (tx) => {
      const before =
        "tag" in patch
          ? await tx.select().from(transactionTable).where(selected)
          : [];
      const after = await tx
        .update(transactionTable)
        .set(patch)
        .where(selected)
        .returning();
      // A card row tagged 'Credit Bill' stops counting, and back.
      if ("tag" in patch) {
        await moveBalance(tx, before, -1);
        await moveBalance(tx, after, 1);
      }
      return after;
    });

    const skipped = ids.length - updated.length;
    return {
      message:
        `Updated ${updated.length} transaction(s).` +
        (skipped ? ` Skipped ${skipped} with a linked card bill.` : ""),
    };
  },

  delete: async ({ request, locals }) => {
    const userId = locals.user?.id!;
    const id = Number((await request.formData()).get("id"));
    if (!id) return fail(400, { message: "Transaction ID is required." });

    // Imported rows are the bank's record; they can be excluded from cashflow, not deleted.
    const [deleted] = await db.transaction(async (tx) => {
      const rows = await tx
        .delete(transactionTable)
        .where(
          and(
            eq(transactionTable.userId, userId),
            eq(transactionTable.id, id),
            eq(transactionTable.source, "manual"),
          ),
        )
        .returning();
      await moveBalance(tx, rows, -1);
      return rows;
    });
    if (!deleted)
      return fail(400, {
        message: "Only manual transactions can be deleted.",
      });
    await syncStatementPaid([deleted.linkedStatementId]);
    return { message: "Transaction deleted." };
  },
};
