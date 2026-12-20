import type { VideoPlayer } from 'expo-video';

/** The player properties the app writes. */
type PlayerSettings = Partial<
  Pick<
    VideoPlayer,
    | 'currentTime'
    | 'playbackRate'
    | 'timeUpdateEventInterval'
    | 'staysActiveInBackground'
    | 'showNowPlayingNotification'
  >
>;

/**
 * Writes player properties. expo-video is driven by assigning them (setters on the native object:
 * `currentTime` seeks, `playbackRate` changes speed, …).
 */
export function applyPlayerSettings(player: VideoPlayer, settings: PlayerSettings): void {
  Object.assign(player, settings);
}

const TIME_UPDATE_INTERVAL_SECONDS = 0.5;

/**
 * Every app player's setup: frequent time updates (seek bar, saved progress), playing on in the
 * background, and the lock screen / notification controls.
 */
export function setUpPlayer(player: VideoPlayer): void {
  applyPlayerSettings(player, {
    timeUpdateEventInterval: TIME_UPDATE_INTERVAL_SECONDS,
    staysActiveInBackground: true,
    showNowPlayingNotification: true,
  });
}
