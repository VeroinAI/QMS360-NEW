export function auditUserLabel(name: string | null | undefined, email?: string | null): string {
  const cleanName = name?.trim();
  const cleanEmail = email?.trim();
  if (!cleanName) return cleanEmail ? `(${cleanEmail})` : "";
  return cleanEmail ? `${cleanName} (${cleanEmail})` : cleanName;
}
