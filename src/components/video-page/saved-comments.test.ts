import { commentsToShow, showsSavedComments } from '@/components/video-page/use-video-page-data';
import type { PostComment } from '@/hooks/use-post-comments';
import { makeComments } from '@test/fixtures';

const comments = (n: number): PostComment[] => makeComments('p1', n);

describe('commentsToShow', () => {
  const base = { loadedComments: undefined, savedComments: undefined };

  it('lists the loaded comments when they are longer than the saved ones', () => {
    const loaded = comments(3);
    const data = { ...base, loadedComments: loaded, savedComments: comments(2) };
    expect(commentsToShow(data as never)).toBe(loaded);
  });

  it('lists the loaded comments when they are as many as the saved ones', () => {
    const loaded = comments(2);
    const data = { ...base, loadedComments: loaded, savedComments: comments(2) };
    expect(commentsToShow(data as never)).toBe(loaded);
  });

  it('lists the loaded comments when nothing is saved', () => {
    const loaded = comments(1);
    expect(commentsToShow({ ...base, loadedComments: loaded } as never)).toBe(loaded);
  });

  it('lists the saved comments when the saved thread is longer than the loaded one', () => {
    const saved = comments(3);
    const data = { ...base, loadedComments: comments(2), savedComments: saved };
    expect(commentsToShow(data as never)).toBe(saved);
  });

  it('else the saved ones', () => {
    const saved = comments(2);
    expect(commentsToShow({ ...base, savedComments: saved } as never)).toBe(saved);
  });

  it('else none', () => {
    expect(commentsToShow(base as never)).toEqual([]);
  });

  it('an empty loaded list loses to non-empty saved comments', () => {
    const saved = comments(2);
    expect(commentsToShow({ ...base, loadedComments: [], savedComments: saved } as never)).toBe(
      saved,
    );
  });

  it('an empty loaded list wins over empty saved comments', () => {
    const loaded: PostComment[] = [];
    expect(commentsToShow({ ...base, loadedComments: loaded, savedComments: [] } as never)).toBe(
      loaded,
    );
  });
});

describe('showsSavedComments', () => {
  const base = { loadedComments: undefined, savedComments: undefined };

  it.each([
    ['nothing is saved', { ...base, loadedComments: comments(1) }, false],
    ['nothing is saved or loaded', base, false],
    ['none loaded', { ...base, savedComments: comments(1) }, true],
    ['none loaded and an empty saved list', { ...base, savedComments: [] }, true],
    [
      'the saved thread is longer',
      { loadedComments: comments(1), savedComments: comments(2) },
      true,
    ],
    [
      'an empty loaded list and saved comments',
      { loadedComments: [], savedComments: comments(1) },
      true,
    ],
    ['the lengths are equal', { loadedComments: comments(2), savedComments: comments(2) }, false],
    ['both lists are empty', { loadedComments: [], savedComments: [] }, false],
    [
      'the loaded thread is longer',
      { loadedComments: comments(3), savedComments: comments(2) },
      false,
    ],
  ])('when %s: %s', (_name, data, expected) => {
    expect(showsSavedComments(data as never)).toBe(expected);
  });
});
