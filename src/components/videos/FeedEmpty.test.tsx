import { render, screen } from '@testing-library/react-native';

import { FeedEmpty } from '@/components/videos/FeedEmpty';

describe('FeedEmpty', () => {
  it('shows a spinner while loading, even with an error or a search', async () => {
    await render(<FeedEmpty isLoading error={new Error('x')} search="lab" />);
    expect(screen.toJSON()).toMatchObject({ type: 'ActivityIndicator' });
    expect(screen.queryByText(/No videos/)).toBeNull();
    expect(screen.queryByText(/Error/)).toBeNull();
  });

  it('says no videos were found', async () => {
    await render(<FeedEmpty isLoading={false} error={null} search={undefined} />);
    expect(screen.getByText('No videos found.')).toBeTruthy();
    expect(screen.toJSON()).toMatchObject({ type: 'Text' });
  });

  it('names the search that found nothing', async () => {
    await render(<FeedEmpty isLoading={false} error={null} search="lab" />);
    expect(screen.getByText('No videos found for “lab”.')).toBeTruthy();
  });

  it('shows the error ahead of the search', async () => {
    await render(<FeedEmpty isLoading={false} error={new Error('boom')} search="lab" />);
    expect(screen.getByText('Error loading videos: boom')).toBeTruthy();
  });
});
