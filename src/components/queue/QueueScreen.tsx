import { useState, type ReactElement } from 'react';
import { Alert, FlatList, Pressable, StyleSheet, Text, View } from 'react-native';
import { Image } from 'expo-image';
import { useRouter } from 'expo-router';

import { WIDESCREEN_ASPECT_RATIO } from '@/components/aspect-ratio';
import { imageSource } from '@/components/image-path';
import { DESTRUCTIVE_COLOR } from '@/components/downloads/SheetRow';
import { usePlaybackSession, type PlaybackMedia } from '@/components/player/PlaybackSession';
import { usePlayQueue, usePlayQueueStore } from '@/components/queue/PlayQueue';
import { QueueItemSheet, type QueueSheetTarget } from '@/components/queue/QueueItemSheet';
import { QueueRow, type QueueRowActions } from '@/components/queue/QueueRow';
import { TabScreen } from '@/components/tab-screen/TabList';
import { useTabScreenInsets } from '@/hooks/use-tab-screen-insets';
import { useThemeColor } from '@/shared';
import { queueSummary, type QueueItem } from '@/utils/play-queue';

/** Breathing room below the last row, on top of the tab bar inset. */
const LIST_BOTTOM_PADDING = 24;

/** What's playing (any video, queued or not), above the queue; tap reopens its page. */
function NowPlaying({ media }: Readonly<{ media: PlaybackMedia }>): ReactElement {
  const router = useRouter();
  const textColor = useThemeColor({}, 'text');
  const mutedColor = useThemeColor({}, 'icon');
  return (
    <View style={styles.section}>
      <Text style={[styles.sectionTitle, { color: mutedColor }]}>Now playing</Text>
      <Pressable
        testID="queue-now-playing"
        onPress={() => {
          router.push({ pathname: '/video/[id]', params: { id: media.id } });
        }}
        style={({ pressed }) => [styles.nowPlaying, pressed && styles.pressed]}
        accessibilityRole="button"
        accessibilityLabel={`Now playing: ${media.title ?? 'video'}. Open it`}
      >
        <Image
          source={imageSource(media.artwork)}
          style={styles.nowPlayingArt}
          contentFit="cover"
        />
        <View style={styles.nowPlayingText}>
          <Text style={[styles.nowPlayingTitle, { color: textColor }]} numberOfLines={2}>
            {media.title ?? 'Video'}
          </Text>
          {media.subtitle === undefined ? null : (
            <Text style={[styles.meta, { color: mutedColor }]} numberOfLines={1}>
              {media.subtitle}
            </Text>
          )}
        </View>
      </Pressable>
    </View>
  );
}

interface QueueHeaderProps {
  readonly items: readonly QueueItem[];
  readonly nowPlaying: PlaybackMedia | undefined;
}

function QueueHeader({ items, nowPlaying }: QueueHeaderProps): ReactElement {
  const textColor = useThemeColor({}, 'text');
  const mutedColor = useThemeColor({}, 'icon');
  return (
    <View style={styles.header}>
      <Text style={[styles.title, { color: textColor }]}>Queue</Text>
      {items.length > 0 ? (
        <Text testID="queue-summary" style={[styles.meta, { color: mutedColor }]}>
          {queueSummary(items)}
        </Text>
      ) : null}
      {nowPlaying === undefined ? null : <NowPlaying media={nowPlaying} />}
      {items.length > 0 ? (
        <Text style={[styles.sectionTitle, { color: mutedColor }]}>Up next</Text>
      ) : null}
    </View>
  );
}

function QueueEmpty(): ReactElement {
  const textColor = useThemeColor({}, 'text');
  const mutedColor = useThemeColor({}, 'icon');
  return (
    <View testID="queue-empty" style={styles.empty}>
      <Text style={[styles.emptyTitle, { color: textColor }]}>Your queue is empty</Text>
      <Text style={[styles.message, { color: mutedColor }]}>
        Long-press a video and choose Add to queue. It plays in the mini player while you browse.
      </Text>
    </View>
  );
}

/** "the video" / "all 3 videos" */
const videosToClear = (count: number): string =>
  count === 1 ? 'the video' : `all ${String(count)} videos`;

/** Asks first, then empties the queue (what's playing keeps playing). */
function confirmClear(count: number, clear: () => void): void {
  Alert.alert(
    'Clear queue?',
    `Remove ${videosToClear(count)} from the queue? What's playing keeps playing.`,
    [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Clear', style: 'destructive', onPress: clear },
    ],
  );
}

