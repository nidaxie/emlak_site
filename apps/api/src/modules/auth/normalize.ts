export function normalizeEmail(email: string) {
  return email.trim().toLowerCase();
}

export function blankToNull(value: string | null | undefined) {
  if (value === undefined) {
    return undefined;
  }

  // Optional DTO fields let an explicit null through: treat it as "clear".
  if (value === null) {
    return null;
  }

  const trimmed = value.trim();
  return trimmed.length === 0 ? null : trimmed;
}
