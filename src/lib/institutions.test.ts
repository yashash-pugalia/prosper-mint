import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import test from "node:test";
import {
  ALL_STATEMENTS_QUERY,
  INSTITUTIONS,
  STATEMENT_PROVIDERS,
  inferInstitution,
  senderFor,
  statementProviderQuery,
} from "./institutions";

test("institution registry: logos exist, inference, senders and Add Account providers", () => {
  for (const inst of Object.values(INSTITUTIONS)) {
    assert.ok(inst.logo && existsSync(`static${inst.logo}`), inst.name);
  }
  assert.equal(inferInstitution("Axis Amex offers"), "AMERICAN EXPRESS");
  assert.equal(
    inferInstitution("statements@federalbank.co.in"),
    "FEDERAL BANK",
  );
  assert.equal(inferInstitution("nothing here"), null);
  assert.equal(
    senderFor("ICICI BANK", "credit", "statementSender"),
    "credit_cards@icici.bank.in",
  );
  assert.equal(
    senderFor("ICICI BANK", "savings", "statementSender"),
    undefined,
  );
  assert.match(
    statementProviderQuery("STATE BANK OF INDIA"),
    /cbssbi\.cas@alerts\.sbi\.bank\.in OR Statements@sbicard\.com/,
  );
  assert.doesNotMatch(ALL_STATEMENTS_QUERY, /\(bank\.in/);
  for (const sender of [
    "Emailstatements.cards@hdfcbank.bank.in",
    "Statements@sbicard.com",
    "fedmail@federal.bank.in",
  ])
    assert.ok(ALL_STATEMENTS_QUERY.includes(sender), sender);
  const labels = STATEMENT_PROVIDERS.map((p) => p.label);
  assert.deepEqual(
    labels,
    [...labels].sort((a, b) => a.localeCompare(b)),
  );
  const sbi = STATEMENT_PROVIDERS.find((p) => p.id === "STATE BANK OF INDIA");
  assert.deepEqual(sbi?.supports, ["savings", "credit"]);
  assert.deepEqual(sbi?.beta, ["credit"]);
  assert.deepEqual(
    STATEMENT_PROVIDERS.find((p) => p.id === "HDFC BANK")?.beta,
    ["savings"],
  );
  assert.ok(!STATEMENT_PROVIDERS.some((p) => p.id === "AMERICAN EXPRESS"));
  assert.deepEqual(STATEMENT_PROVIDERS.find((p) => p.id === "YES BANK")?.beta, [
    "credit",
  ]);
});
