import type { VideoPost } from '@/shared';
import {
  fetchedRequests,
  fetchedUrls,
  mockFetch,
  mockFetchFailing,
  type FakeResponse,
} from '@test/library-helpers';
import {
  makeComments,
  makeVideo,
  makeVideoPost,
  techCreator,
  techMainChannel,
} from '@test/fixtures';

import {
  fetchAllComments,
  fetchCaptionText,
  fetchPostDetail,
  MAX_COMMENTS_PER_POST,
} from './library-api';

const TOKEN = 'secret-token';

interface Track {
  readonly language: string;
  readonly kind: string;
  readonly src: string;
  readonly processing?: boolean;
}

const track = (language: string, kind = 'captions', extra: Partial<Track> = {}): Track => ({
  language,
  kind,
  src: `https://captions.test/${language}-${kind}.vtt`,
  processing: false,
  ...extra,
});

/** A post whose attachments carry `tracks` (one attachment per inner list). */
const postWith = (...attachments: (readonly Track[] | null | undefined)[]): VideoPost =>
  ({
    videoAttachments: attachments.map((textTracks) => ({ textTracks })),
  }) as unknown as VideoPost;

const vttFor = (name: string): FakeResponse => ({
  text: `WEBVTT\n\n00:00:01.000 --> 00:00:02.000\n${name}\n`,
});

describe('fetchPostDetail', () => {
  it('fetches the post by id and returns its details', async () => {
    const post = makeVideoPost(makeVideo(techCreator, techMainChannel, { id: 'p 1' }));
    const fetchMock = mockFetch(() => ({ body: post }));

    expect(await fetchPostDetail(TOKEN, 'p 1')).toEqual(post);

    const [url] = fetchedUrls(fetchMock);
    expect(url?.pathname).toBe('/api/v3/content/post');
    expect(url?.searchParams.get('id')).toBe('p 1');
    expect(fetchedRequests(fetchMock)[0]?.href).toContain('id=p%201');
    expect(fetchedRequests(fetchMock)[0]?.headers['Authorization']).toBe(`Bearer ${TOKEN}`);
  });

  it('throws with the status when Floatplane refuses', async () => {
    mockFetch(() => ({ status: 403, text: 'no' }));

    await expect(fetchPostDetail(TOKEN, 'p1')).rejects.toThrow(
      '/api/v3/content/post?id=p1 answered 403',
    );
  });
});

