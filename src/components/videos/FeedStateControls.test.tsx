import { fireEvent, render, screen } from '@testing-library/react-native';

import { FeedStateControls } from '@/components/videos/FeedStateControls';
import type { FeedState } from '@/components/videos/use-feed-state';
import { AssDass } from '@/shared';
import { fixtureCreators, techCreator, techSideChannel } from '@test/fixtures';

function makeState(overrides: Partial<FeedState> = {}): FeedState {
  return {
    sort: AssDass.DESC,
    setSort: jest.fn(),
    search: {
      search: undefined,
      searchOpen: true,
      searchInput: 'lab',
      setSearchInput: jest.fn(),
      toggleSearch: jest.fn(),
    },
    selection: {
      selectedCreatorId: techCreator.id,
      selectedCreator: techCreator,
      channelId: undefined,
      creatorIds: [techCreator.id],
      selectCreator: jest.fn(),
      setSelectedChannelId: jest.fn(),
    },
    ...overrides,
  };
}

describe('FeedStateControls', () => {
  it('shows the state: search text and sort order', async () => {
    await render(<FeedStateControls creators={fixtureCreators} state={makeState()} />);
    expect(screen.getByTestId('video-search-input').props['value']).toBe('lab');
    expect(screen.getByText('Newest')).toBeTruthy();
  });

  it('sends sort and search changes back to the state', async () => {
    const state = makeState();
    await render(<FeedStateControls creators={fixtureCreators} state={state} />);

    await fireEvent.press(
      screen.getByRole('button', { name: 'Sorted by newest first. Tap to change.' }),
    );
    expect(state.setSort).toHaveBeenCalledWith(AssDass.ASC);

    await fireEvent.changeText(screen.getByTestId('video-search-input'), 'lab rats');
    expect(state.search.setSearchInput).toHaveBeenCalledWith('lab rats');

    await fireEvent.press(screen.getByTestId('video-search-toggle'));
    expect(state.search.toggleSearch).toHaveBeenCalledTimes(1);
  });

  it('sends creator and channel picks to the selection, and shows the selected channel', async () => {
    const base = makeState();
    const state = makeState({
      selection: { ...base.selection, channelId: techSideChannel.id },
    });
    await render(<FeedStateControls creators={fixtureCreators} state={state} />);
    expect(screen.getByRole('button', { name: techSideChannel.title })).toBeSelected();

    await fireEvent.press(screen.getByRole('button', { name: 'All' }));
    expect(state.selection.setSelectedChannelId).toHaveBeenCalledWith(undefined);

    await fireEvent.press(screen.getByTestId('subscription-picker'));
    await fireEvent.press(screen.getByTestId('subscription-option-all'));
    expect(state.selection.selectCreator).toHaveBeenCalledWith(undefined);
  });
});
