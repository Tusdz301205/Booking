const { setup } = require('./price-preview-hook-harness.cjs');
exports.setup = () => {
  const s = setup({ entry: 'src/components/PricePreview.tsx' }), props = { input: s.f.input, proof: {}, enabled: true };
  const all = (tree, type, predicate = () => true) => { const found = []; function walk(node) { if (!node || typeof node !== 'object') return; if (Array.isArray(node)) return node.forEach(walk); if ((node.type === type || typeof node.type === 'function' && node.type.name === type) && predicate(node.props)) found.push(node); walk(node.props?.children); } walk(tree); return found; };
  const render = () => s.h.render(props), frame = () => { const tree = render(); s.h.flush(); return tree; };
  return { ...s, props, render, frame, all, find: (tree, type, predicate) => all(tree, type, predicate)[0],
    text: tree => all(tree, 'Text').map(node => { const flat = value => Array.isArray(value) ? value.map(flat).join('') : typeof value === 'string' || typeof value === 'number' ? String(value) : ''; return flat(node.props.children); }).join(' '),
  };
};
exports.settle = async () => { for (let n = 0; n < 12; n++) await Promise.resolve(); await new Promise(resolve => setImmediate(resolve)); };
