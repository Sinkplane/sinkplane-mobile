import type { ReactElement } from 'react';
import { StyleSheet, Text } from 'react-native';
import { useMutation } from '@tanstack/react-query';

import { SheetRow } from '@/components/downloads/SheetRow';
import { useLanTvs } from '@/components/tv/LanTvs';
import { useTvStatuses } from '@/components/tv/use-tv-statuses';
import { useThemeColor } from '@/shared';
import type { LanTv } from '@/utils/tv/lan-tvs';
import { playOnTv, TvRequestError } from '@/utils/tv/tv-request';

/** Why a play didn't go through, in the TV's name. */
export function playErrorMessage(tv: LanTv, error: Error): string {
  if (error instanceof TvRequestError && error.code === 'signed-out') {
    return `${tv.name} is signed out.`;
  }
  return `Couldn't reach ${tv.name}. Make sure Sinkplane is open on it.`;
}

function PlayError({ tv, error }: Readonly<{ tv: LanTv; error: Error }>): ReactElement {
  const mutedColor = useThemeColor({}, 'icon');
  return (
    <Text testID="tv-play-error" style={[styles.note, { color: mutedColor }]}>
      {playErrorMessage(tv, error)}
    </Text>
  );
}

/**
 * "Play on <TV>" for each signed-in Sinkplane TV on the network (nothing when there's none).
 * Pressing one opens the post on that TV, then `onPlaying` runs (the sheet closes).
 */
export function PlayOnTvRows({
  postId,
  onPlaying,
}: Readonly<{ postId: string; onPlaying: () => void }>): ReactElement | null {
  const signedIn = useTvStatuses(useLanTvs()).filter(({ status }) => status.signedIn);
  const play = useMutation({
    mutationFn: (tv: LanTv) => playOnTv(tv, postId),
    onSuccess: onPlaying,
  });
  if (signedIn.length === 0) {
    return null;
  }
  const sending = play.isPending ? play.variables : undefined;
  return (
    <>
      {signedIn.map(({ tv }) => (
        <SheetRow
          key={tv.id}
          testID={`tv-play-${tv.id}`}
          label={sending?.id === tv.id ? `Sending to ${tv.name}…` : `Play on ${tv.name}`}
          onPress={
            play.isPending
              ? undefined
              : () => {
                  play.mutate(tv);
                }
          }
        />
      ))}
      {play.isError ? <PlayError tv={play.variables} error={play.error} /> : null}
    </>
  );
}

const styles = StyleSheet.create({
  note: {
    fontSize: 13,
    paddingHorizontal: 20,
    paddingBottom: 8,
  },
});
