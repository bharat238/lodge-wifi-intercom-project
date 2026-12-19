const commonPasswords = new Set([
  'password123456',
  'qwerty123456',
  'welcome123456',
  'lodgelink1234',
  'administrator',
]);

export function isAcceptableStaffPassword(password: string): boolean {
  return password.length >= 12 && !commonPasswords.has(password.toLowerCase());
}
