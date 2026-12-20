import type { ReactElement } from 'react';
import { Pressable, StyleSheet, Text, View, type AccessibilityActionEvent } from 'react-native';
import { Image } from 'expo-image';
import { SymbolView } from 'expo-symbols';

import { WIDESCREEN_ASPECT_RATIO } from '@/components/aspect-ratio';
import { imageSource } from '@/components/image-path';
import { useThemeColor } from '@/shared';
import { formatDuration } from '@/utils/format-video';
import type { QueueItem, QueueMove } from '@/utils/play-queue';

const PLACEHOLDER_COLORS = { light: '#e6e8ea', dark: '#26292b' };
const REMOVE_ICON = { ios: 'xmark', android: 'close', web: 'close' } as const;
const REMOVE_ICON_SIZE = 16;
const REMOVE_HIT_SLOP = 8;

/** What a queue row can do besides playing (also its screen-reader actions). */
export interface QueueRowActions {
  readonly onPlay: (item: QueueItem) => void;
  readonly onOptions: (item: QueueItem) => void;
  readonly onRemove: (item: QueueItem) => void;
  readonly onMove: (item: QueueItem, move: QueueMove) => void;
}

interface QueueRowProps extends QueueRowActions {
  readonly item: QueueItem;
  /** Where it is in the queue, for which moves make sense. */
  readonly first: boolean;
  readonly last: boolean;
  /** Being loaded to play (the row shows it and can't be pressed again meanwhile). */
  readonly starting: boolean;
}

const MOVE_ACTIONS = [
  { name: 'top', label: 'Move to top' },
  { name: 'up', label: 'Move up' },
  { name: 'down', label: 'Move down' },
] as const;

/** The screen-reader actions: the moves that make sense here, and remove. */
function accessibilityActionsFor(first: boolean, last: boolean) {
  const moves = MOVE_ACTIONS.filter(({ name }) => (name === 'down' ? !last : !first));
  return [...moves, { name: 'remove', label: 'Remove from queue' }];
}

function onActionFor({ item, onRemove, onMove }: QueueRowProps) {
  return (event: AccessibilityActionEvent) => {
    const action = event.nativeEvent.actionName;
    if (action === 'remove') {
      onRemove(item);
    } else if (action === 'top' || action === 'up' || action === 'down') {
      onMove(item, action);
    }
  };
}

function Thumbnail({ item }: Readonly<{ item: QueueItem }>): ReactElement {
  const placeholderColor = useThemeColor(PLACEHOLDER_COLORS, 'background');
  const duration = item.durationSeconds ?? 0;
  return (
    <View style={[styles.thumbnail, { backgroundColor: placeholderColor }]}>
      <Image
        source={imageSource(item.thumbnailUrl)}
        style={StyleSheet.absoluteFill}
        contentFit="cover"
        recyclingKey={item.postId}
      />
      {duration > 0 ? (
        <View style={styles.durationBadge}>
          <Text style={styles.durationText}>{formatDuration(duration)}</Text>
        </View>
      ) : null}
    </View>
  );
}

/** The title and, below it, the channel (or that it's starting). */
function Details({ item, starting }: Readonly<{ item: QueueItem; starting: boolean }>) {
  const textColor = useThemeColor({}, 'text');
  const mutedColor = useThemeColor({}, 'icon');
  const meta = starting ? 'Starting…' : item.channel;
  return (
    <View style={styles.details}>
      <Text style={[styles.title, { color: textColor }]} numberOfLines={2}>
        {item.title}
      </Text>
      {meta === undefined ? null : (
        <Text style={[styles.meta, { color: mutedColor }]} numberOfLines={1}>
          {meta}
        </Text>
      )}
    </View>
  );
}

/**
 * One queued video: tap plays it now (in the mini player), long-press offers moving or removing it,
 * ✕ removes it. Screen readers get the moves and remove as actions.
 */
export function QueueRow(props: QueueRowProps): ReactElement {
  const { item, starting, onPlay, onOptions, onRemove } = props;
  const mutedColor = useThemeColor({}, 'icon');
  return (
    <Pressable
      testID={`queue-item-${item.postId}`}
      onPress={() => {
        onPlay(item);
      }}
      onLongPress={() => {
        onOptions(item);
      }}
      disabled={starting}
      style={({ pressed }) => [styles.row, pressed && styles.pressed]}
      accessibilityRole="button"
      accessibilityLabel={`Play ${item.title}`}
      accessibilityActions={accessibilityActionsFor(props.first, props.last)}
      onAccessibilityAction={onActionFor(props)}
    >
      <Thumbnail item={item} />
      <Details item={item} starting={starting} />
      <Pressable
        testID={`queue-remove-${item.postId}`}
        onPress={() => {
          onRemove(item);
        }}
        hitSlop={REMOVE_HIT_SLOP}
        style={({ pressed }) => [styles.remove, pressed && styles.pressed]}
        accessibilityRole="button"
        accessibilityLabel={`Remove ${item.title} from queue`}
      >
        <SymbolView name={REMOVE_ICON} size={REMOVE_ICON_SIZE} tintColor={mutedColor} />
      </Pressable>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 8,
  },
  pressed: {
    opacity: 0.7,
  },
  thumbnail: {
    width: 120,
    aspectRatio: WIDESCREEN_ASPECT_RATIO,
    borderRadius: 8,
    overflow: 'hidden',
  },
  durationBadge: {
    position: 'absolute',
    right: 4,
    bottom: 4,
    backgroundColor: 'rgba(0, 0, 0, 0.75)',
    borderRadius: 4,
    paddingHorizontal: 4,
    paddingVertical: 1,
  },
  durationText: {
    color: '#fff',
    fontSize: 11,
    fontWeight: '600',
    fontVariant: ['tabular-nums'],
  },
  details: {
    flex: 1,
    gap: 2,
  },
  title: {
    fontSize: 15,
    fontWeight: '600',
    lineHeight: 20,
  },
  meta: {
    fontSize: 13,
  },
  remove: {
    padding: 8,
  },
});
