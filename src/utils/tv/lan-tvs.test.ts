import type { Service } from 'react-native-zeroconf';

import { lanTvOf, lanTvsOf } from '@/utils/tv/lan-tvs';

function service(overrides: Partial<Service> = {}): Service {
  return {
    name: 'Living Room',
    fullName: 'Living Room._sinkplane._tcp.local.',
    host: 'living-room.local.',
    port: 52817,
    addresses: ['v4-living-room', 'v6-living-room'],
    ipv4: ['v4-living-room'],
    ipv6: ['v6-living-room'],
    txt: { v: '1', id: 'tv-1' },
    ...overrides,
  };
}

describe('lanTvOf', () => {
  it('reads the TV id, name, IPv4 address and port', () => {
    expect(lanTvOf(service())).toEqual({
      id: 'tv-1',
      name: 'Living Room',
      host: 'v4-living-room',
      port: 52817,
    });
  });

  it('falls back to the first address without an IPv4 one', () => {
    expect(lanTvOf(service({ ipv4: [], addresses: ['v6-only'] }))?.host).toBe('v6-only');
  });

  it.each([
    ['another protocol version', { txt: { v: '2', id: 'tv-1' } }],
    ['no version', { txt: { id: 'tv-1' } }],
    ['no id', { txt: { v: '1' } }],
    ['an empty id', { txt: { v: '1', id: '' } }],
    ['an id over 64 characters', { txt: { v: '1', id: 'x'.repeat(65) } }],
    ['no address', { ipv4: [], addresses: [] }],
    ['no port', { port: 0 }],
  ])('ignores a service with %s', (_case, overrides: Partial<Service>) => {
    expect(lanTvOf(service(overrides))).toBeUndefined();
  });

  it('accepts a 64-character id', () => {
    const id = 'x'.repeat(64);
    expect(lanTvOf(service({ txt: { v: '1', id } }))?.id).toBe(id);
  });
});

describe('lanTvsOf', () => {
  it('keeps one entry per TV id (the first found), sorted by name, without other services', () => {
    const tvs = lanTvsOf([
      service({ name: 'Living Room', txt: { v: '1', id: 'tv-1' } }),
      service({ name: 'Bedroom', txt: { v: '1', id: 'tv-2' }, ipv4: ['v4-bedroom'] }),
      service({ name: 'Living Room (2)', txt: { v: '1', id: 'tv-1' }, ipv4: ['v4-other'] }),
      service({ name: 'Old TV', txt: { v: '0', id: 'tv-3' } }),
    ]);

    expect(tvs.map((tv) => [tv.name, tv.host])).toEqual([
      ['Bedroom', 'v4-bedroom'],
      ['Living Room', 'v4-living-room'],
    ]);
  });

  it('is empty without services', () => {
    expect(lanTvsOf([])).toEqual([]);
  });
});
