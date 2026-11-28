const { setup } = require('./detail-pages-fixture.cjs');
exports.setup = async (options = {}) => {
  const kind = options.kind ?? 'service', screen = kind === 'staff' ? 'StaffDetail' : 'ServiceDetail';
  let focused = true, backs = 0; const navigations = [], pushes = [];
  const f = await setup({ ...options, entry: 'src/screens/' + screen + 'Screen.tsx', mocks: {
    'react-native': { Text: 'Text', View: 'View', ScrollView: 'ScrollView', Image: 'Image', Pressable: 'Pressable', StyleSheet: { create: value => value } },
    '@react-navigation/native': { useIsFocused: () => focused },
    '../ui': { AppButton: 'AppButton', Avatar: 'Avatar', EmptyState: 'EmptyState', LoadingState: 'LoadingState', Notice: 'Notice', ScreenHeader: 'ScreenHeader' },
    '../components/DiscoveryReviews': { __esModule: true, default: 'DiscoveryReviews' },
  } });
  const props = { route: { key: 'TEST ONLY ' + screen, name: screen, params: kind === 'staff' ? { staffId: f.rows.staff.id } : { serviceId: f.rows.service.id } }, navigation: { navigate: (...args) => navigations.push(args), push: (...args) => pushes.push(args), goBack: () => { backs++; } } }, render = f.h.render;
  f.h.render = () => render(props);
  const all = (tree, type, predicate = () => true) => { const found = []; function walk(node) { if (!node || typeof node !== 'object') return; if (Array.isArray(node)) return node.forEach(walk); if (node.type === type && predicate(node.props)) found.push(node); walk(node.props?.children); if (typeof node.type === 'function' && node.type.name === 'DetailPageStatus') walk(node.type(node.props)); } walk(tree); return found; };
  return Object.assign(f, { props, navigations, pushes, setFocused: value => { focused = value; }, getBacks: () => backs, all, find: (tree, type, predicate) => all(tree, type, predicate)[0],
    text: tree => all(tree, 'Text').map(node => { const content = value => Array.isArray(value) ? value.map(content).join('') : typeof value === 'string' || typeof value === 'number' ? String(value) : ''; return content(node.props.children); }).join(' '),
  });
};
