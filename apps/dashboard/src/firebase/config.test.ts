import { describe, expect, it } from 'vitest';
import { getIceServers } from './config';

const STUN_SERVERS: RTCIceServer[] = [
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun1.l.google.com:19302' },
];

describe('getIceServers', () => {
  it('returns only STUN servers when turn config is null', () => {
    expect(getIceServers(null)).toEqual(STUN_SERVERS);
  });

  it('adds a single TURN server with username and credential', () => {
    expect(
      getIceServers({
        url: 'turn:relay.example.com:3478',
        username: 'user',
        credential: 'secret',
      }),
    ).toEqual([
      ...STUN_SERVERS,
      {
        urls: 'turn:relay.example.com:3478',
        username: 'user',
        credential: 'secret',
      },
    ]);
  });

  it('splits comma-separated TURN URLs, trims whitespace, ignores empties, and shares credentials', () => {
    expect(
      getIceServers({
        url: ' turn:a.example.com:3478 , , turn:b.example.com:3478?transport=tcp, turns:c.example.com:443 , ',
        username: 'shared-user',
        credential: 'shared-pass',
      }),
    ).toEqual([
      ...STUN_SERVERS,
      {
        urls: 'turn:a.example.com:3478',
        username: 'shared-user',
        credential: 'shared-pass',
      },
      {
        urls: 'turn:b.example.com:3478?transport=tcp',
        username: 'shared-user',
        credential: 'shared-pass',
      },
      {
        urls: 'turns:c.example.com:443',
        username: 'shared-user',
        credential: 'shared-pass',
      },
    ]);
  });

  it('returns only STUN servers when url contains only commas and whitespace', () => {
    expect(
      getIceServers({
        url: ' , ,   ',
        username: 'user',
        credential: 'secret',
      }),
    ).toEqual(STUN_SERVERS);
  });

  it('omits empty username and credential fields', () => {
    expect(
      getIceServers({
        url: 'turn:a.example.com:3478, turn:b.example.com:3478',
        username: '',
        credential: '',
      }),
    ).toEqual([
      ...STUN_SERVERS,
      { urls: 'turn:a.example.com:3478' },
      { urls: 'turn:b.example.com:3478' },
    ]);
  });
});
