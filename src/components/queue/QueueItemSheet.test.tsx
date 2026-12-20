import { fireEvent, render, screen } from '@testing-library/react-native';

import { QueueItemSheet, type QueueSheetTarget } from '@/components/queue/QueueItemSheet';
import type { QueueItem } from '@/utils/play-queue';

const ITEM: QueueItem = { postId: 'p1', title: 'Home Lab Tour' };

const actions = () => ({ onPlay: jest.fn(), onRemove: jest.fn(), onMove: jest.fn() });

async function renderSheet(target: QueueSheetTarget | undefined) {
  const handlers = actions();
  const onClose = jest.fn();
  await render(<QueueItemSheet target={target} actions={handlers} onClose={onClose} />);
  return { ...handlers, onClose };
}

const at = (index: number, count: number): QueueSheetTarget => ({ item: ITEM, index, count });
const has = (testID: string) => screen.queryByTestId(testID) !== null;

describe('QueueItemSheet', () => {
  it('shows nothing without a target', async () => {
    await renderSheet(undefined);
    expect(has('queue-sheet')).toBe(false);
  });

  it('shows the video title, play now, remove and cancel', async () => {
    await renderSheet(at(1, 3));
    expect(screen.getByTestId('queue-sheet-title')).toHaveTextContent('Home Lab Tour');
    expect(screen.getByText('Play now')).toBeTruthy();
    expect(screen.getByText('Remove from queue')).toBeTruthy();
    expect(screen.getByText('Cancel')).toBeTruthy();
  });

  it.each([
    { name: 'in the middle', index: 1, count: 3, moves: ['top', 'up', 'down'] },
    { name: 'first of several', index: 0, count: 3, moves: ['down'] },
    { name: 'last of several', index: 2, count: 3, moves: ['top', 'up'] },
    { name: 'the only one', index: 0, count: 1, moves: [] },
  ])('offers the moves that make sense for the video $name', async ({ index, count, moves }) => {
    await renderSheet(at(index, count));
    for (const move of ['top', 'up', 'down']) {
      expect(has(`queue-sheet-${move}`)).toBe(moves.includes(move));
    }
  });

  it('labels the moves', async () => {
    await renderSheet(at(1, 3));
    expect(screen.getByText('Move to top')).toBeTruthy();
    expect(screen.getByText('Move up')).toBeTruthy();
    expect(screen.getByText('Move down')).toBeTruthy();
  });

  it('play now closes the sheet and plays the video', async () => {
    const handlers = await renderSheet(at(0, 1));
    await fireEvent.press(screen.getByTestId('queue-sheet-play'));
    expect(handlers.onClose).toHaveBeenCalledTimes(1);
    expect(handlers.onPlay).toHaveBeenCalledWith(ITEM);
  });

  it.each(['top', 'up', 'down'] as const)(
    '%s closes the sheet and moves the video',
    async (move) => {
      const handlers = await renderSheet(at(1, 3));
      await fireEvent.press(screen.getByTestId(`queue-sheet-${move}`));
      expect(handlers.onClose).toHaveBeenCalledTimes(1);
      expect(handlers.onMove).toHaveBeenCalledWith(ITEM, move);
      expect(handlers.onRemove).not.toHaveBeenCalled();
    },
  );

  it('remove closes the sheet and removes the video', async () => {
    const handlers = await renderSheet(at(0, 2));
    await fireEvent.press(screen.getByTestId('queue-sheet-remove'));
    expect(handlers.onClose).toHaveBeenCalledTimes(1);
    expect(handlers.onRemove).toHaveBeenCalledWith(ITEM);
  });

  it('cancel only closes the sheet', async () => {
    const handlers = await renderSheet(at(0, 2));
    await fireEvent.press(screen.getByTestId('queue-sheet-cancel'));
    expect(handlers.onClose).toHaveBeenCalledTimes(1);
    expect(handlers.onPlay).not.toHaveBeenCalled();
    expect(handlers.onRemove).not.toHaveBeenCalled();
    expect(handlers.onMove).not.toHaveBeenCalled();
  });

  it('closes from the backdrop', async () => {
    const handlers = await renderSheet(at(0, 1));
    await fireEvent.press(screen.getByTestId('queue-sheet-backdrop'));
    expect(handlers.onClose).toHaveBeenCalledTimes(1);
  });
});
