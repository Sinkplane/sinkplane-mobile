import { AssDass } from '@/shared';
import { fetchedRequests, fetchedUrls, libraryVideo, mockFetch } from '@test/library-helpers';

import { fetchCreatorVideos, type CreatorPostsParams } from './creator-posts-api';

const params = (overrides: Partial<CreatorPostsParams> = {}): CreatorPostsParams => ({
  token: 'tok',
  limit: 20,
  search: '',
  sort: AssDass.DESC,
  channel: undefined,
  ...overrides,
});

describe('fetchCreatorVideos', () => {
  it('requests one creator page by offset and returns its posts', async () => {
    const videos = [libraryVideo('a'), libraryVideo('b')];
    const fetchMock = mockFetch(() => ({ body: videos }));

    expect(await fetchCreatorVideos(params(), { id: 'creator-1', fetchAfter: 40 })).toEqual(videos);

    const [url] = fetchedUrls(fetchMock);
    expect(url?.pathname).toBe('/api/v3/content/creator');
    expect(Object.fromEntries(url?.searchParams ?? [])).toEqual({
      id: 'creator-1',
      limit: '20',
      fetchAfter: '40',
      search: '',
      sort: 'DESC',
      hasVideo: 'false',
      hasAudio: 'false',
      hasPicture: 'false',
      hasText: 'false',
    });
    expect(fetchedRequests(fetchMock)[0]?.headers['Authorization']).toBe('Bearer tok');
  });

  it('passes the search, sort and limit', async () => {
    const fetchMock = mockFetch(() => ({ body: [] }));

    await fetchCreatorVideos(params({ search: 'linux', sort: AssDass.ASC, limit: 5 }), {
      id: 'c',
      fetchAfter: 0,
    });

    const query = fetchedUrls(fetchMock)[0]?.searchParams;
    expect(query?.get('search')).toBe('linux');
    expect(query?.get('sort')).toBe('ASC');
    expect(query?.get('limit')).toBe('5');
    expect(query?.get('fetchAfter')).toBe('0');
  });

  it('filters by channel only when one is given', async () => {
    const fetchMock = mockFetch(() => ({ body: [] }));

    await fetchCreatorVideos(params({ channel: 'ch-1' }), { id: 'c', fetchAfter: 0 });
    await fetchCreatorVideos(params({ channel: '' }), { id: 'c', fetchAfter: 0 });
    await fetchCreatorVideos(params({ channel: undefined }), { id: 'c', fetchAfter: 0 });

    const [withChannel, empty, none] = fetchedUrls(fetchMock);
    expect(withChannel?.searchParams.get('channel')).toBe('ch-1');
    expect(empty?.searchParams.has('channel')).toBe(false);
    expect(none?.searchParams.has('channel')).toBe(false);
  });

  it('throws with the status and body when Floatplane refuses', async () => {
    mockFetch(() => ({ status: 429, text: 'slow down' }));

    await expect(fetchCreatorVideos(params(), { id: 'c', fetchAfter: 0 })).rejects.toThrow(
      'Failed to fetch videos: 429 - slow down',
    );
  });
});