/** "Clear queue" below the list, while anything is queued. */
function ClearQueue({ count }: Readonly<{ count: number }>) {
  const queue = usePlayQueueStore();
  if (count === 0) {
    return null;
  }
  return (
    <Pressable
      testID="queue-clear"
      onPress={() => {
        confirmClear(count, () => {
          queue.clear();
        });
      }}
      style={({ pressed }) => [styles.clear, pressed && styles.pressed]}
      accessibilityRole="button"
      accessibilityLabel="Clear queue"
    >
      <Text style={styles.clearLabel}>Clear queue</Text>
    </Pressable>
  );
}

/** The queue's row actions, and the long-pressed row whose options sheet is open. */
function useQueueActions(items: readonly QueueItem[]) {
  const queue = usePlayQueueStore();
  const [pressed, setPressed] = useState<QueueItem>();
  const index = items.findIndex((item) => item.postId === pressed?.postId);
  const target: QueueSheetTarget | undefined =
    pressed === undefined || index < 0 ? undefined : { item: pressed, index, count: items.length };
  const actions: QueueRowActions = {
    onPlay: (item) => {
      queue.play(item.postId);
    },
    onOptions: setPressed,
    onRemove: (item) => {
      queue.remove(item.postId);
    },
    onMove: (item, move) => {
      queue.move(item.postId, move);
    },
  };
  const closeSheet = () => {
    setPressed(undefined);
  };
  return { actions, target, closeSheet };
}

/**
 * The Queue tab: what's playing, then the videos queued to play after it. Tapping one plays it now
 * in the mini player; long-press (or a screen reader's actions) moves or removes it.
 */
/**
 * The video playing (any video, queued or not) and the queue after it. A queued video only leaves
 * the queue once it plays, so the one just started is left out of Up next until then.
 */
function useUpNext() {
  const { items, starting } = usePlayQueue();
  const session = usePlaybackSession();
  const nowPlaying = session?.media.kind === 'video' ? session.media : undefined;
  const upNext = items.filter((item) => item.postId !== nowPlaying?.id);
  return { items: upNext, starting, nowPlaying };
}

export function QueueScreen(): ReactElement {
  const { items, starting, nowPlaying } = useUpNext();
  const insets = useTabScreenInsets();
  const { actions, target, closeSheet } = useQueueActions(items);
  const last = items.length - 1;
  return (
    <TabScreen>
      <FlatList
        testID="queue-list"
        style={styles.list}
        contentContainerStyle={[
          styles.content,
          { paddingBottom: insets.bottom + LIST_BOTTOM_PADDING },
        ]}
        scrollIndicatorInsets={{ bottom: insets.bottom }}
        data={items}
        keyExtractor={(item) => item.postId}
        renderItem={({ item, index }) => (
          <QueueRow
            item={item}
            first={index === 0}
            last={index === last}
            starting={starting?.postId === item.postId}
            {...actions}
          />
        )}
        ListHeaderComponent={<QueueHeader items={items} nowPlaying={nowPlaying} />}
        ListEmptyComponent={<QueueEmpty />}
        ListFooterComponent={<ClearQueue count={items.length} />}
      />
      <QueueItemSheet target={target} actions={actions} onClose={closeSheet} />
    </TabScreen>
  );
}

const styles = StyleSheet.create({
  list: {
    flex: 1,
  },
  // Tablets: one centered column (a grid would make the order ambiguous).
  content: {
    width: '100%',
    maxWidth: 640,
    alignSelf: 'center',
    paddingHorizontal: 16,
    paddingTop: 12,
  },
  header: {
    gap: 4,
    marginBottom: 4,
  },
  title: {
    fontSize: 28,
    fontWeight: '700',
  },
  meta: {
    fontSize: 13,
  },
  section: {
    marginTop: 16,
    gap: 8,
  },
  sectionTitle: {
    marginTop: 16,
    fontSize: 13,
    fontWeight: '600',
    textTransform: 'uppercase',
  },
  nowPlaying: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  nowPlayingArt: {
    width: 120,
    aspectRatio: WIDESCREEN_ASPECT_RATIO,
    borderRadius: 8,
    backgroundColor: '#000',
  },
  nowPlayingText: {
    flex: 1,
    gap: 2,
  },
  nowPlayingTitle: {
    fontSize: 15,
    fontWeight: '600',
    lineHeight: 20,
  },
  pressed: {
    opacity: 0.7,
  },
  empty: {
    marginTop: 48,
    gap: 8,
  },
  emptyTitle: {
    fontSize: 18,
    fontWeight: '600',
    textAlign: 'center',
  },
  message: {
    fontSize: 15,
    textAlign: 'center',
  },
  clear: {
    alignSelf: 'center',
    marginTop: 16,
    paddingVertical: 12,
    paddingHorizontal: 20,
  },
  clearLabel: {
    color: DESTRUCTIVE_COLOR,
    fontSize: 16,
    fontWeight: '600',
  },
});
