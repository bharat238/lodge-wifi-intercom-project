import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { z } from '@lodgelink/shared';

const placeholderPattern = /^(?:change[_ -]*me|replace[_ -]*me|default|lodgelink-lan-coturn)/i;

const nonPlaceholderString = z
  .string()
  .trim()
  .min(1)
  .refine((value) => !placeholderPattern.test(value), 'must not be a placeholder value');

const secretString = z
  .string()
  .trim()
  .refine((value) => Buffer.byteLength(value, 'utf8') >= 32, 'must contain at least 32 bytes')
  .refine((value) => !placeholderPattern.test(value), 'must not be a placeholder value');

const base64Key = z
  .string()
  .trim()
  .superRefine((value, context) => {
    if (!/^[A-Za-z0-9+/]+={0,2}$/.test(value)) {
      context.addIssue({ code: 'custom', message: 'must be a base64-encoded 32-byte key' });
      return;
    }

    const decoded = Buffer.from(value, 'base64');
    if (decoded.length !== 32 || decoded.toString('base64') !== value) {
      context.addIssue({ code: 'custom', message: 'must be a base64-encoded 32-byte key' });
    }
  })
  .transform((value) => Buffer.from(value, 'base64'));

function isHttpOrigin(value: string): boolean {
  try {
    const url = new URL(value);
    return (
      (url.protocol === 'http:' || url.protocol === 'https:') &&
      url.origin === value.replace(/\/$/, '') &&
      url.username.length === 0 &&
      url.password.length === 0
    );
  } catch {
    return false;
  }
}

function isPostgresUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return (
      (url.protocol === 'postgres:' || url.protocol === 'postgresql:') &&
      url.hostname.length > 0 &&
      url.username.length > 0 &&
      url.password.length > 0 &&
      !placeholderPattern.test(decodeURIComponent(url.password))
    );
  } catch {
    return false;
  }
}

function isHttpsUrl(value: string): boolean {
  try {
    return new URL(value).protocol === 'https:';
  } catch {
    return false;
  }
}

function isHttpsOrigin(value: string): boolean {
  try {
    const url = new URL(value);
    return (
      url.protocol === 'https:' &&
      url.origin === value.replace(/\/$/, '') &&
      url.username.length === 0 &&
      url.password.length === 0
    );
  } catch {
    return false;
  }
}

const postgresUrl = z
  .string()
  .trim()
  .refine(isPostgresUrl, 'must be a PostgreSQL URL with a real password');
const httpOrigin = z
  .string()
  .trim()
  .refine(isHttpOrigin, 'must be an HTTP(S) origin without a path');
const httpsOrigin = z
  .string()
  .trim()
  .refine(isHttpsOrigin, 'must be an HTTPS origin without credentials or a path');

const rawConfigSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    HOST: z.string().trim().min(1).default('0.0.0.0'),
    PORT: z.coerce.number().int().min(1).max(65_535).default(3000),
    DATABASE_URL: postgresUrl,
    MIGRATION_DATABASE_URL: postgresUrl.optional(),
    APP_ORIGIN: httpOrigin.default('https://lodge.lan'),
    PORTAL_BASE_URL: httpOrigin.default('http://lodge.lan'),
    TOKEN_ENC_KEY_1: base64Key,
    TOKEN_ENC_KEY_2: base64Key.optional(),
    TOKEN_ENC_ACTIVE_KEY_ID: z.coerce.number().int().min(1).max(2).default(1),
    SESSION_PEPPER: base64Key,
    ROUTER_MODE: z.enum(['fake', 'mikrotik']).default('fake'),
    ALLOW_FAKE_ROUTER: z
      .enum(['true', 'false'])
      .default('false')
      .transform((value) => value === 'true'),
    ROUTER_URL: httpsOrigin.optional(),
    ROUTER_USER: nonPlaceholderString.optional(),
    ROUTER_PASSWORD: nonPlaceholderString.optional(),
    ROUTER_CA_PATH: nonPlaceholderString.optional(),
    ROUTER_HOTSPOT_SERVER: nonPlaceholderString.optional(),
    ROUTER_HOTSPOT_PROFILE: nonPlaceholderString.optional(),
    TURN_SECRET: secretString,
    TURN_HOST: z.string().trim().min(1).default('lodge.lan'),
    WHATSAPP_MODE: z.enum(['link', 'cloud']).default('link'),
    WHATSAPP_TOKEN: nonPlaceholderString.optional(),
    WHATSAPP_PHONE_NUMBER_ID: nonPlaceholderString.optional(),
    LOG_RETENTION_DAYS: z.coerce.number().int().min(1).max(3650).default(180),
    RETENTION_PII_DAYS: z.coerce.number().int().min(1).max(3650).default(180),
    APK_STORAGE_DIR: z.string().trim().min(1).default('/data/apk'),
    LODGE_CA_CERT_PATH: z.string().trim().min(1).optional(),
    TZ: z.literal('Asia/Kolkata').default('Asia/Kolkata'),
  })
  .superRefine((config, context) => {
    if (config.NODE_ENV === 'production' && !isHttpsUrl(config.APP_ORIGIN)) {
      context.addIssue({
        code: 'custom',
        path: ['APP_ORIGIN'],
        message: 'must use HTTPS in production',
      });
    }

    if (
      config.NODE_ENV === 'production' &&
      config.ROUTER_MODE === 'fake' &&
      !config.ALLOW_FAKE_ROUTER
    ) {
      context.addIssue({
        code: 'custom',
        path: ['ALLOW_FAKE_ROUTER'],
        message: 'must be true to use the fake router in production',
      });
    }

    if (config.TOKEN_ENC_ACTIVE_KEY_ID === 2 && !config.TOKEN_ENC_KEY_2) {
      context.addIssue({
        code: 'custom',
        path: ['TOKEN_ENC_KEY_2'],
        message: 'is required when TOKEN_ENC_ACTIVE_KEY_ID is 2',
      });
    }

    if (config.ROUTER_MODE === 'mikrotik') {
      const requiredRouterSettings: Array<[keyof typeof config, string | undefined]> = [
        ['ROUTER_URL', config.ROUTER_URL],
        ['ROUTER_USER', config.ROUTER_USER],
        ['ROUTER_PASSWORD', config.ROUTER_PASSWORD],
        ['ROUTER_CA_PATH', config.ROUTER_CA_PATH],
        ['ROUTER_HOTSPOT_SERVER', config.ROUTER_HOTSPOT_SERVER],
        ['ROUTER_HOTSPOT_PROFILE', config.ROUTER_HOTSPOT_PROFILE],
      ];

      for (const [field, value] of requiredRouterSettings) {
        if (!value) {
          context.addIssue({
            code: 'custom',
            path: [field],
            message: 'is required when ROUTER_MODE is mikrotik',
          });
        }
      }
    }

    if (config.WHATSAPP_MODE === 'cloud') {
      if (!config.WHATSAPP_TOKEN) {
        context.addIssue({
          code: 'custom',
          path: ['WHATSAPP_TOKEN'],
          message: 'is required when WHATSAPP_MODE is cloud',
        });
      }
      if (!config.WHATSAPP_PHONE_NUMBER_ID) {
        context.addIssue({
          code: 'custom',
          path: ['WHATSAPP_PHONE_NUMBER_ID'],
          message: 'is required when WHATSAPP_MODE is cloud',
        });
      }
    }
  });

