import type { VideoPlayer } from 'expo-video';

import { applyPlayerSettings, setUpPlayer } from '@/components/player/player-settings';

const fakePlayer = (): VideoPlayer => ({ playbackRate: 1 }) as unknown as VideoPlayer;

describe('applyPlayerSettings', () => {
  it('assigns the settings to the player', () => {
    const player = fakePlayer();
    applyPlayerSettings(player, { playbackRate: 2 });
    expect(player.playbackRate).toBe(2);
  });
});

describe('setUpPlayer', () => {
  it('asks for frequent time updates, background playback and lock screen controls', () => {
    const player = fakePlayer();
    setUpPlayer(player);
    expect(player.timeUpdateEventInterval).toBe(0.5);
    expect(player.staysActiveInBackground).toBe(true);
    expect(player.showNowPlayingNotification).toBe(true);
  });
});
