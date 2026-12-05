const contactEmailPattern = /^[A-Za-z0-9_+-]+(?:\.[A-Za-z0-9_+-]+)*@[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?)+$/;

export function parseContactEmail(value: unknown): string | null {
  if (typeof value !== "string" || value.length > 254 || /[\x00-\x1f\x7f]/.test(value)) return null;
  const email = value.trim();
  if (!contactEmailPattern.test(email)) return null;
  const [local, domain] = email.split("@");
  return local.length <= 64 ? local + "@" + domain.toLowerCase() : null;
}

export function sellerEmailHref(value: unknown): string | null {
  const email = parseContactEmail(value);
  return email ? "mailto:" + email : null;
}
