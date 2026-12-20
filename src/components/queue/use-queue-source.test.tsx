import { renderHook } from '@testing-library/react-native';
import { makeDownloadedVideo } from '@test/fixtures-downloads';

import { useQueueSource } from '@/components/queue/use-queue-source';
import type { QueueItem } from '@/utils/play-queue';

interface Query<T> {
  data: T | undefined;
  isError: boolean;
}

let mockPost: Query<{ progress?: number; videoAttachments?: { guid?: string }[] | null }>;
let mockDelivery: Query<unknown>;
let mockOffline: boolean;
let mockDownload: ReturnType<typeof makeDownloadedVideo> | undefined;
let mockResume: { ready: boolean; seconds: number | undefined };
const mockUseGetVideoPost = jest.fn();
const mockUseGetVideoDelivery = jest.fn();
const mockUseResumePosition = jest.fn();

jest.mock('@/shared', () => ({
  ...jest.requireActual<object>('@/shared'),
  useSession: () => ({ token: 'tok', tokenExpiration: 'exp' }),
  useGetVideoPost: (...args: unknown[]) => {
    mockUseGetVideoPost(...args);
    return mockPost;
  },
  useGetVideoDelivery: (...args: unknown[]) => {
    mockUseGetVideoDelivery(...args);
    return mockDelivery;
  },
}));
jest.mock('@/hooks/use-offline', () => ({ useIsOffline: () => mockOffline }));
jest.mock('@/hooks/use-video-download', () => ({ useDownloadedVideo: () => mockDownload }));
jest.mock('@/hooks/use-resume-position', () => ({
  useResumePosition: (...args: unknown[]) => {
    mockUseResumePosition(...args);
    return mockResume;
  },
}));

const DELIVERY = {
  groups: [
    {
      origins: [{ url: 'https://edge.floatplane.test/guid/' }],
      variants: [{ url: '/720.m3u8' }],
    },
  ],
};
const STREAM_URL = 'https://edge.floatplane.test/guid/720.m3u8';

const ITEM: QueueItem = {
  postId: 'p1',
  title: 'Home Lab',
  channel: 'Tech',
  thumbnailUrl: 'https://img/p1.jpg',
};

beforeEach(() => {
  mockPost = { data: { videoAttachments: [{ guid: 'g1' }] }, isError: false };
  mockDelivery = { data: DELIVERY, isError: false };
  mockOffline = false;
  mockDownload = undefined;
  mockResume = { ready: true, seconds: 42 };
  mockUseGetVideoPost.mockClear();
  mockUseGetVideoDelivery.mockClear();
  mockUseResumePosition.mockClear();
});

const load = async (item: QueueItem = ITEM) =>
  (await renderHook(() => useQueueSource(item))).result;

describe('a streamed video', () => {
  it('is ready with an authenticated, labelled stream and the media for the mini player', async () => {
    const result = await load();
    expect(result.current).toEqual({
      status: 'ready',
      media: {
        key: 'video:p1',
        kind: 'video',
        id: 'p1',
        title: 'Home Lab',
        subtitle: 'Tech',
        artwork: 'https://img/p1.jpg',
        resumeAt: 42,
      },
      source: expect.objectContaining({
        uri: STREAM_URL,
        contentType: 'hls',
        headers: expect.objectContaining({ ['Authorization']: 'Bearer tok' }) as unknown,
        metadata: { title: 'Home Lab', artist: 'Tech', artwork: 'https://img/p1.jpg' },
      }) as unknown,
    });
  });

  it('leaves out the channel and artwork it does not have', async () => {
    const result = await load({ postId: 'p1', title: 'Home Lab' });
    expect(result.current).toMatchObject({ status: 'ready' });
    const { media } = result.current as { media: object };
    expect(media).toStrictEqual({
      key: 'video:p1',
      kind: 'video',
      id: 'p1',
      title: 'Home Lab',
      resumeAt: 42,
    });
  });

  it('asks for the post, its delivery of the first attachment, and the resume position', async () => {
    await load();
    expect(mockUseGetVideoPost).toHaveBeenLastCalledWith('tok', 'exp', 'p1');
    expect(mockUseGetVideoDelivery).toHaveBeenLastCalledWith('tok', 'exp', 'g1');
    expect(mockUseResumePosition).toHaveBeenLastCalledWith('tok', 'p1', mockPost.data);
  });

  it('is loading until the post is there', async () => {
    mockPost = { data: undefined, isError: false };
    mockDelivery = { data: undefined, isError: false };
    expect((await load()).current).toEqual({ status: 'loading' });
  });

  it('is loading until the delivery is there', async () => {
    mockDelivery = { data: undefined, isError: false };
    expect((await load()).current).toEqual({ status: 'loading' });
  });

  it('is loading until the resume position is known', async () => {
    mockResume = { ready: false, seconds: undefined };
    expect((await load()).current).toEqual({ status: 'loading' });
  });

  it.each([
    ['the post fails', () => (mockPost = { data: undefined, isError: true })],
    ['the delivery fails', () => (mockDelivery = { data: undefined, isError: true })],
    [
      'the post has no attachments',
      () => (mockPost = { data: { videoAttachments: [] }, isError: false }),
    ],
    [
      'the attachments are missing',
      () => (mockPost = { data: { videoAttachments: null }, isError: false }),
    ],
    [
      'the first attachment has no guid',
      () => (mockPost = { data: { videoAttachments: [{}] }, isError: false }),
    ],
    [
      'the delivery has no playable stream',
      () => (mockDelivery = { data: { groups: [] }, isError: false }),
    ],
  ])('fails when %s', async (_name, arrange) => {
    arrange();
    expect((await load()).current).toEqual({ status: 'failed' });
  });
});

describe('offline', () => {
  it('fails for a video that is not downloaded, without asking for a stream or progress', async () => {
    mockOffline = true;
    expect((await load()).current).toEqual({ status: 'failed' });
    expect(mockUseGetVideoPost).toHaveBeenLastCalledWith('tok', 'exp', undefined);
    expect(mockUseResumePosition).toHaveBeenLastCalledWith(undefined, 'p1', mockPost.data);
  });
});

describe('a downloaded video', () => {
  beforeEach(() => {
    mockDownload = makeDownloadedVideo({ postId: 'p1', title: 'Home Lab', channel: 'Tech' });
  });

  it('plays from its file, with the download key, even offline', async () => {
    mockOffline = true;
    const result = await load();
    expect(result.current).toEqual({
      status: 'ready',
      media: expect.objectContaining({ key: 'download:p1', id: 'p1', resumeAt: 42 }) as unknown,
      source: expect.objectContaining({
        uri: 'file:///document/downloads/p1.mp4',
      }) as unknown,
    });
  });

  it('does not fetch the stream', async () => {
    await load();
    expect(mockUseGetVideoPost).toHaveBeenLastCalledWith('tok', 'exp', undefined);
  });

  it('is loading until the resume position is known', async () => {
    mockResume = { ready: false, seconds: undefined };
    expect((await load()).current).toEqual({ status: 'loading' });
  });

  it('does not fail when the stream queries have errors', async () => {
    mockPost = { data: undefined, isError: true };
    expect((await load()).current).toMatchObject({ status: 'ready' });
  });
});
