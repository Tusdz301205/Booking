/**
 * GlowMe warm editorial tokens, aligned with the Web canvas, ink and borders.
 * Legacy palette keys stay compatible with every existing mobile screen.
 * Booking tones retain their labels/icons and semantic colours.
 */

const palette = {
  berry: '#30291F',
  berryPressed: '#51433E',
  berrySoft: '#F0E5DD',
  berryTint: '#FAF8F5',
  plum: '#463A30',
  plumMid: '#614F3D',
  plumSoft: '#F1E9DF',
  peach: '#845B40',
  peachFill: '#D8BD9B',
  peachSoft: '#F4E8DA',
  lavender: '#6B5783',
  lavenderFill: '#CEC2D9',
  lavenderSoft: '#EEE8F2',
  sage: '#1F6B4A',
  sageFill: '#9BD6BA',
  sageSoft: '#E0F4EA',
  gold: '#7A5200',
  goldFill: '#F6BD4F',
  goldSoft: '#FFF1D1',
  sky: '#1F5C8A',
  skySoft: '#E3F0FB',
  teal: '#17685C',
  tealSoft: '#DDF3EE',
  blush: '#F6F1EB',
  white: '#FFFFFF',
  ink: '#30291F',
  inkBody: '#5F5145',
  inkSecondary: '#776654',
  inkDisabled: '#8C7968',
  line: '#E2D5C8',
  lineStrong: '#B49B84',
  divider: '#EEE6DE',
  muted: '#F1E9DF',
  pressed: '#EEE6DA',
  disabledSurface: '#EAE3DA',
};

export const colors = {
  primary: palette.berry,
  primaryPressed: palette.berryPressed,
  primarySoft: palette.berrySoft,
  primaryTint: palette.berryTint,
  onPrimary: palette.white,
  secondary: palette.plum,
  secondaryMid: palette.plumMid,
  secondarySoft: palette.plumSoft,
  onSecondary: palette.white,
  accent: palette.peach,
  accentFill: palette.peachFill,
  accentSoft: palette.peachSoft,
  lavender: palette.lavender,
  lavenderFill: palette.lavenderFill,
  lavenderSoft: palette.lavenderSoft,
  sage: palette.sage,
  sageFill: palette.sageFill,
  sageSoft: palette.sageSoft,
  gold: palette.gold,
  goldFill: palette.goldFill,
  goldSoft: palette.goldSoft,

  background: palette.blush,
  surface: '#FFFDF9',
  surfaceMuted: palette.muted,
  surfacePressed: palette.pressed,
  border: palette.line,
  borderStrong: palette.lineStrong,
  divider: palette.divider,

  heading: palette.ink,
  body: palette.inkBody,
  secondaryText: palette.inkSecondary,
  disabledText: palette.inkDisabled,
  disabledSurface: palette.disabledSurface,

  success: palette.sage,
  successSoft: palette.sageSoft,
  warning: palette.gold,
  warningSoft: palette.goldSoft,
  error: '#A8261C',
  errorSoft: '#FDE7E5',
  info: palette.sky,
  infoSoft: palette.skySoft,

  overlay: 'rgba(48,41,31,0.52)',
  scrim: 'rgba(48,41,31,0.66)',
  skeleton: palette.disabledSurface,

  white: palette.white,
  black: '#000000',
};

/** Gradient stops (start → end). Used for brand surfaces only, never behind body text below AA. */
export const gradients = {
  brand: ['#30291F', '#514334', '#6A5945'] as const,
  dusk: ['#514334', '#30291F'] as const,
  bloom: ['#30291F', '#526146'] as const,
  sunrise: ['#DDC7A9', '#CCB69A'] as const,
  blush: ['#F4E8DA', '#F0E5DD'] as const,
  lilac: ['#EEE8F2', '#F0E5DD'] as const,
};

export type Tone = 'neutral' | 'brand' | 'info' | 'success' | 'warning' | 'danger' | 'request' | 'arrived';

