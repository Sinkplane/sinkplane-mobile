import type { ReactElement } from 'react';
import { Pressable, Text } from 'react-native';

import { sheetStyles, usePressedRowColor } from '@/components/downloads/DownloadQualitySheet';
import { useThemeColor } from '@/shared';

/** Delete actions, on either theme. */
export const DESTRUCTIVE_COLOR = '#e5484d';

interface SheetRowProps {
  readonly testID: string;
  readonly label: string;
  readonly onPress?: (() => void) | undefined;
  readonly destructive?: boolean;
}

/** One action of a bottom sheet; without `onPress` it is a disabled (informational) row. */
export function SheetRow({
  testID,
  label,
  onPress,
  destructive = false,
}: SheetRowProps): ReactElement {
  const textColor = useThemeColor({}, 'text');
  const mutedColor = useThemeColor({}, 'icon');
  const pressedColor = usePressedRowColor();
  const disabled = onPress === undefined;
  const color = destructive ? DESTRUCTIVE_COLOR : textColor;
  return (
    <Pressable
      testID={testID}
      onPress={onPress}
      disabled={disabled}
      style={({ pressed }) => [sheetStyles.row, pressed && { backgroundColor: pressedColor }]}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled }}
    >
      <Text style={[sheetStyles.rowLabel, { color: disabled ? mutedColor : color }]}>{label}</Text>
    </Pressable>
  );
}
