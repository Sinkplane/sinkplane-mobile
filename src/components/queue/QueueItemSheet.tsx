import type { ReactElement } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { DownloadSheetFrame } from '@/components/downloads/DownloadQualitySheet';
import { SheetRow } from '@/components/downloads/SheetRow';
import type { QueueRowActions } from '@/components/queue/QueueRow';
import { useThemeColor } from '@/shared';
import type { QueueItem, QueueMove } from '@/utils/play-queue';

/** The long-pressed queued video and where it is in the queue. */
export interface QueueSheetTarget {
  readonly item: QueueItem;
  readonly index: number;
  readonly count: number;
}

interface QueueItemSheetProps {
  readonly target: QueueSheetTarget | undefined;
  readonly actions: Omit<QueueRowActions, 'onOptions'>;
  readonly onClose: () => void;
}

/** The moves that change something for the video at `index` of `count`. */
function movesFor(index: number, count: number): { move: QueueMove; label: string }[] {
  const moves: { move: QueueMove; label: string }[] = [];
  if (index > 0) {
    moves.push({ move: 'top', label: 'Move to top' }, { move: 'up', label: 'Move up' });
  }
  if (index < count - 1) {
    moves.push({ move: 'down', label: 'Move down' });
  }
  return moves;
}

function SheetTitle({ title }: Readonly<{ title: string }>): ReactElement {
  const textColor = useThemeColor({}, 'text');
  return (
    <View style={styles.header}>
      <Text testID="queue-sheet-title" style={[styles.title, { color: textColor }]}>
        {title}
      </Text>
    </View>
  );
}

/**
 * A queued video's options (long-press on its row): play it now, move it (to the top, up or down),
 * or remove it. Every action closes the sheet.
 */
export function QueueItemSheet({ target, actions, onClose }: QueueItemSheetProps): ReactElement {
  const then = (action: (item: QueueItem) => void) => () => {
    onClose();
    if (target !== undefined) {
      action(target.item);
    }
  };
  return (
    <DownloadSheetFrame
      visible={target !== undefined}
      onClose={onClose}
      testID="queue-sheet"
      closeLabel="Close queue options"
    >
      {target === undefined ? null : (
        <>
          <SheetTitle title={target.item.title} />
          <SheetRow testID="queue-sheet-play" label="Play now" onPress={then(actions.onPlay)} />
          {movesFor(target.index, target.count).map(({ move, label }) => (
            <SheetRow
              key={move}
              testID={`queue-sheet-${move}`}
              label={label}
              onPress={then((item) => {
                actions.onMove(item, move);
              })}
            />
          ))}
          <SheetRow
            testID="queue-sheet-remove"
            label="Remove from queue"
            onPress={then(actions.onRemove)}
          />
          <SheetRow testID="queue-sheet-cancel" label="Cancel" onPress={onClose} />
        </>
      )}
    </DownloadSheetFrame>
  );
}

const styles = StyleSheet.create({
  header: {
    paddingHorizontal: 20,
    paddingBottom: 8,
  },
  title: {
    fontSize: 16,
    fontWeight: '700',
  },
});
