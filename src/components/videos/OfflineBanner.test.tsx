import { Linking } from 'react-native';
import { fireEvent, render, screen } from '@testing-library/react-native';

import { OfflineBanner } from '@/components/videos/OfflineBanner';

afterEach(() => {
  jest.restoreAllMocks();
});

const MESSAGE = 'Here is what you have. To get more, check your connection or ';

describe('OfflineBanner', () => {
  it('shows the message, then the settings link, then the retry', async () => {
    await render(<OfflineBanner message={MESSAGE} retrying={false} onRetry={jest.fn()} />);
    expect(screen.getByTestId('offline-banner')).toHaveTextContent(
      `You're offline${MESSAGE}mobile data settings.Try again`,
      { exact: true },
    );
  });

  it('retries on press', async () => {
    const onRetry = jest.fn();
    await render(<OfflineBanner message={MESSAGE} retrying={false} onRetry={onRetry} />);
    await fireEvent.press(screen.getByTestId('offline-retry'));
    expect(onRetry).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('offline-retry')).toBeEnabled();
  });

  it('is disabled and says so while retrying', async () => {
    const onRetry = jest.fn();
    await render(<OfflineBanner message={MESSAGE} retrying onRetry={onRetry} />);
    expect(screen.getByTestId('offline-retry')).toBeDisabled();
    expect(screen.getByText('Trying again…')).toBeTruthy();
    expect(screen.queryByText('Try again')).toBeNull();
    await fireEvent.press(screen.getByTestId('offline-retry'));
    expect(onRetry).not.toHaveBeenCalled();
  });

  it('opens the system settings from the link', async () => {
    const open = jest.spyOn(Linking, 'openSettings').mockResolvedValue(undefined);
    await render(<OfflineBanner message={MESSAGE} retrying={false} onRetry={jest.fn()} />);
    await fireEvent.press(screen.getByTestId('offline-open-settings'));
    expect(open).toHaveBeenCalledTimes(1);
  });

  it('has no photo status unless given a save state', async () => {
    await render(<OfflineBanner message={MESSAGE} retrying={false} onRetry={jest.fn()} />);
    expect(screen.queryByTestId('save-to-photos-status')).toBeNull();
  });

  it('shows the photo save status under the banner', async () => {
    await render(
      <OfflineBanner message={MESSAGE} retrying={false} onRetry={jest.fn()} saveState="failed" />,
    );
    expect(screen.getByTestId('save-to-photos-status')).toBeTruthy();
  });

  it('shows nothing extra for an idle save state', async () => {
    await render(
      <OfflineBanner message={MESSAGE} retrying={false} onRetry={jest.fn()} saveState="idle" />,
    );
    expect(screen.queryByTestId('save-to-photos-status')).toBeNull();
  });
});
