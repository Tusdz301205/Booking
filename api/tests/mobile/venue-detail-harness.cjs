const { setup } = require('./venue-extras-fixture.cjs');
exports.setup = async (options = {}) => {
  let focused = true, backs = 0; const navigations = [], pushes = [], links = [], alerts = [];
  const f = await setup({ ...options, entry: 'src/screens/VenueDetailScreen.tsx', mocks: {
    'react-native': { Text: 'Text', View: 'View', ScrollView: 'ScrollView', Image: 'Image', Pressable: 'Pressable', StyleSheet: { create: value => value }, useWindowDimensions: () => ({ height: 800 }), Alert: { alert: (...args) => alerts.push(args) }, Linking: { openURL: url => { links.push(url); return options.openURL ? options.openURL(url) : Promise.resolve(); } } },
    'react-native-safe-area-context': { SafeAreaView: 'SafeAreaView', useSafeAreaInsets: () => ({ top: 24, bottom: 20 }) },
    '@react-navigation/native': { useIsFocused: () => focused },
    '@expo/vector-icons': { Ionicons: 'Ionicons' }, 'expo-linear-gradient': { LinearGradient: 'LinearGradient' },
    '../ui': Object.fromEntries(['AppButton', 'Avatar', 'EmptyState', 'LoadingState', 'Notice', 'IconButton', 'Segmented', 'StatusBarShade', 'ArtCover', 'FamilyTag'].map(key => [key, key])),
    '../components/DiscoveryReviews': { __esModule: true, default: 'DiscoveryReviews' },
    '../components/FavoriteButton': { __esModule: true, default: 'FavoriteButton' },
    '../components/home/BannerCarousel': { __esModule: true, default: 'BannerCarousel' },
    '../components/home/ComboCard': { __esModule: true, default: 'ComboCard' },
    '../components/VenueMap': { __esModule: true, default: 'VenueMap' },
  } });
  const props = { route: { key: 'TEST ONLY VenueDetail', name: 'VenueDetail', params: { venueId: f.primary.branch.id } }, navigation: { navigate: (...args) => navigations.push(args), push: (...args) => pushes.push(args), goBack: () => { backs++; } } }, render = f.h.render;
  f.h.render = () => render(props);
  const all = (tree, type, predicate = () => true) => { const found = []; function walk(node) { if (!node || typeof node !== 'object') return; if (Array.isArray(node)) return node.forEach(walk); if (node.type === type && predicate(node.props)) found.push(node); walk(node.props?.children); if (typeof node.type === 'function' && ['DetailPageStatus', 'InfoRow', 'QuickAction'].includes(node.type.name)) walk(node.type(node.props)); } walk(tree); return found; };
  return Object.assign(f, { props, navigations, pushes, links, alerts, setFocused: value => { focused = value; }, getBacks: () => backs, all, find: (tree, type, predicate) => all(tree, type, predicate)[0],
    text: tree => all(tree, 'Text').map(node => { const content = value => Array.isArray(value) ? value.map(content).join('') : typeof value === 'string' || typeof value === 'number' ? String(value) : ''; return content(node.props.children); }).join(' '),
  });
};
exports.paint = async f => { let tree; for (let n = 0; n < 5; n++) { tree = f.h.render(); f.h.flush(); for (let i = 0; i < 4; i++) await new Promise(resolve => setImmediate(resolve)); } tree = f.h.render(); f.h.flush(); return tree; };