export const serverConfigSchema = rawConfigSchema.transform((config) => ({
  nodeEnv: config.NODE_ENV,
  host: config.HOST,
  port: config.PORT,
  databaseUrl: config.DATABASE_URL,
  migrationDatabaseUrl: config.MIGRATION_DATABASE_URL,
  appOrigin: config.APP_ORIGIN,
  portalBaseUrl: config.PORTAL_BASE_URL,
  tokenEncryptionKeys: config.TOKEN_ENC_KEY_2
    ? { 1: config.TOKEN_ENC_KEY_1, 2: config.TOKEN_ENC_KEY_2 }
    : { 1: config.TOKEN_ENC_KEY_1 },
  tokenEncryptionActiveKeyId: config.TOKEN_ENC_ACTIVE_KEY_ID,
  sessionPepper: config.SESSION_PEPPER,
  routerMode: config.ROUTER_MODE,
  allowFakeRouter: config.ALLOW_FAKE_ROUTER,
  routerUrl: config.ROUTER_URL,
  routerUser: config.ROUTER_USER,
  routerPassword: config.ROUTER_PASSWORD,
  routerCaPath: config.ROUTER_CA_PATH,
  routerHotspotServer: config.ROUTER_HOTSPOT_SERVER,
  routerHotspotProfile: config.ROUTER_HOTSPOT_PROFILE,
  turnSecret: config.TURN_SECRET,
  turnHost: config.TURN_HOST,
  whatsappMode: config.WHATSAPP_MODE,
  whatsappToken: config.WHATSAPP_TOKEN,
  whatsappPhoneNumberId: config.WHATSAPP_PHONE_NUMBER_ID,
  logRetentionDays: config.LOG_RETENTION_DAYS,
  retentionPiiDays: config.RETENTION_PII_DAYS,
  apkStorageDir: config.APK_STORAGE_DIR,
  lodgeCaCertPath: config.LODGE_CA_CERT_PATH,
  timezone: config.TZ,
}));

export type ServerConfig = z.output<typeof serverConfigSchema>;

export class ConfigValidationError extends Error {
  constructor(details: string) {
    super(`Invalid server configuration:\n${details}`);
    this.name = 'ConfigValidationError';
  }
}

export function parseConfig(env: Record<string, string | undefined>): ServerConfig {
  const result = serverConfigSchema.safeParse(env);
  if (!result.success) {
    const details = result.error.issues
      .map((issue) => `${issue.path.join('.') || 'environment'}: ${issue.message}`)
      .join('\n');
    throw new ConfigValidationError(details);
  }

  return result.data;
}

export function loadConfig(): ServerConfig {
  const envFilePath = fileURLToPath(new URL('../../../.env', import.meta.url));
  if (existsSync(envFilePath)) {
    process.loadEnvFile(envFilePath);
  }

  return parseConfig(process.env);
}
