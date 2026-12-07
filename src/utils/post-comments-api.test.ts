import { fetchedRequests, fetchedUrls, mockFetch } from '@test/library-helpers';
import { makeComments } from '@test/fixtures';

import { COMMENTS_PAGE_SIZE, fetchComments, nextCommentsCursor } from './post-comments-api';

describe('fetchComments', () => {
  it('requests the first page of a post, authenticated', async () => {
    const comments = makeComments('p1', 3);
    const fetchMock = mockFetch(() => ({ body: comments }));

    expect(await fetchComments('tok', 'p1', undefined)).toEqual(comments);

    const [url] = fetchedUrls(fetchMock);
    expect(url?.pathname).toBe('/api/v3/comment');
    expect(url?.searchParams.get('blogPost')).toBe('p1');
    expect(url?.searchParams.get('limit')).toBe('20');
    expect(url?.searchParams.has('fetchAfter')).toBe(false);
    expect(fetchedRequests(fetchMock)[0]?.headers['Authorization']).toBe('Bearer tok');
  });

  it('continues after a comment id', async () => {
    const fetchMock = mockFetch(() => ({ body: [] }));

    await fetchComments('tok', 'p1', 'p1-comment-20');

    expect(fetchedUrls(fetchMock)[0]?.searchParams.get('fetchAfter')).toBe('p1-comment-20');
  });

  it('treats an empty cursor as the first page', async () => {
    const fetchMock = mockFetch(() => ({ body: [] }));

    await fetchComments('tok', 'p1', '');

    expect(fetchedUrls(fetchMock)[0]?.searchParams.has('fetchAfter')).toBe(false);
  });

  it('throws with the status and body when Floatplane refuses', async () => {
    mockFetch(() => ({ status: 502, text: 'bad gateway' }));

    await expect(fetchComments('tok', 'p1', undefined)).rejects.toThrow(
      'Failed to fetch comments: 502 - bad gateway',
    );
  });
});

describe('nextCommentsCursor', () => {
  it('is the last comment id after a full page', () => {
    const page = makeComments('p1', COMMENTS_PAGE_SIZE);

    expect(nextCommentsCursor(page)).toBe('p1-comment-20');
  });

  it('is none after a short page, or an empty one', () => {
    expect(nextCommentsCursor(makeComments('p1', COMMENTS_PAGE_SIZE - 1))).toBeUndefined();
    expect(nextCommentsCursor([])).toBeUndefined();
  });

  it('pages 20 comments at a time', () => {
    expect(COMMENTS_PAGE_SIZE).toBe(20);
  });
});
