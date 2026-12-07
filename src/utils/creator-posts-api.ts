import { authenticatedFetch, type AssDass, type Video } from '@/shared';

/** The settings of a `/api/v3/content/creator` request, other than which creator and where. */
export interface CreatorPostsParams {
  token: string;
  limit: number;
  search: string;
  sort: AssDass;
  channel: string | undefined;
}

/** One page of a creator's posts, starting `fetchAfter` posts in (an offset, not a post id). */
export async function fetchCreatorVideos(
  { token, limit, search, sort, channel }: CreatorPostsParams,
  { id, fetchAfter }: { id: string; fetchAfter: number },
): Promise<Video[]> {
  const queryParams = new URLSearchParams({
    id,
    limit: limit.toString(),
    fetchAfter: fetchAfter.toString(),
    search,
    sort,
    hasVideo: 'false',
    hasAudio: 'false',
    hasPicture: 'false',
    hasText: 'false',
  });
  if (channel !== undefined && channel !== '') {
    queryParams.append('channel', channel);
  }

  const response = await authenticatedFetch(
    `/api/v3/content/creator?${queryParams.toString()}`,
    token,
  );
  if (!response.ok) {
    const errorText = await response.text();
    throw new Error(`Failed to fetch videos: ${String(response.status)} - ${errorText}`);
  }
  return (await response.json()) as Video[];
}
