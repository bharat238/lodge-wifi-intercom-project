export function formatTokenGrouped(value: string): string {
  const normalized = value.replace(/[^A-Za-z0-9]/g, '');
  return normalized.match(/.{1,4}/g)?.join(' ') ?? normalized;
}
