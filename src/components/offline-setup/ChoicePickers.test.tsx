import { fireEvent, render, screen } from '@testing-library/react-native';

import { LevelPicker, RangePicker } from '@/components/offline-setup/ChoicePickers';

describe('LevelPicker', () => {
  it('lists the three levels with what each keeps', async () => {
    await render(<LevelPicker level="none" onChange={jest.fn()} />);
    expect(screen.getByTestId('offline-level-none')).toHaveTextContent(
      'No offline supportVideos load from Floatplane each time. Downloaded videos still play offline.',
      { exact: true },
    );
    expect(screen.getByTestId('offline-level-metadata')).toHaveTextContent(
      'Video list and detailsKeep every video’s title, description, tags and captions on this device to browse and search them offline.',
      { exact: true },
    );
    expect(screen.getByTestId('offline-level-comments')).toHaveTextContent(
      'Videos, comments and reactionsEverything above, plus each video’s comments (up to 200) and their likes and dislikes.',
      { exact: true },
    );
  });

  it.each(['none', 'metadata', 'comments'] as const)('marks only %s as selected', async (level) => {
    await render(<LevelPicker level={level} onChange={jest.fn()} />);
    for (const other of ['none', 'metadata', 'comments']) {
      expect(screen.getByTestId(`offline-level-${other}`).props['accessibilityState']).toEqual({
        checked: other === level,
      });
    }
  });

  it('reports the level pressed', async () => {
    const onChange = jest.fn();
    await render(<LevelPicker level="none" onChange={onChange} />);
    await fireEvent.press(screen.getByTestId('offline-level-comments'));
    expect(onChange).toHaveBeenLastCalledWith('comments');
    await fireEvent.press(screen.getByTestId('offline-level-metadata'));
    expect(onChange).toHaveBeenLastCalledWith('metadata');
    await fireEvent.press(screen.getByTestId('offline-level-none'));
    expect(onChange).toHaveBeenLastCalledWith('none');
  });
});

describe('RangePicker', () => {
  const RANGES = [
    ['1m', 'Last month'],
    ['6m', '6 months'],
    ['1y', '1 year'],
    ['3y', '3 years'],
    ['all', 'Everything'],
  ] as const;

  it('offers every range, oldest option last', async () => {
    await render(<RangePicker range="6m" onChange={jest.fn()} />);
    for (const [range, label] of RANGES) {
      expect(screen.getByTestId(`offline-range-${range}`)).toHaveTextContent(label, {
        exact: true,
      });
    }
  });

  it.each(RANGES)('marks only %s as selected', async (selected) => {
    await render(<RangePicker range={selected} onChange={jest.fn()} />);
    for (const [range] of RANGES) {
      expect(screen.getByTestId(`offline-range-${range}`).props['accessibilityState']).toEqual({
        checked: range === selected,
      });
    }
  });

  it('reports the range pressed', async () => {
    const onChange = jest.fn();
    await render(<RangePicker range="6m" onChange={onChange} />);
    for (const [range] of RANGES) {
      await fireEvent.press(screen.getByTestId(`offline-range-${range}`));
      expect(onChange).toHaveBeenLastCalledWith(range);
    }
    expect(onChange).toHaveBeenCalledTimes(RANGES.length);
  });
});
