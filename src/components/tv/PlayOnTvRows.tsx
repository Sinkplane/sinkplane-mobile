import type { ReactElement } from 'react';
import { AccessibilityInfo, StyleSheet, Text } from 'react-native';
import { useMutation } from '@tanstack/react-query';

import { SheetRow } from '@/components/downloads/SheetRow';
import { useLanTvs } from '@/components/tv/LanTvs';
import { useTvStatuses, type TvWithStatus } from '@/components/tv/use-tv-statuses';
import { useThemeColor } from '@/shared';
import type { LanTv } from '@/utils/tv/lan-tvs';
import { playOnTv, queueOnTv, TvRequestError } from '@/utils/tv/tv-request';

/** What a TV row asks the TV to do: open the post now, or add it to the TV's play queue. */
type TvAction = 'play' | 'queue';

interface TvSend {
  readonly tv: LanTv;
  readonly action: TvAction;
}

const SEND: Readonly<Record<TvAction, (tv: LanTv, postId: string) => Promise<void>>> = {
  play: playOnTv,
  queue: queueOnTv,
};

function unreachableMessage(name: string): string {
  return `Couldn't reach ${name}. Make sure Sinkplane is open on it.`;
}

type ErrorMessage = (name: string, action: TvAction) => string;

/** The errors with their own message; any other failure reads as unreachable. */
const ERROR_MESSAGES: ReadonlyMap<TvRequestError['code'], ErrorMessage> = new Map([
  ['signed-out', (name) => `${name} is signed out.`],
  ['unavailable', (name) => `${name} couldn't load this video.`],
  // An add the TV got but never answered may have worked: check, rather than add it twice.
  [
    'no-answer',
    (name, action) =>
      action === 'queue'
        ? `${name} didn't answer. Check its queue before adding the video again.`
        : unreachableMessage(name),
  ],
]);

/** Why a play or an add didn't go through, in the TV's name. */
export function playErrorMessage(tv: LanTv, error: Error, action: TvAction = 'play'): string {
  const message = error instanceof TvRequestError ? ERROR_MESSAGES.get(error.code) : undefined;
  return message === undefined ? unreachableMessage(tv.name) : message(tv.name, action);
}

/** A TV row's label, or what it shows while its request is on the way. */
function tvRowLabel(tv: LanTv, action: TvAction, sending: boolean): string {
  if (action === 'play') {
    return sending ? `Sending to ${tv.name}…` : `Play on ${tv.name}`;
  }
  return sending ? `Adding to the queue on ${tv.name}…` : `Add to queue on ${tv.name}`;
}

/** One TV's rows: Play, then Add to queue when the TV takes queue requests (Sinkplane TV with the play queue). */
function rowsOf({ tv, status }: TvWithStatus): readonly TvSend[] {
  const play: TvSend = { tv, action: 'play' };
  return status.features.includes('queue') ? [play, { tv, action: 'queue' }] : [play];
}

function PlayError({ send, error }: Readonly<{ send: TvSend; error: Error }>): ReactElement {
  const mutedColor = useThemeColor({}, 'icon');
  return (
    <Text testID="tv-play-error" style={[styles.note, { color: mutedColor }]}>
      {playErrorMessage(send.tv, error, send.action)}
    </Text>
  );
}

/** Closes the sheet once the TV took it (and says so for an add). */
function sentTo({ tv, action }: TvSend, onDone: () => void): void {
  if (action === 'queue') {
    AccessibilityInfo.announceForAccessibility(`Added to the queue on ${tv.name}`);
  }
  onDone();
}

/**
 * "Play on <TV>" and "Add to queue on <TV>" for each signed-in Sinkplane TV on the network (nothing
 * when there's none; TVs without the play queue only get Play). Once the TV took it, `onDone` runs
 * (the sheet closes), but only while these rows are still showing: an answer that lands after the
 * sheet was dismissed must not close the next one.
 */
export function PlayOnTvRows({
  postId,
  onDone,
}: Readonly<{ postId: string; onDone: () => void }>): ReactElement | null {
  const signedIn = useTvStatuses(useLanTvs()).filter(({ status }) => status.signedIn);
  const send = useMutation({
    mutationFn: ({ tv, action }: TvSend) => SEND[action](tv, postId),
  });
  if (signedIn.length === 0) {
    return null;
  }
  const sending = send.isPending ? send.variables : undefined;
  return (
    <>
      {signedIn.flatMap(rowsOf).map(({ tv, action }) => (
        <SheetRow
          key={`${action}-${tv.id}`}
          testID={`tv-${action}-${tv.id}`}
          label={tvRowLabel(tv, action, sending?.tv.id === tv.id && sending.action === action)}
          onPress={
            send.isPending
              ? undefined
              : () => {
                  send.mutate(
                    { tv, action },
                    {
                      onSuccess: (_result, sent) => {
                        sentTo(sent, onDone);
                      },
                    },
                  );
                }
          }
        />
      ))}
      {send.isError ? <PlayError send={send.variables} error={send.error} /> : null}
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
