import assert from "node:assert/strict";
import test from "node:test";
import { INSTITUTIONS, inferInstitution } from "#lib/institutions.ts";
import { encryptSecret } from "./crypto";
import {
  getCandidatePdfPasswords,
  getPdfPasswordHint,
  getSavedAccountPdfPasswords,
  inferAccountTypeFromHeader,
  inferStatementEmailAccountType,
} from "./pdfPasswords";

test("generates candidate PDF passwords across institutions and saved secrets", () => {
  const pwds = getCandidatePdfPasswords({
    name: "Asha Sharma",
    dob: "1998-05-14",
    institution: "AXIS BANK",
  });
  assert.ok(pwds.includes("ASHA1405"));
  assert.ok(pwds.includes("14051998"));

  const sbiPwds = getCandidatePdfPasswords({
    dob: "1982-09-16",
    phone: "9876512345",
    institution: "STATE BANK OF INDIA",
  });
  assert.equal(sbiPwds[0], "12345160982");

  const sbiYonoPwds = getCandidatePdfPasswords({
    name: "Asha Sharma",
    dob: "2004-11-15",
    phone: "9876512345",
    institution: "STATE BANK OF INDIA",
  });
  assert.ok(sbiYonoPwds.includes("12345151104"));

  const prevKey = process.env.DATA_ENCRYPTION_KEY;
  process.env.DATA_ENCRYPTION_KEY =
    "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";
  try {
    const hdfcSavingsPwds = getCandidatePdfPasswords({
      name: "Asha Sharma",
      dob: "1998-05-14",
      customPasswords: getSavedAccountPdfPasswords(
        [
          {
            institution: "HDFC BANK",
            type: "savings",
            pdfPassword: encryptSecret("12345678"),
          },
          {
            institution: "ICICI BANK",
            type: "savings",
            pdfPassword: encryptSecret("other"),
          },
        ],
        "HDFC BANK",
        "savings",
      ),
      institution: "HDFC BANK",
      accountType: "savings",
    });
    assert.deepEqual(hdfcSavingsPwds, ["12345678"]);
  } finally {
    if (prevKey === undefined) delete process.env.DATA_ENCRYPTION_KEY;
    else process.env.DATA_ENCRYPTION_KEY = prevKey;
  }

  const hdfcCcPwds = getCandidatePdfPasswords({
    name: "Asha Sharma",
    dob: "1998-05-14",
    customPassword: "12345678",
    institution: "HDFC BANK",
    accountType: "credit",
  });
  assert.deepEqual(hdfcCcPwds, ["12345678", "ASHA1405", "asha1405"]);

  assert.equal(
    inferAccountTypeFromHeader(
      "statements@hdfcbank.net Your HDFC Bank - Millennia Credit Card Statement",
    ),
    "credit",
  );
  assert.equal(
    inferAccountTypeFromHeader(
      "Your HDFC Bank Savings Account Statement - Nov 2026",
    ),
    "savings",
  );
  assert.equal(inferAccountTypeFromHeader("Your HDFC Bank E-Statement"), null);

  // Yes Bank credit cards unlock with the DOB as DDMMYYYY only
  assert.deepEqual(
    getCandidatePdfPasswords({
      name: "Jonathan",
      dob: "1990-02-03",
      institution: "YES BANK",
      accountType: "credit",
    }),
    ["03021990"],
  );
  // No rule (SBI Card, unknown bank) means ask the user, never try other banks' formats
  const me = { name: "Jonathan", dob: "1990-02-03", phone: "9876512345" };
  assert.deepEqual(
    getCandidatePdfPasswords({ ...me, institution: "FEDERAL BANK" }),
    [],
  );
  assert.deepEqual(
    getCandidatePdfPasswords({
      ...me,
      institution: "STATE BANK OF INDIA",
      accountType: "credit",
    }),
    [],
  );
  // Unknown bank (manual upload): every rule's profile-derived candidates, including Yes Bank's DDMMYYYY
  assert.ok(
    getCandidatePdfPasswords({ ...me, institution: null }).includes("03021990"),
  );
  // HDFC savings never auto-unlocks or guesses from DOB
  assert.deepEqual(
    getCandidatePdfPasswords({
      institution: "HDFC BANK",
      accountType: "savings",
      name: "Jo",
      dob: "1990-02-03",
    }),
    [],
  );
});

test("selects statement password hints from email metadata", () => {
  const hintFor = (from: string, subject: string) => {
    const institution = inferInstitution(from);
    return getPdfPasswordHint(
      institution,
      inferStatementEmailAccountType(institution, { from, subject }),
    );
  };
  const subject = "Your e-statement";
  const savingsFrom = "SBI <CBSSBI.CAS@alerts.sbi.bank.in>";
  const savingsHint =
    INSTITUTIONS["STATE BANK OF INDIA"].savings?.pdfPasswordHint;
  assert.ok(savingsHint);
  assert.equal(hintFor(savingsFrom, subject), savingsHint);
  const cardFrom = "SBI Card <Statements@sbicard.com>";
  assert.equal(hintFor(cardFrom, subject), null);
  const otherSbiFrom = "SBI <statements@example.com>";
  assert.equal(hintFor(otherSbiFrom, "Your credit card statement"), null);
  const unknownFrom = "statements@example.com";
  assert.equal(hintFor(unknownFrom, "SBI Savings Account Statement"), null);
});
