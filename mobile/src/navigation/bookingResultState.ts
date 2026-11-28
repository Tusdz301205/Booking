import type { NavigationState, TabNavigationState } from '@react-navigation/native';
import type { SearchTabParamList } from './customerTypes';

// Close only this completed form and focus its result in one navigation action.
export function bookingResultState(tabs: TabNavigationState<SearchTabParamList>, source: NavigationState, sourceRouteKey: string, result: { id: string; recurring: boolean }): TabNavigationState<SearchTabParamList> | undefined {
  const from = tabs.routes.findIndex(route => route.name === 'DiaDiem'), to = tabs.routes.findIndex(route => route.name === 'LichHen');
  if (tabs.type !== 'tab' || source.type !== 'stack' || from < 0 || to < 0 || tabs.index !== from || source.routes[source.index]?.key !== sourceRouteKey || source.routes[source.index]?.name !== 'Booking') return undefined;
  const remaining = source.routes.filter(route => route.key !== sourceRouteKey);
  // Keep earlier appointment/request screens, including any unresolved operation.
  // All screens in HoatDongStack are leaves; retain their keys and parameters.
  const historyRoutes = tabs.routes[to].state?.routes.map(({ state: _child, ...route }) => route) ?? [];
  const destinationRoutes = [
    ...historyRoutes,
    ...(historyRoutes.at(-1)?.name === 'HoatDongMain' ? [] : [{ name: 'HoatDongMain' }]),
    { name: result.recurring ? 'RecurringPlanDetail' : 'AppointmentDetail', params: { id: result.id } },
  ];
  return {
    ...tabs, index: to,
    history: [...tabs.history.filter(entry => entry.type !== 'route' || entry.key !== tabs.routes[to].key), { type: 'route', key: tabs.routes[to].key }],
    routes: tabs.routes.map((route, index) => index === from ? { ...route, state: {
      ...source, index: Math.max(0, Math.min(source.index, remaining.length - 1)),
      routes: remaining.length ? remaining : [{ key: source.key + '-home', name: 'HomeMain' }],
    } } : index === to ? { ...route, params: undefined, state: {
      stale: true as const, index: destinationRoutes.length - 1, routes: destinationRoutes,
    } } : route),
  };
}
