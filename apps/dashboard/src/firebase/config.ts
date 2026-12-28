export interface FirebaseEnvConfig {
  apiKey: string;
  authDomain: string;
  projectId: string;
  storageBucket: string;
  messagingSenderId: string;
  appId: string;
}

export interface TurnServerConfig {
  url: string;
  username: string;
  credential: string;
}

export const REQUIRED_FIREBASE_ENV_KEYS = [
  'VITE_FIREBASE_API_KEY',
  'VITE_FIREBASE_AUTH_DOMAIN',
  'VITE_FIREBASE_PROJECT_ID',
  'VITE_FIREBASE_STORAGE_BUCKET',
  'VITE_FIREBASE_MESSAGING_SENDER_ID',
  'VITE_FIREBASE_APP_ID',
] as const;

export type RequiredFirebaseEnvKey = (typeof REQUIRED_FIREBASE_ENV_KEYS)[number];

export interface AppRuntimeConfig {
  firebase: FirebaseEnvConfig | null;
  missingEnvKeys: RequiredFirebaseEnvKey[];
  apkUrl: string;
  turn: TurnServerConfig | null;
  iceServers: RTCIceServer[];
}

function readEnvValue(key: keyof ImportMetaEnv): string {
  const raw = import.meta.env[key];
  return typeof raw === 'string' ? raw.trim() : '';
}

export function getIceServers(turn: TurnServerConfig | null): RTCIceServer[] {
  const servers: RTCIceServer[] = [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
  ];

  if (turn?.url) {
    const urls = turn.url
      .split(',')
      .map((u) => u.trim())
      .filter((u) => u.length > 0);

    for (const url of urls) {
      const entry: RTCIceServer = { urls: url };
      if (turn.username) {
        entry.username = turn.username;
      }
      if (turn.credential) {
        entry.credential = turn.credential;
      }
      servers.push(entry);
    }
  }

  return servers;
}

export function loadRuntimeConfig(): AppRuntimeConfig {
  const envMap: Record<RequiredFirebaseEnvKey, string> = {
    VITE_FIREBASE_API_KEY: readEnvValue('VITE_FIREBASE_API_KEY'),
    VITE_FIREBASE_AUTH_DOMAIN: readEnvValue('VITE_FIREBASE_AUTH_DOMAIN'),
    VITE_FIREBASE_STORAGE_BUCKET: readEnvValue('VITE_FIREBASE_STORAGE_BUCKET'),
    VITE_FIREBASE_PROJECT_ID: readEnvValue('VITE_FIREBASE_PROJECT_ID'),
    VITE_FIREBASE_MESSAGING_SENDER_ID: readEnvValue('VITE_FIREBASE_MESSAGING_SENDER_ID'),
    VITE_FIREBASE_APP_ID: readEnvValue('VITE_FIREBASE_APP_ID'),
  };

  const missingEnvKeys = REQUIRED_FIREBASE_ENV_KEYS.filter((key) => !envMap[key]);

  const turnUrl = readEnvValue('VITE_TURN_URL');
  const turn: TurnServerConfig | null = turnUrl
    ? {
        url: turnUrl,
        username: readEnvValue('VITE_TURN_USERNAME'),
        credential: readEnvValue('VITE_TURN_CREDENTIAL'),
      }
    : null;

  const projectId = envMap.VITE_FIREBASE_PROJECT_ID;
  const configuredApkUrl = readEnvValue('VITE_APK_URL');
  const apkUrl =
    configuredApkUrl ||
    (projectId ? `https://${projectId}.web.app/download/lodgelink.apk` : '');

  if (missingEnvKeys.length > 0) {
    return {
      firebase: null,
      missingEnvKeys,
      apkUrl,
      turn,
      iceServers: getIceServers(turn),
    };
  }

  return {
    firebase: {
      apiKey: envMap.VITE_FIREBASE_API_KEY,
      authDomain: envMap.VITE_FIREBASE_AUTH_DOMAIN,
      projectId: envMap.VITE_FIREBASE_PROJECT_ID,
      storageBucket: envMap.VITE_FIREBASE_STORAGE_BUCKET,
      messagingSenderId: envMap.VITE_FIREBASE_MESSAGING_SENDER_ID,
      appId: envMap.VITE_FIREBASE_APP_ID,
    },
    missingEnvKeys: [],
    apkUrl,
    turn,
    iceServers: getIceServers(turn),
  };
}

export const runtimeConfig = loadRuntimeConfig();
