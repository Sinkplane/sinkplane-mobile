import { fireEvent, render, renderHook, screen } from '@testing-library/react-native';

import { useVideoCell } from '@/components/videos/use-video-cell';
import type { Video } from '@/shared';
import { makeVideo, techCreator, techMainChannel } from '@test/fixtures';

const mockRouter = { push: jest.fn() };
jest.mock('expo-router', () => ({ useRouter: () => mockRouter }));

const mockProgress = jest.fn();
jest.mock('@/shared', () => ({
  ...jest.requireActual<object>('@/shared'),
  useGetVideoProgress: (...args: unknown[]): unknown => mockProgress(...args),
}));

const DURATION = 600;
const video = (id: string, duration = DURATION): Video =>
  makeVideo(techCreator, techMainChannel, { id, title: `Title ${id}`, duration });
const first = video('v1');
const second = video('v2');
const textPost: Video = {
  ...video('v3'),
  metadata: { ...video('v3').metadata, hasVideo: false },
  videoAttachments: [],
};

beforeEach(() => {
  mockRouter.push.mockReset();
  mockProgress.mockReset().mockReturnValue({ data: undefined });
});

async function cellOf(video: Video, openMenu = jest.fn(), videos = [first, second, textPost]) {
  const { result } = await renderHook(() => useVideoCell('tok', videos, openMenu));
  await render(result.current(video));
}

describe('useVideoCell', () => {
  it('asks for the progress of every listed video', async () => {
    await renderHook(() => useVideoCell('tok', [first, second], jest.fn()));
    expect(mockProgress).toHaveBeenCalledWith('tok', ['v1', 'v2']);
  });

  it('asks without a token while offline (undefined)', async () => {
    await renderHook(() => useVideoCell(undefined, [first], jest.fn()));
    expect(mockProgress).toHaveBeenCalledWith(undefined, ['v1']);
  });

  it('renders the video as a list item', async () => {
    await cellOf(first);
    expect(screen.getByTestId('video-list-item-v1')).toBeTruthy();
    expect(screen.getByText('Title v1')).toBeTruthy();
  });

  it('shows that video’s saved progress only', async () => {
    mockProgress.mockReturnValue({
      data: [
        { id: 'v1', progress: 150 },
        { id: 'v2', progress: 0 },
      ],
    });
    await cellOf(first);
    expect(screen.getByTestId('video-progress-v1')).toHaveStyle({ width: '25%' });

    await cellOf(second);
    expect(screen.queryByTestId('video-progress-v2')).toBeNull();
  });

  it('shows no progress before it loads', async () => {
    await cellOf(first);
    expect(screen.queryByTestId('video-progress-v1')).toBeNull();
  });

  it('opens the video page on press', async () => {
    await cellOf(first);
    await fireEvent.press(screen.getByTestId('video-list-item-v1'));
    expect(mockRouter.push).toHaveBeenCalledWith({
      pathname: '/video/[id]',
      params: { id: 'v1' },
    });
  });

  it('opens the download menu on long press of a video', async () => {
    const openMenu = jest.fn();
    await cellOf(first, openMenu);
    await fireEvent(screen.getByTestId('video-list-item-v1'), 'longPress');
    expect(openMenu).toHaveBeenCalledWith(first);
  });

  it('offers no menu for a post without a video', async () => {
    const openMenu = jest.fn();
    await cellOf(textPost, openMenu);
    await fireEvent(screen.getByTestId('video-list-item-v3'), 'longPress');
    expect(openMenu).not.toHaveBeenCalled();
  });

  it('keeps the same render function while nothing changed', async () => {
    const openMenu = jest.fn();
    const videos = [first];
    const { result, rerender } = await renderHook(() => useVideoCell('tok', videos, openMenu));
    const before = result.current;
    await rerender({});
    expect(result.current).toBe(before);
  });
});
