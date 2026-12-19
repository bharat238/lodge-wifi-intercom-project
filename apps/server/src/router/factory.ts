import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { ServerConfig } from '../config.js';
import { FakeRouterGateway } from './fake.js';
import { MikrotikRestGateway } from './mikrotik.js';
import { RouterError, type RouterGateway } from './gateway.js';

export function createRouterGateway(config: ServerConfig): RouterGateway {
  if (config.routerMode === 'fake') {
    if (config.nodeEnv === 'production' && !config.allowFakeRouter) {
      throw new RouterError('unknown', false, 'Fake router is not allowed in production');
    }
    return new FakeRouterGateway({
      ...(config.routerHotspotServer === undefined ? {} : { server: config.routerHotspotServer }),
    });
  }

  const url = requireSetting(config.routerUrl, 'ROUTER_URL');
  const username = requireSetting(config.routerUser, 'ROUTER_USER');
  const password = requireSetting(config.routerPassword, 'ROUTER_PASSWORD');
  const caPath = requireSetting(config.routerCaPath, 'ROUTER_CA_PATH');
  const hotspotServer = requireSetting(config.routerHotspotServer, 'ROUTER_HOTSPOT_SERVER');
  const hotspotProfile = requireSetting(config.routerHotspotProfile, 'ROUTER_HOTSPOT_PROFILE');
  let ca: Buffer;
  try {
    ca = readFileSync(resolve(caPath));
  } catch (error) {
    throw new RouterError('unknown', false, 'Router CA certificate could not be loaded', {
      cause: error,
    });
  }

  return new MikrotikRestGateway({
    url,
    username,
    password,
    ca,
    hotspotServer,
    hotspotProfile,
  });
}

function requireSetting(value: string | undefined, name: string): string {
  if (!value) {
    throw new RouterError('unknown', false, `${name} is required for MikroTik router mode`);
  }
  return value;
}