export const tones: Record<Tone, { fg: string; bg: string; border: string }> = {
  neutral: { fg: '#66584C', bg: '#F1E9DF', border: '#DFD0C1' },
  brand: { fg: '#72513F', bg: palette.berrySoft, border: '#D9C4B2' },
  info: { fg: palette.sky, bg: palette.skySoft, border: '#BCD8F0' },
  success: { fg: palette.sage, bg: palette.sageSoft, border: '#B5E0C9' },
  warning: { fg: palette.gold, bg: palette.goldSoft, border: '#F0D48F' },
  danger: { fg: '#A8261C', bg: '#FDE7E5', border: '#F3BDB8' },
  request: { fg: palette.lavender, bg: palette.lavenderSoft, border: '#D2C7DC' },
  arrived: { fg: palette.teal, bg: palette.tealSoft, border: '#B0E0D6' },
};

/** Booking lifecycle → tone + icon. Colour is never the only signal. */
export const bookingTone: Record<string, { tone: Tone; icon: string }> = {
  PENDING: { tone: 'warning', icon: 'time-outline' },
  CONFIRMED: { tone: 'info', icon: 'checkmark-circle-outline' },
  CHECKED_IN: { tone: 'arrived', icon: 'enter-outline' },
  IN_PROGRESS: { tone: 'brand', icon: 'play-circle-outline' },
  COMPLETED: { tone: 'success', icon: 'checkmark-done-outline' },
  CANCELLED: { tone: 'neutral', icon: 'close-circle-outline' },
  EXPIRED: { tone: 'neutral', icon: 'hourglass-outline' },
  REJECTED: { tone: 'danger', icon: 'alert-circle-outline' },
  NO_SHOW: { tone: 'danger', icon: 'alert-circle-outline' },
};

export type FamilyKey = 'hair' | 'nails' | 'skin' | 'spa' | 'glow' | 'brow';

/** Service families: one fixed tint per kind of care, so colour helps recognition. */
export const families: Record<FamilyKey, { fg: string; soft: string; fill: string; icon: string; stops: readonly [string, string] }> = {
  hair: { fg: '#745E4A', soft: '#EEE6DA', fill: '#CCBCA7', icon: 'cut-outline', stops: ['#DED1BE', '#EFE5D8'] },
  nails: { fg: '#805B4F', soft: '#F2E5DE', fill: '#D6B7A7', icon: 'color-palette-outline', stops: ['#EAD5C5', '#F4E9DC'] },
  skin: { fg: palette.peach, soft: palette.peachSoft, fill: palette.peachFill, icon: 'water-outline', stops: ['#E8D6BC', '#F4EAD9'] },
  spa: { fg: '#58634C', soft: '#E9EEE1', fill: '#BDC8A5', icon: 'leaf-outline', stops: ['#D6DFC7', '#EEF0E6'] },
  glow: { fg: '#75603E', soft: '#F0E7D7', fill: '#D4BD92', icon: 'sparkles-outline', stops: ['#E6D8BD', '#E8D6BC'] },
  brow: { fg: '#6E685B', soft: '#ECE8DF', fill: '#C9C3B1', icon: 'eye-outline', stops: ['#DED9CC', '#EFEBE2'] },
};

/** Deterministic family from a Vietnamese/English category or service name. */
export function familyOf(name?: string | null): FamilyKey {
  const label = (name ?? '').toLocaleLowerCase('vi-VN');
  if (/mi\b|mày|môi|trang điểm|makeup|lash|brow|phun|xăm/.test(label)) return 'brow';
  if (/tóc|gội|hair|barber|râu|uốn|nhuộm|duỗi/.test(label)) return 'hair';
  if (/móng|nail|gel|sơn/.test(label)) return 'nails';
  if (/spa|massage|mát-xa|mát xa|thư giãn|body|xông|dưỡng sinh/.test(label)) return 'spa';
  if (/da\b|da |facial|skin|mụn|trị liệu|chăm sóc mặt|peel/.test(label)) return 'skin';
  return 'glow';
}

export const space = { xxs: 2, xs: 4, sm: 8, md: 12, lg: 16, xl: 20, xxl: 24, xxxl: 32, huge: 40 };

