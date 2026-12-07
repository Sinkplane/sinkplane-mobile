import { authenticatedFetch } from '@/shared';

/** A comment as returned by `GET /api/v3/comment` (only the fields this app renders). */
export interface PostComment {
  id: string;
  blogPost: string;
  user: {
    id: string;
    username: string;
    profileImage?: { path: string } | null;
  };
  text: string;
  postDate: string;
  editDate?: string | null;
  likes: number;
  dislikes: number;
  totalReplies?: number;
  /** The signed-in user's reaction: `['like']`, `['dislike']`, or empty / null for none. */
  userInteraction?: readonly ('like' | 'dislike')[] | null;
}

export const COMMENTS_PAGE_SIZE = 20;

/** The cursor of the next page: the id of the last comment loaded (none for the first page). */
export type CommentsCursor = string | undefined;

/** One page of a post's top-level comments, after the comment `fetchAfter` (from the start if none). */
export async function fetchComments(
  token: string,
  postId: string,
  fetchAfter: CommentsCursor,
): Promise<PostComment[]> {
  const params = new URLSearchParams({ blogPost: postId, limit: COMMENTS_PAGE_SIZE.toString() });
  if (fetchAfter !== undefined && fetchAfter !== '') {
    params.append('fetchAfter', fetchAfter);
  }

  const response = await authenticatedFetch(`/api/v3/comment?${params.toString()}`, token);
  if (!response.ok) {
    const errorText = await response.text();
    throw new Error(`Failed to fetch comments: ${String(response.status)} - ${errorText}`);
  }
  return (await response.json()) as PostComment[];
}

/** The cursor after `page`: none when it came back short (that was the last page). */
export const nextCommentsCursor = (page: readonly PostComment[]): CommentsCursor =>
  page.length < COMMENTS_PAGE_SIZE ? undefined : page.at(-1)?.id;
