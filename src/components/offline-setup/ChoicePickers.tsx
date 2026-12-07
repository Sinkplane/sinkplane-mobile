import type { ReactElement } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { useThemeColor } from '@/shared';
import { RANGE_OPTIONS, type LibraryRange } from '@/utils/offline/library-ranges';
import type { OfflineLevel } from '@/utils/offline/offline-preferences';

interface LevelOption {
  readonly level: OfflineLevel;
  readonly title: string;
  readonly detail: string;
}

const LEVEL_OPTIONS: readonly LevelOption[] = [
  {
    level: 'none',
    title: 'No offline support',
    detail: 'Videos load from Floatplane each time. Downloaded videos still play offline.',
  },
  {
    level: 'metadata',
    title: 'Video list and details',
    detail:
      'Keep every video’s title, description, tags and captions on this device to browse and search them offline.',
  },
  {
    level: 'comments',
    title: 'Videos, comments and reactions',
    detail:
      'Everything above, plus each video’s comments (up to 200) and their likes and dislikes.',
  },
];

function LevelCard({
  option,
  selected,
  onSelect,
}: Readonly<{ option: LevelOption; selected: boolean; onSelect: () => void }>): ReactElement {
  const textColor = useThemeColor({}, 'text');
  const mutedColor = useThemeColor({}, 'icon');
  const linkColor = useThemeColor({}, 'link');
  return (
    <Pressable
      testID={`offline-level-${option.level}`}
      onPress={onSelect}
      accessibilityRole="radio"
      accessibilityState={{ checked: selected }}
      style={[styles.card, { borderColor: selected ? linkColor : `${mutedColor}44` }]}
    >
      <Text style={[styles.cardTitle, { color: textColor }]}>{option.title}</Text>
      <Text style={[styles.cardDetail, { color: mutedColor }]}>{option.detail}</Text>
    </Pressable>
  );
}

/** The three offline support levels, as radio cards. */
export function LevelPicker({
  level,
  onChange,
}: Readonly<{ level: OfflineLevel; onChange: (level: OfflineLevel) => void }>): ReactElement {
  return (
    <View accessibilityRole="radiogroup" style={styles.cards}>
      {LEVEL_OPTIONS.map((option) => (
        <LevelCard
          key={option.level}
          option={option}
          selected={option.level === level}
          onSelect={() => {
            onChange(option.level);
          }}
        />
      ))}
    </View>
  );
}

/** How far back to keep: preset ages up to each creator's entire collection. */
export function RangePicker({
  range,
  onChange,
}: Readonly<{ range: LibraryRange; onChange: (range: LibraryRange) => void }>): ReactElement {
  const textColor = useThemeColor({}, 'text');
  const mutedColor = useThemeColor({}, 'icon');
  const backgroundColor = useThemeColor({}, 'background');
  return (
    <View accessibilityRole="radiogroup" style={styles.chips}>
      {RANGE_OPTIONS.map((option) => {
        const selected = option.range === range;
        return (
          <Pressable
            key={option.range}
            testID={`offline-range-${option.range}`}
            onPress={() => {
              onChange(option.range);
            }}
            accessibilityRole="radio"
            accessibilityState={{ checked: selected }}
            style={[
              styles.chip,
              { borderColor: `${mutedColor}66` },
              selected && { backgroundColor: textColor, borderColor: textColor },
            ]}
          >
            <Text style={{ color: selected ? backgroundColor : textColor }}>{option.label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  cards: {
    gap: 12,
  },
  card: {
    borderWidth: 2,
    borderRadius: 12,
    padding: 16,
    gap: 4,
  },
  cardTitle: {
    fontSize: 16,
    fontWeight: '600',
  },
  cardDetail: {
    fontSize: 14,
    lineHeight: 20,
  },
  chips: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  chip: {
    borderWidth: 1,
    borderRadius: 16,
    paddingHorizontal: 14,
    paddingVertical: 8,
  },
});