export const radius = { sm: 8, md: 12, lg: 20, xl: 24, sheet: 28, pill: 999 };

export const layout = {
  gutter: 16,
  sectionGap: 28,
  denseSectionGap: 20,
  cardPadding: 16,
  touch: 48,
  buttonMinHeight: 52,
  buttonCompactMinHeight: 48,
  inputMinHeight: 52,
  headerMinHeight: 56,
  tabBarMinHeight: 64,
  iconSm: 16,
  iconMd: 20,
  iconLg: 24,
};

/** Noto Serif regular for display, Be Vietnam Pro for interface text, matching Web.
 * Keep all existing font sizes, line heights and spacing for the mobile layout.
 * Each interface weight uses its own bundled family; do not synthesise bold.
 */
export const fonts = {
  regular: 'BeVietnamPro_400Regular',
  medium: 'BeVietnamPro_500Medium',
  semibold: 'BeVietnamPro_600SemiBold',
  bold: 'BeVietnamPro_700Bold',
  display: 'NotoSerif_400Regular',
};

/** Weight overrides for inline use: `{ ...type.caption, ...fw.semibold }`. */
export const fw = {
  regular: { fontFamily: fonts.regular },
  medium: { fontFamily: fonts.medium },
  semibold: { fontFamily: fonts.semibold },
  bold: { fontFamily: fonts.bold },
  display: { fontFamily: fonts.display },
};

const tabular = ['tabular-nums'] as ('tabular-nums')[];

export const type = {
  display: { fontFamily: fonts.display, fontSize: 30, lineHeight: 38, letterSpacing: -0.2, color: colors.heading },
  h1: { fontFamily: fonts.display, fontSize: 26, lineHeight: 34, letterSpacing: -0.1, color: colors.heading },
  h2: { fontFamily: fonts.display, fontSize: 20, lineHeight: 28, color: colors.heading },
  h3: { fontFamily: fonts.semibold, fontSize: 17, lineHeight: 24, color: colors.heading },
  body: { fontFamily: fonts.regular, fontSize: 16, lineHeight: 24, color: colors.body },
  bodyStrong: { fontFamily: fonts.semibold, fontSize: 16, lineHeight: 24, color: colors.heading },
  secondary: { fontFamily: fonts.regular, fontSize: 14, lineHeight: 21, color: colors.secondaryText },
  secondaryStrong: { fontFamily: fonts.semibold, fontSize: 14, lineHeight: 21, color: colors.body },
  caption: { fontFamily: fonts.medium, fontSize: 12, lineHeight: 17, letterSpacing: 0.1, color: colors.secondaryText },
  overline: { fontFamily: fonts.bold, fontSize: 12, lineHeight: 17, letterSpacing: 0.5, color: colors.secondaryText },
  button: { fontFamily: fonts.medium, fontSize: 16, lineHeight: 22 },
  tab: { fontFamily: fonts.medium, fontSize: 12, lineHeight: 16 },
  numeric: { fontFamily: fonts.bold, fontSize: 26, lineHeight: 34, letterSpacing: -0.2, color: colors.heading, fontVariant: tabular },
  clock: { fontFamily: fonts.bold, fontSize: 16, lineHeight: 22, color: colors.heading, fontVariant: tabular },
  price: { fontFamily: fonts.bold, fontSize: 16, lineHeight: 22, color: colors.heading, fontVariant: tabular },
};

export const elevation = {
  card: { shadowColor: palette.plum, shadowOpacity: 0.05, shadowRadius: 12, shadowOffset: { width: 0, height: 4 }, elevation: 2 },
  raised: { shadowColor: palette.plum, shadowOpacity: 0.10, shadowRadius: 18, shadowOffset: { width: 0, height: -3 }, elevation: 10 },
  float: { shadowColor: palette.plum, shadowOpacity: 0.12, shadowRadius: 20, shadowOffset: { width: 0, height: 8 }, elevation: 6 },
};

export const theme = { colors, gradients, tones, bookingTone, families, familyOf, space, radius, layout, fonts, fw, type, elevation };
export default theme;
