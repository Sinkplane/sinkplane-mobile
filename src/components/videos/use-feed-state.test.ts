import { act, renderHook } from '@testing-library/react-native';

import { useFeedState } from '@/components/videos/use-feed-state';
import { AssDass, type Creator } from '@/shared';
import {
  fixtureCreators,
  fixtureSubscriptions,
  gamingCreator,
  techCreator,
  techSideChannel,
} from '@test/fixtures';

const mockSession = {
  subscriptions: fixtureSubscriptions,
  setSubscription: jest.fn(),
  setCreator: jest.fn(),
};
jest.mock('@/shared', () => ({
  ...jest.requireActual<object>('@/shared'),
  useSession: () => mockSession,
}));

beforeEach(() => {
  jest.useFakeTimers();
  mockSession.setSubscription.mockReset();
  mockSession.setCreator.mockReset();
  mockSession.subscriptions = fixtureSubscriptions;
});

afterEach(() => {
  jest.useRealTimers();
});

const render = (creators: Creator[] | undefined) => renderHook(() => useFeedState(creators));
const renderAll = () => render(fixtureCreators);

describe('useFeedState › sort', () => {
  it('starts newest first and follows the setter', async () => {
    const { result } = await renderAll();
    expect(result.current.sort).toBe(AssDass.DESC);
    await act(() => {
      result.current.setSort(AssDass.ASC);
    });
    expect(result.current.sort).toBe(AssDass.ASC);
  });
});

describe('useFeedState › search', () => {
  it('starts closed and empty', async () => {
    const { result } = await renderAll();
    expect(result.current.search).toMatchObject({
      search: undefined,
      searchOpen: false,
      searchInput: '',
    });
  });

  it('debounces typing by 300ms and trims the query', async () => {
    const { result } = await renderAll();
    await act(() => {
      result.current.search.setSearchInput('  lab rats ');
    });
    expect(result.current.search.searchInput).toBe('  lab rats ');
    expect(result.current.search.search).toBeUndefined();

    await act(() => {
      jest.advanceTimersByTime(299);
    });
    expect(result.current.search.search).toBeUndefined();
    await act(() => {
      jest.advanceTimersByTime(1);
    });
    expect(result.current.search.search).toBe('lab rats');
  });

  it('treats a blank query as no search', async () => {
    const { result } = await renderAll();
    await act(() => {
      result.current.search.setSearchInput('lab');
    });
    await act(() => {
      jest.advanceTimersByTime(300);
    });
    expect(result.current.search.search).toBe('lab');
    await act(() => {
      result.current.search.setSearchInput('   ');
    });
    await act(() => {
      jest.advanceTimersByTime(300);
    });
    expect(result.current.search.search).toBeUndefined();
  });

  it('opens on toggle, and closing clears the input', async () => {
    const { result } = await renderAll();
    await act(() => {
      result.current.search.toggleSearch();
    });
    expect(result.current.search.searchOpen).toBe(true);
    await act(() => {
      result.current.search.setSearchInput('lab');
    });
    expect(result.current.search.searchInput).toBe('lab');

    await act(() => {
      result.current.search.toggleSearch();
    });
    expect(result.current.search.searchOpen).toBe(false);
    expect(result.current.search.searchInput).toBe('');
  });
});

describe('useFeedState › selection', () => {
  it('starts on every creator', async () => {
    const { result } = await renderAll();
    expect(result.current.selection).toMatchObject({
      selectedCreatorId: undefined,
      selectedCreator: undefined,
      channelId: undefined,
      creatorIds: [techCreator.id, gamingCreator.id],
    });
  });

  it('has no creators before they are known', async () => {
    const { result } = await render(undefined);
    expect(result.current.selection.creatorIds).toEqual([]);
  });

  it('narrows to a creator and makes it the session subscription', async () => {
    const { result } = await renderAll();
    await act(() => {
      result.current.selection.selectCreator(gamingCreator.id);
    });
    expect(result.current.selection.selectedCreatorId).toBe(gamingCreator.id);
    expect(result.current.selection.selectedCreator).toBe(gamingCreator);
    expect(result.current.selection.creatorIds).toEqual([gamingCreator.id]);
    expect(mockSession.setCreator).toHaveBeenCalledWith(gamingCreator);
    expect(mockSession.setSubscription).toHaveBeenCalledWith(
      fixtureSubscriptions.find((subscription) => subscription.creator === gamingCreator.id),
    );
  });

  it('leaves the subscription alone when the creator has none', async () => {
    mockSession.subscriptions = [];
    const { result } = await renderAll();
    await act(() => {
      result.current.selection.selectCreator(techCreator.id);
    });
    expect(mockSession.setCreator).toHaveBeenCalledWith(techCreator);
    expect(mockSession.setSubscription).not.toHaveBeenCalled();
  });

  it('widening back to all changes nothing in the session', async () => {
    const { result } = await renderAll();
    await act(() => {
      result.current.selection.selectCreator(techCreator.id);
    });
    mockSession.setCreator.mockReset();
    mockSession.setSubscription.mockReset();
    await act(() => {
      result.current.selection.selectCreator(undefined);
    });
    expect(result.current.selection.selectedCreator).toBeUndefined();
    expect(result.current.selection.creatorIds).toEqual([techCreator.id, gamingCreator.id]);
    expect(mockSession.setCreator).not.toHaveBeenCalled();
    expect(mockSession.setSubscription).not.toHaveBeenCalled();
  });

  it('ignores an unknown creator id (everything is shown, session untouched)', async () => {
    const { result } = await renderAll();
    await act(() => {
      result.current.selection.selectCreator('nobody');
    });
    expect(result.current.selection.selectedCreator).toBeUndefined();
    expect(result.current.selection.creatorIds).toEqual([techCreator.id, gamingCreator.id]);
    expect(mockSession.setCreator).not.toHaveBeenCalled();
  });

  it('keeps a channel of the selected creator, and resets it on another creator', async () => {
    const { result } = await renderAll();
    await act(() => {
      result.current.selection.selectCreator(techCreator.id);
    });
    await act(() => {
      result.current.selection.setSelectedChannelId(techSideChannel.id);
    });
    expect(result.current.selection.channelId).toBe(techSideChannel.id);

    await act(() => {
      result.current.selection.selectCreator(gamingCreator.id);
    });
    expect(result.current.selection.channelId).toBeUndefined();
  });

  it('drops a channel that is not the creator’s, or when no creator is selected', async () => {
    const { result } = await renderAll();
    await act(() => {
      result.current.selection.setSelectedChannelId(techSideChannel.id);
    });
    expect(result.current.selection.channelId).toBeUndefined();

    await act(() => {
      result.current.selection.selectCreator(gamingCreator.id);
      result.current.selection.setSelectedChannelId(techSideChannel.id);
    });
    expect(result.current.selection.channelId).toBeUndefined();
  });

  it('falls back to all when the selected creator is no longer subscribed', async () => {
    let creators = fixtureCreators;
    const { result, rerender } = await renderHook(() => useFeedState(creators));
    await act(() => {
      result.current.selection.selectCreator(gamingCreator.id);
    });
    creators = [techCreator];
    await rerender({});
    expect(result.current.selection.selectedCreator).toBeUndefined();
    expect(result.current.selection.creatorIds).toEqual([techCreator.id]);
  });
});
