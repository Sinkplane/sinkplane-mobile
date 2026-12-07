import {
  skipToken,
  useInfiniteQuery,
  type InfiniteData,
  type UseInfiniteQueryResult,
} from '@tanstack/react-query';

import { isNonEmpty } from '@/hooks/is-non-empty';
import {
  COMMENTS_PAGE_SIZE,
  fetchComments,
  nextCommentsCursor,
  type CommentsCursor,
  type PostComment,
} from '@/utils/post-comments-api';

export type { PostComment };
export { COMMENTS_PAGE_SIZE };

export type PostCommentsResult = UseInfiniteQueryResult<
  InfiniteData<PostComment[], CommentsCursor>
>;

/** The react-query key of a post's comment pages (reaction toggles patch this cache). */
export const postCommentsKey = (token: string | null | undefined, postId: string | undefined) =>
  ['post-comments', token, postId] as const;

/** Top-level comments of a post, paged by the id of the last comment loaded (`fetchAfter`). */
export function usePostComments(
  token: string | null | undefined,
  postId: string | undefined,
): PostCommentsResult {
  return useInfiniteQuery({
    queryKey: postCommentsKey(token, postId),
    queryFn:
      isNonEmpty(token) && isNonEmpty(postId)
        ? ({ pageParam }) => fetchComments(token, postId, pageParam)
        : skipToken,
    initialPageParam: undefined as CommentsCursor,
    getNextPageParam: nextCommentsCursor,
  });
}
