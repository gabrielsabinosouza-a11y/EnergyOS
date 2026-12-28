export interface NavigationItem {
  id: string;
  label: string;
  shortLabel: string;
  icon: 'dashboard' | 'planner' | 'rooms' | 'friends' | 'profile';
  mobileRoute: string;
}

export const navigationItems: NavigationItem[] = [
  {
    id: 'overview',
    label: 'Hoje',
    shortLabel: 'Hoje',
    icon: 'dashboard',
    mobileRoute: '/(tabs)',
  },
  {
    id: 'planner',
    label: 'Planejar',
    shortLabel: 'Planejar',
    icon: 'planner',
    mobileRoute: '/(tabs)/planner',
  },
  {
    id: 'focusRooms',
    label: 'Foco',
    shortLabel: 'Foco',
    icon: 'rooms',
    mobileRoute: '/(tabs)/focus',
  },
  {
    id: 'friends',
    label: 'Social',
    shortLabel: 'Social',
    icon: 'friends',
    mobileRoute: '/(tabs)/social',
  },
  {
    id: 'profile',
    label: 'Perfil',
    shortLabel: 'Perfil',
    icon: 'profile',
    mobileRoute: '/(tabs)/profile',
  },
];
