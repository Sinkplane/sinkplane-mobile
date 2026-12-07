import { authenticatedFetch, type VideoPost } from '@/shared';
import { htmlToText } from '@/utils/format-video';
import {
  fetchComments,
  nextCommentsCursor,
  type CommentsCursor,
  type PostComment,
} from '@/utils/post-comments-api';

/** Comments kept per post: enough to read offline without paging a huge thread request by request. */
export const MAX_COMMENTS_PER_POST = 200;

async function fetchOk(url: string, token: string): Promise<Response> {
  const response = await authenticatedFetch(url, token);
  if (!response.ok) {
    throw new Error(`${url} answered ${String(response.status)}`);
  }
  return response;
}

/** A post's details (`/api/v3/content/post`): attachments with their caption tracks, reactions. */
export async function fetchPostDetail(token: string, postId: string): Promise<VideoPost> {
  const response = await fetchOk(`/api/v3/content/post?id=${encodeURIComponent(postId)}`, token);
  return (await response.json()) as VideoPost;
}

type TextTrack = VideoPost['videoAttachments'][number]['textTracks'][number];

const isCaptionTrack = (track: TextTrack): boolean =>
  !track.processing && (track.kind === 'captions' || track.kind === 'subtitles');

/** The post as the API may send it: attachments and their tracks can be missing. */
interface LoosePost {
  readonly videoAttachments?:
    readonly { readonly textTracks?: readonly TextTrack[] | null }[] | null;
}

/** The caption track to index: English when there is one, else the first. */
function captionTrack(post: LoosePost): TextTrack | undefined {
  const tracks = (post.videoAttachments ?? [])
    .flatMap((attachment) => attachment.textTracks ?? [])
    .filter(isCaptionTrack);
  return tracks.find((track) => track.language.startsWith('en')) ?? tracks[0];
}

/** Blocks that hold no spoken text: comments, styles and regions. */
const NON_CUE_BLOCK = /^(NOTE|STYLE|REGION)\b/;

/** A cue's text: the lines after its timing line (an optional id line comes before it). */
function cueText(block: readonly string[]): string {
  const timing = block.findIndex((line) => line.includes('-->'));
  return timing === -1 || NON_CUE_BLOCK.test(block[0] ?? '')
    ? ''
    : block.slice(timing + 1).join(' ');
}

/** The file's blocks (separated by blank lines), each as its trimmed lines. */
function vttBlocks(vtt: string): string[][] {
  const blocks: string[][] = [[]];
  for (const line of vtt.split(/\r?\n/).map((raw) => raw.trim())) {
    if (line === '') {
      blocks.push([]);
    } else {
      blocks.at(-1)?.push(line);
    }
  }
  return blocks;
}

/** The spoken text of a WebVTT file: cue text only, without timings, ids, notes or markup. */
function vttToText(vtt: string): string {
  return vttBlocks(vtt)
    .map(cueText)
    .filter((text) => text !== '')
    .map((text) => htmlToText(text).replace(/\s+/g, ' '))
    .join(' ')
    .trim();
}

/** The post's caption text: '' when it has none, undefined when it couldn't be fetched. */
export async function fetchCaptionText(
  token: string,
  post: VideoPost,
): Promise<string | undefined> {
  const track = captionTrack(post);
  if (track === undefined) {
    return '';
  }
  try {
    const response = await fetchOk(track.src, token);
    return vttToText(await response.text());
  } catch {
    // Captions only add search text: the details are still saved, and the captions retried later.
    return undefined;
  }
}

/** A post's top-level comments, page by page, up to MAX_COMMENTS_PER_POST. */
export async function fetchAllComments(token: string, postId: string): Promise<PostComment[]> {
  const comments: PostComment[] = [];
  let cursor: CommentsCursor;
  do {
    const page = await fetchComments(token, postId, cursor);
    comments.push(...page);
    cursor = nextCommentsCursor(page);
  } while (cursor !== undefined && comments.length < MAX_COMMENTS_PER_POST);
  return comments.slice(0, MAX_COMMENTS_PER_POST);
}
