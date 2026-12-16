import { createInterface } from 'node:readline/promises';
import { stdin, stdout } from 'node:process';
import { hashPassword } from '../security/crypto.js';
import { createDatabaseClient } from '../db/client.js';
import { ConfigValidationError, loadConfig } from '../config.js';
import { createDrizzleAuthRepository } from './repository.js';
import { encryptTotpSecret, generateTotpSecret, totpProvisioningUri } from './totp.js';
import { isAcceptableStaffPassword } from './password-policy.js';

async function readSecret(label: string): Promise<string> {
  if (!stdin.isTTY || !stdin.setRawMode) {
    throw new Error('create-admin requires an interactive terminal for password entry');
  }

  stdout.write(label);
  stdin.setRawMode(true);
  stdin.resume();

  return new Promise((resolve, reject) => {
    let value = '';
    const cleanup = (): void => {
      stdin.removeListener('data', onData);
      stdin.setRawMode(false);
      stdin.pause();
      stdout.write('\n');
    };
    const onData = (chunk: Buffer): void => {
      for (const character of chunk.toString('utf8')) {
        if (character === '\u0003') {
          cleanup();
          reject(new Error('Admin setup cancelled'));
          return;
        }
        if (character === '\r' || character === '\n') {
          cleanup();
          resolve(value);
          return;
        }
        if (character === '\u0008' || character === '\u007f') {
          value = value.slice(0, -1);
        } else if (character >= ' ') {
          value += character;
        }
      }
    };
    stdin.on('data', onData);
  });
}

async function main(): Promise<void> {
  const config = loadConfig();
  const readline = createInterface({ input: stdin, output: stdout });
  let username: string;
  let displayName: string;

  try {
    username = (await readline.question('Admin username: ')).trim();
    displayName = (await readline.question('Admin display name: ')).trim();
  } finally {
    readline.close();
  }

  if (!/^[a-zA-Z0-9._-]{3,64}$/.test(username)) {
    throw new Error(
      'Username must be 3-64 characters using letters, numbers, dot, underscore or hyphen',
    );
  }
  if (displayName.length < 1 || displayName.length > 100) {
    throw new Error('Display name must be between 1 and 100 characters');
  }

  const password = await readSecret('Admin password (hidden): ');
  const confirmation = await readSecret('Confirm password (hidden): ');
  if (password !== confirmation) {
    throw new Error('Passwords do not match');
  }
  if (!isAcceptableStaffPassword(password)) {
    throw new Error('Password must be at least 12 characters and not a common password');
  }

  const totpSecret = generateTotpSecret();
  const client = createDatabaseClient(config.databaseUrl);
  try {
    const repository = createDrizzleAuthRepository(client.db);
    await repository.createFirstAdmin({
      username,
      displayName,
      passwordHash: await hashPassword(password),
      totpSecretEnc: encryptTotpSecret(
        totpSecret,
        config.tokenEncryptionActiveKeyId,
        config.tokenEncryptionKeys,
      ),
    });
  } finally {
    await client.close();
  }

  stdout.write(
    'First admin created. Add this account to an authenticator before closing this terminal:\n',
  );
  stdout.write(`${totpProvisioningUri(totpSecret, username)}\n`);
}

void main().catch((error: unknown) => {
  if (error instanceof ConfigValidationError) {
    console.error(error.message);
  } else {
    console.error('Admin setup failed:', error);
  }
  process.exitCode = 1;
});
