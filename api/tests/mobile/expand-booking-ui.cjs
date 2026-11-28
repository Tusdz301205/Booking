// Expand only the pure shared controls; screen hooks remain owned by their harness.
exports.expand = function expand(node) {
  if (!node || typeof node !== 'object') return node;
  if (Array.isArray(node)) return node.map(expand);
  if (typeof node.type === 'function' && ['BookingPagination', 'AppointmentTools'].includes(node.type.name)) return expand(node.type(node.props));
  const props = { ...node.props };
  for (const key of ['children', 'right', 'refreshControl', 'footer']) if (props[key]) props[key] = expand(props[key]);
  return { ...node, props };
};
