import type { Service } from 'react-native-zeroconf';

import { COMPANION_PROTOCOL_VERSION, COMPANION_TXT_ID, COMPANION_TXT_VERSION } from '@/shared';
import type { TvAddress } from '@/utils/tv/tv-request';

/** A Sinkplane TV advertised on the local network. */
export interface LanTv extends TvAddress {
  /** The TV's own id: stable across renames and address changes. */
  readonly id: string;
  /** Its Bonjour name, which is the TV's name. */
  readonly name: string;
}

const MAX_ID_LENGTH = 64;

/** The TXT record's TV id, when this app speaks the advertised protocol version. */
function compatibleId(txt: Readonly<Record<string, string>>): string | undefined {
  if (txt[COMPANION_TXT_VERSION] !== String(COMPANION_PROTOCOL_VERSION)) {
    return undefined;
  }
  const id = txt[COMPANION_TXT_ID];
  return id === undefined || id === '' || id.length > MAX_ID_LENGTH ? undefined : id;
}

/** An IPv4 address when there is one (IPv6 link-local ones need a scope the sockets can't take). */
function hostOf(service: Service): string | undefined {
  return service.ipv4[0] ?? service.addresses[0];
}

/** The advertised service as a TV this app can talk to; `undefined` for other versions or no address. */
export function lanTvOf(service: Service): LanTv | undefined {
  const id = compatibleId(service.txt);
  const host = hostOf(service);
  if (id === undefined || host === undefined || service.port <= 0) {
    return undefined;
  }
  return { id, name: service.name, host, port: service.port };
}

/** The TVs among the resolved services, one per TV id (the first one found), sorted by name. */
export function lanTvsOf(services: readonly Service[]): readonly LanTv[] {
  const byId = new Map<string, LanTv>();
  for (const service of services) {
    const tv = lanTvOf(service);
    if (tv !== undefined && !byId.has(tv.id)) {
      byId.set(tv.id, tv);
    }
  }
  return [...byId.values()].sort((a, b) => a.name.localeCompare(b.name));
}
