export const googleProfileScopes = {
  birthdays: "https://www.googleapis.com/auth/user.birthday.read",
  phoneNumbers: "https://www.googleapis.com/auth/user.phonenumbers.read",
};

type PrimaryField = { metadata?: { primary?: boolean } };

function primary<Value extends PrimaryField>(fields: Value[] = []) {
  return (
    fields.find((field) => field.metadata?.primary) ??
    (fields.length === 1 ? fields[0] : undefined)
  );
}

export function parseGoogleProfile(profile: {
  birthdays?: (PrimaryField & {
    date?: { year?: number; month?: number; day?: number };
  })[];
  phoneNumbers?: (PrimaryField & { canonicalForm?: string; value?: string })[];
}) {
  const date = primary(profile.birthdays)?.date;
  let dob = "";
  if (date?.year && date.month && date.day) {
    const candidate = `${date.year}-${String(date.month).padStart(2, "0")}-${String(date.day).padStart(2, "0")}`;
    const parsed = new Date(`${candidate}T00:00:00Z`);
    if (
      /^\d{4}-\d{2}-\d{2}$/.test(candidate) &&
      !Number.isNaN(parsed.getTime()) &&
      parsed.toISOString().slice(0, 10) === candidate
    ) {
      dob = candidate;
    }
  }

  const number = primary(profile.phoneNumbers);
  const phone =
    (number?.canonicalForm ?? number?.value ?? "")
      .replace(/[\s()-]/g, "")
      .match(/^(?:\+91)?(\d{10})$/)?.[1] ?? "";
  return { dob, phone };
}

export async function fetchGoogleProfile(
  accessToken: string,
  scopes?: string[],
) {
  const fields = Object.entries(googleProfileScopes)
    .filter(([, scope]) => !scopes || scopes.includes(scope))
    .map(([field]) => field);
  if (!fields.length) return;

  try {
    const response = await fetch(
      `https://people.googleapis.com/v1/people/me?personFields=${fields.join(",")}`,
      {
        headers: { Authorization: `Bearer ${accessToken}` },
        signal: AbortSignal.timeout(3000),
      },
    );
    if (response.ok) return parseGoogleProfile(await response.json());
  } catch {
    return undefined;
  }
}
