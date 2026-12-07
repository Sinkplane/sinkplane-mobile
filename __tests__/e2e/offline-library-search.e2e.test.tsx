/**
 * E2E: searching the library — on the device (titles, descriptions, tags, channel and creator
 * names, captions), offline too, and never asking Floatplane to search.
 */
import { techCreator, techMainChannel } from '@test/fixtures';

import {
  addOldPosts,
  alphabetical,
  ALL_POSTS,
  goOffline,
  launch,
  libraryRows,
  listIds as listedIds,
  untilLibrarySynced,
  untilListed,
} from './helpers/offline-flows';
import { loadRuntime, type Runtime } from './helpers/runtime';

let rt: Runtime;

beforeEach(() => {
  rt = loadRuntime();
});

const listIds = () => listedIds(rt);
const OLD_IDS = ['old-3-months', 'old-8-months', 'old-2-years', 'old-5-years'];
const GAMING_IDS = Array.from(
  { length: 13 },
  (_, i) => `ch-gaming-main-${String(i + 1).padStart(2, '0')}`,
);
const VTT = 'WEBVTT\n\n1\n00:00:01.000 --> 00:00:03.000\nThe zeppelin rises <b>slowly</b>\n';

/** Tech Main's posts with something to find: a description word, a tag, and spoken captions. */
function addSearchablePosts(): void {
  addOldPosts(rt);
  const videos = rt.api.channelVideos(techMainChannel.id).map((video) => {
    switch (video.id) {
      case 'ch-tech-main-03':
        return { ...video, text: '<p>A <b>zephyr</b> blows</p>' };
      case 'ch-tech-main-05':
        return { ...video, tags: ['quantum', 'physics'] };
      default:
        return video;
    }
  });
  rt.api.setChannelVideos(techCreator.id, techMainChannel.id, videos);
  rt.api.setCaptions('ch-tech-main-07', VTT);
}

async function openSearchableLibrary(): Promise<void> {
  addSearchablePosts();
  await launch(rt, ALL_POSTS);
  await untilLibrarySynced(rt, false);
  await untilListed(rt, 20);
}

async function search(text: string): Promise<void> {
  if (rt.screen.queryByTestId('video-search-input') === null) {
    await rt.fireEvent.press(rt.screen.getByTestId('video-search-toggle'));
  }
  await rt.fireEvent.changeText(rt.screen.getByTestId('video-search-input'), text);
}

/** What the online list asked Floatplane to search for. */
const searchTerms = (): string[] =>
  rt.api.requestsTo('/api/v3/content/creator').map((request) => request.params.get('search') ?? '');

describe('searching the library', () => {
  it.each([
    ['title', 'Archive', OLD_IDS],
    ['every word, as prefixes', 'Arch 5-y', ['old-5-years']],
    ['description text', 'zephyr', ['ch-tech-main-03']],
    ['tag', 'quantum', ['ch-tech-main-05']],
    ['channel and creator name', 'Gaming Channel', GAMING_IDS],
    ['caption word', 'zeppelin', ['ch-tech-main-07']],
    ['caption phrase', 'zeppelin rises slow', ['ch-tech-main-07']],
    ['caption text inside markup', 'slowly', ['ch-tech-main-07']],
    ['no cue timings', '00:00:01', []],
  ])('finds posts by %s', async (_name, query, expected) => {
    await openSearchableLibrary();
    await search(query);
    await rt.until(() => {
      expect(alphabetical(listIds())).toEqual(alphabetical(expected));
    });
  });

  it('says nothing was found for a search that matches nothing', async () => {
    await openSearchableLibrary();
    await search('nonexistentword');
    await rt.until(() => {
      expect(listIds()).toEqual([]);
    });
    expect(rt.screen.getByText('No videos found for “nonexistentword”.')).toBeTruthy();
  });

  it('closing the search brings the whole list back', async () => {
    await openSearchableLibrary();
    await search('zephyr');
    await rt.until(() => {
      expect(listIds()).toEqual(['ch-tech-main-03']);
    });
    await rt.fireEvent.press(rt.screen.getByTestId('video-search-toggle'));
    await untilListed(rt, 20);
  });

  it('never asks Floatplane to search', async () => {
    await openSearchableLibrary();
    await search('zephyr');
    await rt.until(() => {
      expect(listIds()).toEqual(['ch-tech-main-03']);
    });
    await search('Archive');
    await rt.until(() => {
      expect(alphabetical(listIds())).toEqual(alphabetical(OLD_IDS));
    });

    expect(searchTerms().filter((term) => term !== '')).toEqual([]);
  });

  it('works offline', async () => {
    await openSearchableLibrary();
    await goOffline(rt);
    await search('zeppelin');
    await rt.until(() => {
      expect(listIds()).toEqual(['ch-tech-main-07']);
    });
    expect(rt.screen.getByTestId('offline-banner')).toBeTruthy();
  });

  it('without offline support it is still Floatplane’s own search', async () => {
    await launch(rt, { level: 'none', since: null });
    await rt.until(() => {
      expect(listIds().length).toBeGreaterThan(0);
    });
    await search('Video 03');
    await rt.until(() => {
      expect(searchTerms()).toContain('Video 03');
    });
    expect(libraryRows(rt, 'posts')).toBe(0);
  });
});
