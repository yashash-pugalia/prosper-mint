import {
  INSTITUTIONS,
  getInstitution,
  passwordRuleFor,
} from "#lib/institutions.ts";
import { decryptSecret } from "./crypto";

export interface PasswordRuleInput {
  name?: string | null;
  dob?: string | Date | null; // YYYY-MM-DD
  phone?: string | null;
  institution?: string | null;
  accountType?: "savings" | "credit" | null;
  customPassword?: string | null;
  customPasswords?: (string | null | undefined)[];
}

/** Returns a user-facing PDF password hint for banks that cannot be auto-unlocked. */
export function getPdfPasswordHint(
  institution?: string | null,
  type?: "savings" | "credit" | null,
): string | null {
  const inst = getInstitution(institution);
  return (
    (type
      ? inst?.[type]?.pdfPasswordHint
      : (inst?.credit?.pdfPasswordHint ?? inst?.savings?.pdfPasswordHint)) ??
    null
  );
}

/** Infers statement account type from email headers or filename when unambiguous. */
export function inferAccountTypeFromHeader(
  header: string,
): "savings" | "credit" | null {
  const lower = header.toLowerCase();
  if (lower.includes("credit card") || lower.includes(".cards@"))
    return "credit";
  if (lower.includes("savings") || lower.includes("current account"))
    return "savings";
  return null;
}

export function inferStatementEmailAccountType(
  institution: string | null,
  { from, subject }: { from: string; subject: string },
): "savings" | "credit" | null {
  const sender = (from.match(/<([^<>]+)>\s*$/)?.[1] ?? from)
    .trim()
    .toLowerCase();
  const config = getInstitution(institution);
  if (sender === config?.credit?.statementSender?.toLowerCase())
    return "credit";
  if (sender === config?.savings?.statementSender?.toLowerCase())
    return "savings";
  return inferAccountTypeFromHeader(`${from} ${subject}`);
}

/** Collects saved per-account PDF passwords matching the inferred bank/type (or all if unknown). */
export function getSavedAccountPdfPasswords(
  accounts: { institution: string; type: string; pdfPassword: string | null }[],
  institution?: string | null,
  accountType?: "savings" | "credit" | null,
): string[] {
  const inst = institution?.toUpperCase() ?? null;
  return accounts
    .filter(
      (a) =>
        Boolean(a.pdfPassword?.trim()) &&
        (!inst || a.institution.toUpperCase() === inst) &&
        (!accountType || a.type === accountType),
    )
    .map((a) => decryptSecret(a.pdfPassword))
    .filter((pwd): pwd is string => Boolean(pwd));
}

/** Builds an ordered, deduplicated list of candidate PDF passwords to try. */
export function getCandidatePdfPasswords(input: PasswordRuleInput): string[] {
  const candidates: string[] = [];
  if (input.customPassword?.trim()) {
    candidates.push(input.customPassword.trim());
  }
  for (const pwd of input.customPasswords ?? []) {
    if (pwd?.trim()) candidates.push(pwd.trim());
  }

  const letters = (input.name ?? "").replace(/[^a-zA-Z]/g, "");
  const first4 = letters.slice(0, 4);
  const phoneDigits = (input.phone ?? "").replace(/\D/g, "");
  const mobileLast5 = phoneDigits.length >= 5 ? phoneDigits.slice(-5) : "";

  const dobStr =
    input.dob instanceof Date
      ? `${input.dob.getFullYear()}-${String(input.dob.getMonth() + 1).padStart(2, "0")}-${String(input.dob.getDate()).padStart(2, "0")}`
      : typeof input.dob === "string"
        ? input.dob
        : "";
  const dobMatch = dobStr.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  const [, yyyy = "", mm = "", dd = ""] = dobMatch ?? [];
  const ddmm = dobMatch ? `${dd}${mm}` : "";
  const ddmmyy = dobMatch ? `${dd}${mm}${yyyy.slice(-2)}` : "";
  const ddmmyyyy = dobMatch ? `${dd}${mm}${yyyy}` : "";
  const ctx = { first4, ddmm, ddmmyy, ddmmyyyy, mobileLast5 };
  const type = input.accountType ?? null;
  const known = getInstitution(input.institution);

  // Known institution: only its own rule (none = the user supplies the password; never another bank's format).
  // Unknown institution (e.g. a manual upload, where the bank can't be read before unlocking): every rule's candidates from the profile.
  const own = known ? passwordRuleFor(known, type) : undefined;
  const rules = known
    ? [own]
    : Object.values(INSTITUTIONS).map((i) => passwordRuleFor(i, type));
  for (const rule of rules) candidates.push(...(rule?.(ctx) ?? []));
  if (dobMatch && first4.length !== 4 && (own || !known)) {
    candidates.push(ddmmyyyy, ddmm);
  }

  return [...new Set(candidates)];
}