describe('fetchCaptionText', () => {
  const textOf = (vtt: string): Promise<string | undefined> => {
    mockFetch(() => ({ text: vtt }));
    return fetchCaptionText(TOKEN, postWith([track('en')]));
  };

  it('is empty, without fetching, when the post has no caption track', async () => {
    const fetchMock = mockFetch(() => vttFor('x'));

    expect(await fetchCaptionText(TOKEN, postWith())).toBe('');
    expect(await fetchCaptionText(TOKEN, postWith(undefined))).toBe('');
    expect(await fetchCaptionText(TOKEN, postWith(null))).toBe('');
    expect(await fetchCaptionText(TOKEN, postWith([]))).toBe('');
    expect(await fetchCaptionText(TOKEN, {} as unknown as VideoPost)).toBe('');
    expect(await fetchCaptionText(TOKEN, { videoAttachments: null } as unknown as VideoPost)).toBe(
      '',
    );
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('only takes captions and subtitles tracks', async () => {
    const fetchMock = mockFetch(() => vttFor('x'));
    const post = postWith([
      track('en', 'chapters'),
      track('en', 'metadata'),
      track('en', 'descriptions'),
    ]);

    expect(await fetchCaptionText(TOKEN, post)).toBe('');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it.each(['captions', 'subtitles'])('takes a %s track', async (kind) => {
    const fetchMock = mockFetch(() => vttFor('hello'));

    expect(await fetchCaptionText(TOKEN, postWith([track('en', kind)]))).toBe('hello');
    expect(fetchedRequests(fetchMock)[0]?.href).toBe(`https://captions.test/en-${kind}.vtt`);
  });

  it('skips tracks still processing', async () => {
    const fetchMock = mockFetch(() => vttFor('ready'));
    const post = postWith([track('en', 'captions', { processing: true }), track('de')]);

    expect(await fetchCaptionText(TOKEN, post)).toBe('ready');
    expect(fetchedRequests(fetchMock)[0]?.href).toBe('https://captions.test/de-captions.vtt');
  });

  it('is empty when every track is still processing', async () => {
    const fetchMock = mockFetch(() => vttFor('x'));

    expect(
      await fetchCaptionText(TOKEN, postWith([track('en', 'captions', { processing: true })])),
    ).toBe('');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('prefers an English track over the first one', async () => {
    const fetchMock = mockFetch(() => vttFor('x'));

    await fetchCaptionText(TOKEN, postWith([track('de'), track('fr'), track('en-GB')]));

    expect(fetchedRequests(fetchMock)[0]?.href).toBe('https://captions.test/en-GB-captions.vtt');
  });

  it('takes the first track when none is English', async () => {
    const fetchMock = mockFetch(() => vttFor('x'));

    await fetchCaptionText(TOKEN, postWith([track('de'), track('fr')]));

    expect(fetchedRequests(fetchMock)[0]?.href).toBe('https://captions.test/de-captions.vtt');
  });

  it('looks across every attachment, and passes over those without tracks', async () => {
    const fetchMock = mockFetch(() => vttFor('x'));

    await fetchCaptionText(TOKEN, postWith(null, [track('de')], undefined, [track('en')]));

    expect(fetchedRequests(fetchMock)[0]?.href).toBe('https://captions.test/en-captions.vtt');
  });

  it('sends the session token with the request', async () => {
    const fetchMock = mockFetch(() => vttFor('x'));

    await fetchCaptionText(TOKEN, postWith([track('en')]));

    expect(fetchedRequests(fetchMock)[0]?.headers['Authorization']).toBe(`Bearer ${TOKEN}`);
  });

  it('keeps only the spoken text of the WebVTT file', async () => {
    const vtt = [
      'WEBVTT',
      '',
      'STYLE',
      'REGION',
      'NOTE a comment',
      '',
      '1',
      '00:00:01.000 --> 00:00:03.000',
      'Hello <b>brave</b> new',
      '',
      '2',
      '00:00:03.000 --> 00:00:05.000 align:start',
      '<c.yellow>world</c> &amp; friends',
      '',
    ].join('\n');

    expect(await textOf(vtt)).toBe('Hello brave new world & friends');
  });

  it('handles CRLF line endings, indentation and runs of spaces', async () => {
    const vtt =
      'WEBVTT\r\n\r\n00:00:01.000 --> 00:00:03.000\r\n  one   two \r\n\r\n00:00:04.000 --> 00:00:05.000\r\nthree\r\n';

    expect(await textOf(vtt)).toBe('one two three');
  });

  it('keeps cue text that merely starts like a header word', async () => {
    const vtt = 'WEBVTT\n\n00:00:01.000 --> 00:00:03.000\nNOTES from the field\nSTYLED hair\n';

    expect(await textOf(vtt)).toBe('NOTES from the field STYLED hair');
  });

  it('keeps cue text containing digits', async () => {
    const vtt = 'WEBVTT\n\n00:00:01.000 --> 00:00:03.000\n3 apples and 12 pears\n';

    expect(await textOf(vtt)).toBe('3 apples and 12 pears');
  });

  it('drops every line of a multi-line NOTE block, and of STYLE / REGION blocks', async () => {
    const vtt = [
      'WEBVTT',
      '',
      'NOTE',
      'line one of a note',
      'line two of a note',
      '',
      'STYLE',
      '::cue { color: red }',
      '',
      'REGION',
      'id:speaker width:40%',
      '',
      '00:00:01.000 --> 00:00:02.000',
      'spoken',
      '',
    ].join('\n');

    expect(await textOf(vtt)).toBe('spoken');
  });

  it('keeps number-only cue text, and drops the cue id line before the timing', async () => {
    const vtt =
      'WEBVTT\n\n7\n00:00:01.000 --> 00:00:02.000\n42\n\n8\n00:00:03.000 --> 00:00:04.000\nmore\n';

    expect(await textOf(vtt)).toBe('42 more');
  });

  it('is empty for a file with no cues', async () => {
    expect(await textOf('WEBVTT\n')).toBe('');
  });

  it('is undefined (not empty) when the caption file cannot be fetched', async () => {
    mockFetch(() => ({ status: 500, text: 'oops' }));

    expect(await fetchCaptionText(TOKEN, postWith([track('en')]))).toBeUndefined();
  });

  it('is undefined (not empty) when the request fails', async () => {
    mockFetchFailing();

    expect(await fetchCaptionText(TOKEN, postWith([track('en')]))).toBeUndefined();
  });
});

describe('fetchAllComments', () => {
  /** A fake /api/v3/comment serving `total` comments, 20 per page after `fetchAfter`. */
  const serve = (total: number): jest.Mock => {
    const all = makeComments('p1', total);
    return mockFetch((url) => {
      if (url.pathname !== '/api/v3/comment') {
        return undefined;
      }
      const after = url.searchParams.get('fetchAfter');
      const start = after === null ? 0 : all.findIndex((comment) => comment.id === after) + 1;
      return { body: all.slice(start, start + Number(url.searchParams.get('limit'))) };
    });
  };

  it('has no comments to fetch when there are none', async () => {
    const fetchMock = serve(0);

    expect(await fetchAllComments(TOKEN, 'p1')).toEqual([]);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('stops at a short page', async () => {
    const fetchMock = serve(19);

    expect(await fetchAllComments(TOKEN, 'p1')).toEqual(makeComments('p1', 19));
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('asks once more after a full page, and stops at the empty one', async () => {
    const fetchMock = serve(20);

    expect(await fetchAllComments(TOKEN, 'p1')).toHaveLength(20);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('pages with the last comment id as the cursor', async () => {
    const fetchMock = serve(45);

    const comments = await fetchAllComments(TOKEN, 'p1');

    expect(comments.map((comment) => comment.id)).toEqual(
      makeComments('p1', 45).map((comment) => comment.id),
    );
    const urls = fetchedUrls(fetchMock);
    expect(urls.map((url) => url.searchParams.get('fetchAfter'))).toEqual([
      null,
      'p1-comment-20',
      'p1-comment-40',
    ]);
    expect(urls.every((url) => url.searchParams.get('blogPost') === 'p1')).toBe(true);
  });

  it('keeps all of a thread just under the cap', async () => {
    const fetchMock = serve(MAX_COMMENTS_PER_POST - 1);

    expect(await fetchAllComments(TOKEN, 'p1')).toHaveLength(199);
    expect(fetchMock).toHaveBeenCalledTimes(10);
  });

  it('keeps a thread exactly at the cap, without asking for another page', async () => {
    const fetchMock = serve(MAX_COMMENTS_PER_POST);

    const comments = await fetchAllComments(TOKEN, 'p1');

    expect(comments).toHaveLength(200);
    expect(comments.at(-1)?.id).toBe('p1-comment-200');
    expect(fetchMock).toHaveBeenCalledTimes(10);
  });

  it('cuts a longer thread off at the cap', async () => {
    const fetchMock = serve(MAX_COMMENTS_PER_POST + 1);

    const comments = await fetchAllComments(TOKEN, 'p1');

    expect(comments).toHaveLength(200);
    expect(comments.at(-1)?.id).toBe('p1-comment-200');
    expect(fetchMock).toHaveBeenCalledTimes(10);
  });

  it('caps at 200', () => {
    expect(MAX_COMMENTS_PER_POST).toBe(200);
  });

  it('rejects when a page fails', async () => {
    mockFetch(() => ({ status: 500, text: 'boom' }));

    await expect(fetchAllComments(TOKEN, 'p1')).rejects.toThrow(
      'Failed to fetch comments: 500 - boom',
    );
  });
});
