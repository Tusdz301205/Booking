import React, { useMemo } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { colors, radius, space, tones, type, fw } from '../theme';
import { AppButton, IconButton } from '../ui';

const WEEKDAY_LABELS = ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'];

// Civil HCMC calendar dates are encoded at UTC midnight; device timezone and
// DST do not change a grid cell. setUTCFullYear also preserves years1..99.
export function calendarDate(year: number, month: number, day: number): Date {
  const value = new Date(0); value.setUTCFullYear(year, month, day); value.setUTCHours(0, 0, 0, 0); return value;
}

export function dateKey(date: Date): string {
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, '0');
  const d = String(date.getUTCDate()).padStart(2, '0');
  return `${String(y).padStart(4, '0')}-${m}-${d}`;
}

function isSameDay(a: Date, b: Date): boolean {
  return a.getUTCFullYear() === b.getUTCFullYear() && a.getUTCMonth() === b.getUTCMonth() && a.getUTCDate() === b.getUTCDate();
}

export interface DayMark {
  hasUpcoming: boolean;
  hasCompleted: boolean;
  hasCancelled: boolean;
}

interface Props {
  visibleMonth: Date;
  onChangeMonth: (date: Date) => void;
  selectedDateKey: string;
  onSelectDate: (key: string) => void;
  marks: Record<string, DayMark>;
  marksKnown?: boolean;
}

const DOTS = { upcoming: tones.info.fg, completed: tones.success.fg, cancelled: tones.neutral.fg };

export default function AppointmentCalendar({ visibleMonth, onChangeMonth, selectedDateKey, onSelectDate, marks, marksKnown = false }: Props) {
  const today = new Date(Date.now() + 7 * 3600000);

  const weeks = useMemo(() => {
    const year = visibleMonth.getUTCFullYear();
    const month = visibleMonth.getUTCMonth();
    const firstWeekday = (calendarDate(year, month, 1).getUTCDay() + 6) % 7;
    const gridStart = calendarDate(year, month, 1 - firstWeekday);
    const cells: Date[] = [];
    for (let i = 0; i < 42; i++) {
      const d = new Date(gridStart);
      d.setUTCDate(gridStart.getUTCDate() + i);
      cells.push(d);
    }
    const rows: Date[][] = [];
    for (let i = 0; i < cells.length; i += 7) rows.push(cells.slice(i, i + 7));
    return rows;
  }, [visibleMonth]);

  const goPrevMonth = () => onChangeMonth(calendarDate(visibleMonth.getUTCFullYear(), visibleMonth.getUTCMonth() - 1, 1));
  const goNextMonth = () => onChangeMonth(calendarDate(visibleMonth.getUTCFullYear(), visibleMonth.getUTCMonth() + 1, 1));
  const goToday = () => { const fresh = new Date(Date.now() + 7 * 3600000); onChangeMonth(calendarDate(fresh.getUTCFullYear(), fresh.getUTCMonth(), 1)); onSelectDate(dateKey(fresh)); };

  return (
    <View style={styles.container}>
      <View style={styles.monthHeader}>
        <IconButton icon="chevron-back" label="Tháng trước" onPress={goPrevMonth} />
        <Text accessibilityRole="header" style={styles.monthLabel}>Tháng {visibleMonth.getUTCMonth() + 1}/{visibleMonth.getUTCFullYear()}</Text>
        <IconButton icon="chevron-forward" label="Tháng sau" onPress={goNextMonth} />
      </View>

      <View style={styles.weekdayRow}>
        {WEEKDAY_LABELS.map((label) => <Text key={label} style={styles.weekdayLabel}>{label}</Text>)}
      </View>

      {weeks.map((week, weekIndex) => (
        <View key={weekIndex} style={styles.weekRow}>
          {week.map((day) => {
            const key = dateKey(day);
            const isCurrentMonth = day.getUTCMonth() === visibleMonth.getUTCMonth();
            const isSelected = key === selectedDateKey;
            const isToday = isSameDay(day, today);
            const mark = marksKnown ? marks[key] : undefined;
            const markLabel = !marksKnown ? 'chưa tải dữ liệu lịch' : mark ? [mark.hasUpcoming && 'có lịch sắp tới', mark.hasCompleted && 'có lịch sử lịch hẹn', mark.hasCancelled && 'có lịch đã hủy'].filter(Boolean).join(', ') : 'không có lịch';
            return (
              <Pressable
                key={key}
                accessibilityRole="button"
                accessibilityLabel={`${day.getUTCDate()}/${day.getUTCMonth() + 1}${isToday ? ', hôm nay' : ''}, ${markLabel}`}
                accessibilityState={{ selected: isSelected }}
                style={styles.dayCell}
                onPress={() => onSelectDate(key)}
              >
                <View style={[styles.dayCircle, isSelected && styles.dayCircleSelected, !isSelected && isToday && styles.dayCircleToday]}>
                  <Text style={[styles.dayText, !isCurrentMonth && styles.dayTextMuted, isSelected && styles.dayTextSelected, !isSelected && isToday && styles.dayTextToday]}>{day.getUTCDate()}</Text>
                </View>
                <View style={styles.dotsRow}>
                  {mark?.hasUpcoming ? <View style={[styles.dot, { backgroundColor: DOTS.upcoming }]} /> : null}
                  {mark?.hasCompleted ? <View style={[styles.dot, { backgroundColor: DOTS.completed }]} /> : null}
                  {mark?.hasCancelled ? <View style={[styles.dot, { backgroundColor: DOTS.cancelled }]} /> : null}
                </View>
              </Pressable>
            );
          })}
        </View>
      ))}

      <View style={styles.footer}>
        <View style={styles.legend}>
          <Legend color={DOTS.upcoming} label="Sắp tới" />
          <Legend color={DOTS.completed} label="Lịch sử" />
          <Legend color={DOTS.cancelled} label="Đã hủy" />
        </View>
        <AppButton compact variant="ghost" label="Hôm nay" onPress={goToday} />
      </View>
    </View>
  );
}

function Legend({ color, label }: { color: string; label: string }) {
  return <View style={styles.legendItem}><View style={[styles.dot, { backgroundColor: color }]} /><Text style={styles.legendText}>{label}</Text></View>;
}

const styles = StyleSheet.create({
  container: { backgroundColor: colors.surface, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.border, padding: space.sm },
  monthHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: space.xs },
  monthLabel: { ...type.h3, flex: 1, textAlign: 'center' },
  weekdayRow: { flexDirection: 'row', marginBottom: space.xs },
  weekdayLabel: { flex: 1, textAlign: 'center', ...type.caption, ...fw.semibold },
  weekRow: { flexDirection: 'row' },
  dayCell: { flex: 1, minHeight: 50, alignItems: 'center', justifyContent: 'center', paddingVertical: 2 },
  dayCircle: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  dayCircleSelected: { backgroundColor: colors.primary },
  dayCircleToday: { borderWidth: 1.5, borderColor: colors.primary },
  dayText: { ...type.secondaryStrong, color: colors.heading, fontVariant: ['tabular-nums'] },
  dayTextMuted: { color: colors.disabledText, ...fw.regular },
  dayTextSelected: { color: colors.onPrimary },
  dayTextToday: { color: colors.primary },
  dotsRow: { flexDirection: 'row', gap: 3, height: 6, marginTop: 2 },
  dot: { width: 6, height: 6, borderRadius: 3 },
  footer: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: space.sm, paddingHorizontal: space.sm, paddingTop: space.xs },
  legend: { flexDirection: 'row', flexWrap: 'wrap', gap: space.md },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: space.xs },
  legendText: { ...type.caption },
});
