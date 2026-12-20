import { fireEvent, render, screen } from '@testing-library/react-native';

import { QueueRow } from '@/components/queue/QueueRow';
import type { QueueItem } from '@/utils/play-queue';

const ITEM: QueueItem = {
  postId: 'p1',
  title: 'Home Lab Tour',
  channel: 'Tech Channel',
  thumbnailUrl: 'https://img/p1.jpg',
  durationSeconds: 754,
};

const actions = () => ({
  onPlay: jest.fn(),
  onOptions: jest.fn(),
  onRemove: jest.fn(),
  onMove: jest.fn(),
});

async function renderRow(
  overrides: { item?: QueueItem; first?: boolean; last?: boolean; starting?: boolean } = {},
) {
  const handlers = actions();
  await render(
    <QueueRow
      item={overrides.item ?? ITEM}
      first={overrides.first ?? false}
      last={overrides.last ?? false}
      starting={overrides.starting ?? false}
      {...handlers}
    />,
  );
  return handlers;
}

const row = () => screen.getByTestId('queue-item-p1');
const actionNames = (): string[] =>
  (row().props['accessibilityActions'] as { name: string }[]).map(({ name }) => name);
const doAction = (actionName: string) =>
  fireEvent(row(), 'accessibilityAction', { nativeEvent: { actionName } });

describe('QueueRow', () => {
  it('shows the title, channel and duration', async () => {
    await renderRow();
    expect(screen.getByText('Home Lab Tour')).toBeTruthy();
    expect(screen.getByText('Tech Channel')).toBeTruthy();
    expect(screen.getByText('12:34')).toBeTruthy();
  });

  it('leaves out the channel and the duration it does not have', async () => {
    await renderRow({ item: { postId: 'p1', title: 'Home Lab Tour' } });
    expect(screen.queryByText('Tech Channel')).toBeNull();
    expect(screen.queryByText(/\d:\d\d/)).toBeNull();
  });

  it('shows no duration badge for a zero duration', async () => {
    await renderRow({ item: { postId: 'p1', title: 'T', durationSeconds: 0 } });
    expect(screen.queryByText('0:00')).toBeNull();
  });

  it('says Starting… instead of the channel while it loads, and cannot be pressed', async () => {
    await renderRow({ starting: true });
    expect(screen.getByText('Starting…')).toBeTruthy();
    expect(screen.queryByText('Tech Channel')).toBeNull();
    expect(row().props['accessibilityState']).toMatchObject({ disabled: true });
  });

  it('can be pressed when it is not loading', async () => {
    await renderRow();
    expect(row().props['accessibilityState']).toMatchObject({ disabled: false });
  });

  it('plays on tap and offers options on long-press', async () => {
    const handlers = await renderRow();
    await fireEvent.press(row());
    expect(handlers.onPlay).toHaveBeenCalledWith(ITEM);
    await fireEvent(row(), 'longPress');
    expect(handlers.onOptions).toHaveBeenCalledWith(ITEM);
    expect(handlers.onRemove).not.toHaveBeenCalled();
  });

  it('removes with the ✕ without playing', async () => {
    const handlers = await renderRow();
    await fireEvent.press(screen.getByTestId('queue-remove-p1'));
    expect(handlers.onRemove).toHaveBeenCalledWith(ITEM);
    expect(handlers.onPlay).not.toHaveBeenCalled();
  });

  it('is labelled for screen readers', async () => {
    await renderRow();
    expect(screen.getByLabelText('Play Home Lab Tour')).toBeTruthy();
    expect(screen.getByLabelText('Remove Home Lab Tour from queue')).toBeTruthy();
  });

  describe('screen reader actions', () => {
    it('offers every move in the middle of the queue, and remove', async () => {
      await renderRow();
      expect(actionNames()).toEqual(['top', 'up', 'down', 'remove']);
    });

    it('offers no upward move for the first video', async () => {
      await renderRow({ first: true });
      expect(actionNames()).toEqual(['down', 'remove']);
    });

    it('offers no downward move for the last video', async () => {
      await renderRow({ last: true });
      expect(actionNames()).toEqual(['top', 'up', 'remove']);
    });

    it('offers only remove for the only video', async () => {
      await renderRow({ first: true, last: true });
      expect(actionNames()).toEqual(['remove']);
    });

    it('labels the actions', async () => {
      await renderRow();
      expect(row().props['accessibilityActions']).toEqual([
        { name: 'top', label: 'Move to top' },
        { name: 'up', label: 'Move up' },
        { name: 'down', label: 'Move down' },
        { name: 'remove', label: 'Remove from queue' },
      ]);
    });

    it.each(['top', 'up', 'down'] as const)('performs %s as a move', async (move) => {
      const handlers = await renderRow();
      await doAction(move);
      expect(handlers.onMove).toHaveBeenCalledWith(ITEM, move);
      expect(handlers.onRemove).not.toHaveBeenCalled();
    });

    it('performs remove', async () => {
      const handlers = await renderRow();
      await doAction('remove');
      expect(handlers.onRemove).toHaveBeenCalledWith(ITEM);
      expect(handlers.onMove).not.toHaveBeenCalled();
    });

    it('ignores any other action', async () => {
      const handlers = await renderRow();
      await doAction('activate');
      expect(handlers.onRemove).not.toHaveBeenCalled();
      expect(handlers.onMove).not.toHaveBeenCalled();
      expect(handlers.onPlay).not.toHaveBeenCalled();
    });
  });
});
