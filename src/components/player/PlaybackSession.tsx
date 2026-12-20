import {
  createContext,
  useContext,
  useEffect,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from 'react';
import { createVideoPlayer, type VideoPlayer, type VideoSource } from 'expo-video';

/** What is playing: lets the mini player label it and reopen its page. */
export interface PlaybackMedia {
  /**
   * Identifies one playback. A player mounting with the key of the running session takes over its
   * native player (seamless, no reload); any other key replaces the session.
   */
  key: string;
  kind: 'video' | 'live';
  /** Post id (video) or creator id (live): the page the mini player reopens. */
  id: string;
  title?: string;
  /** Channel / creator name. */
  subtitle?: string;
  /** Thumbnail URL (the Queue tab's Now playing row). */
  artwork?: string;
  /** Saved position (seconds) to resume from if the player hasn't started yet when a view takes it over. */
  resumeAt?: number | undefined;
}

export interface PlaybackSession {
  media: PlaybackMedia;
  player: VideoPlayer;
  /** Set by the player page's close arrow: the mini player takes over until the page reopens. */
  minimized: boolean;
}

/** A player handed out by `acquire`: `reused` when it is the running session's. */
export interface AcquiredPlayer {
  player: VideoPlayer;
  reused: boolean;
}

/**
 * Owns the native video player across screens so playback survives leaving the player page (the
 * mini player). Players are created unmanaged (`createVideoPlayer`) and released here: when the
 * last view of a non-minimized player unmounts, when another playback replaces it, or on close.
 * Mutations made while rendering (`acquire`) don't notify; the mount effect (`attach`) does.
 *
 * A page can stay mounted under another one (a notification opens video B over video A). Its
 * replaced session is kept as `suspended` (paused, not released) and becomes the session again once
 * the page on top goes away, so A's close arrow still hands A to the mini player.
 */
export class PlaybackStore {
  private session: PlaybackSession | null = null;
  private suspended: PlaybackSession[] = [];
  private readonly attachments = new Map<VideoPlayer, number>();
  private readonly released = new WeakSet<VideoPlayer>();
  private readonly listeners = new Set<() => void>();

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  getSnapshot = (): PlaybackSession | null => this.session;

  private setSession(session: PlaybackSession | null): void {
    this.session = session;
    for (const listener of this.listeners) {
      listener();
    }
  }

  /** The session's player when `media.key` matches it (`reused`), else a new player replacing the session. */
  acquire(
    media: PlaybackMedia,
    source: VideoSource,
    setup?: (instance: VideoPlayer) => void,
  ): AcquiredPlayer {
    if (this.session?.media.key === media.key) {
      return { player: this.session.player, reused: true };
    }
    // Called while rendering: pausing can synchronously notify the replaced player's still-mounted
    // view, which must not update state mid-render, so retire it right after.
    const replaced = this.session;
    if (replaced) {
      void Promise.resolve().then(() => {
        this.retire(replaced);
      });
    }
    const player = createVideoPlayer(source);
    setup?.(player);
    this.session = { media, player, minimized: false };
    return { player, reused: false };
  }

  /** A view of `player` mounted. Mounting the session's player on its page ends the mini player. */
  attach(player: VideoPlayer): void {
    this.attachments.set(player, (this.attachments.get(player) ?? 0) + 1);
    // Also publishes a session `acquire` created while rendering.
    if (this.session?.player === player) {
      this.setSession({ ...this.session, minimized: false });
    }
  }

  /** A view of `player` unmounted: release it once nothing shows it, unless the mini player took it. */
  detach(player: VideoPlayer): void {
    const count = (this.attachments.get(player) ?? 1) - 1;
    this.attachments.set(player, count);
    if (count > 0) {
      return;
    }
    if (this.session?.player === player) {
      if (this.session.minimized) {
        return;
      }
      // Ended right away, so a later mount of the same media starts a fresh player. A page still
      // showing an earlier session underneath takes over again.
      this.setSession(this.resumeSuspended());
    } else {
      this.suspended = this.suspended.filter((entry) => entry.player !== player);
    }
    // Released a tick later: an effect re-run (cleanup + setup) re-attaches the same view first.
    setTimeout(() => {
      if ((this.attachments.get(player) ?? 0) <= 0) {
        this.release(player);
      }
    }, 0);
  }

  /**
   * Start `media` straight in the mini player, with no page showing it (the play queue), replacing
   * any other playback. Not while rendering: it notifies.
   */
  start(media: PlaybackMedia, source: VideoSource, setup: (instance: VideoPlayer) => void): void {
    if (this.session) {
      this.retire(this.session);
    }
    const player = createVideoPlayer(source);
    setup(player);
    this.setSession({ media, player, minimized: true });
  }

  /** Hand the session's player to the mini player (the page is about to close). */
  minimize(): void {
    if (this.session && !this.session.minimized) {
      this.setSession({ ...this.session, minimized: true });
    }
  }

  /** A player page opened for `kind`/`id`: stop any other playback right away. */
  claim(kind: PlaybackMedia['kind'], id: string): void {
    const media = this.session?.media;
    if (media && (media.kind !== kind || media.id !== id)) {
      this.close();
    }
  }

  /**
   * A player page closed. If it left no session (it never got as far as a player, e.g. backed out
   * while loading), the page it covered takes its suspended session back.
   */
  unclaim(): void {
    if (this.session) {
      return;
    }
    const resumed = this.resumeSuspended();
    if (resumed) {
      this.setSession(resumed);
    }
  }

  /** Whether `player` is the current session's (a suspended or retired one isn't). */
  isCurrent(player: VideoPlayer): boolean {
    return this.session?.player === player;
  }

  /** Stop and drop the session (mini player close, sign-out). */
  close(): void {
    const current = this.session;
    if (!current) {
      return;
    }
    this.retire(current);
    this.setSession(null);
  }

  /**
   * Pause a session's player as it leaves the session; release it now unless a view still shows it
   * (then it is suspended until that view takes over again or unmounts).
   */
  private retire(session: PlaybackSession): void {
    const { player } = session;
    player.pause();
    if ((this.attachments.get(player) ?? 0) <= 0) {
      this.release(player);
    } else {
      this.suspended = [
        ...this.suspended.filter((entry) => entry.player !== player),
        { ...session, minimized: false },
      ];
    }
  }

  /** The most recently suspended session whose page is still mounted, removed from the list. */
  private resumeSuspended(): PlaybackSession | null {
    const index = this.suspended.findLastIndex(
      (candidate) => (this.attachments.get(candidate.player) ?? 0) > 0,
    );
    if (index < 0) {
      return null;
    }
    const [resumed] = this.suspended.splice(index, 1);
    return resumed ?? null;
  }

  private release(player: VideoPlayer): void {
    this.attachments.delete(player);
    if (this.released.has(player)) {
      return;
    }
    this.released.add(player);
    player.release();
  }
}

const PlaybackContext = createContext<PlaybackStore | null>(null);

/** App-wide playback session (root layout). Stops playback when `active` turns false (sign-out). */
export function PlaybackProvider({
  active = true,
  children,
}: Readonly<{
  active?: boolean;
  children: ReactNode;
}>): React.JSX.Element {
  const [store] = useState(() => new PlaybackStore());
  useEffect(() => {
    if (!active) {
      store.close();
    }
  }, [active, store]);
  return <PlaybackContext.Provider value={store}>{children}</PlaybackContext.Provider>;
}

/** The app's playback store, or null outside a `PlaybackProvider`. */
export function usePlaybackStore(): PlaybackStore | null {
  return useContext(PlaybackContext);
}

const noSession = () => null;
const noSubscription = () => () => undefined;

/** The current playback session (re-renders when it starts, stops, minimizes or restores). */
export function usePlaybackSession(): PlaybackSession | null {
  const store = usePlaybackStore();
  return useSyncExternalStore(store?.subscribe ?? noSubscription, store?.getSnapshot ?? noSession);
}

/**
 * The native player for a player view. With `media` inside a `PlaybackProvider` it comes from the
 * app session (reused when that playback is already running: `reused`); otherwise the view owns a
 * private one. Either way it is released once no view shows it.
 */
export function useSessionPlayer(
  source: VideoSource,
  setup: (instance: VideoPlayer) => void,
  media?: PlaybackMedia,
): AcquiredPlayer & { isCurrent: () => boolean } {
  const appStore = usePlaybackStore();
  const [localStore] = useState(() => new PlaybackStore());
  const store = media && appStore ? appStore : localStore;
  const [acquired] = useState(() =>
    store.acquire(media ?? { key: 'local', kind: 'video', id: '' }, source, setup),
  );
  const { player } = acquired;

  useEffect(() => {
    store.attach(player);
    return () => {
      store.detach(player);
    };
  }, [store, player]);

  return { ...acquired, isCurrent: () => store.isCurrent(player) };
}
