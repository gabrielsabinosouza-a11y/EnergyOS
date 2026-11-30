export type NavigationItem = {
  id:
    | "overview"
    | "sleep"
    | "planner"
    | "consistency"
    | "focusRooms"
    | "friends"
    | "league"
    | "groups"
    | "store"
    | "garden"
    | "profile"
    | "settings";
  label: string;
  shortLabel: string;
  route: string;
  mobileRoute: string;
  icon:
    | "dashboard"
    | "sono"
    | "planner"
    | "consistency"
    | "rooms"
    | "friends"
    | "league"
    | "groups"
    | "store"
    | "garden"
    | "profile"
    | "settings";
  order: number;
  badge?: "dm" | "group" | "season";
};

export const navigationItems: readonly NavigationItem[] = [
  {
    id: "overview",
    label: "Visão geral",
    shortLabel: "Hoje",
    route: "/dashboard",
    mobileRoute: "/",
    icon: "dashboard",
    order: 1,
  },
  {
    id: "sleep",
    label: "Sono",
    shortLabel: "Sono",
    route: "/sono",
    mobileRoute: "/sono",
    icon: "sono",
    order: 2,
  },
  {
    id: "planner",
    label: "Planejamento",
    shortLabel: "Planejar",
    route: "/planner",
    mobileRoute: "/planner",
    icon: "planner",
    order: 3,
  },
  {
    id: "consistency",
    label: "Consistência",
    shortLabel: "Consist.",
    route: "/dashboard/consistencia",
    mobileRoute: "/more/reports",
    icon: "consistency",
    order: 4,
  },
  {
    id: "focusRooms",
    label: "Salas de foco",
    shortLabel: "Foco",
    route: "/salas-de-foco",
    mobileRoute: "/focus",
    icon: "rooms",
    order: 5,
  },
  {
    id: "friends",
    label: "Amigos",
    shortLabel: "Social",
    route: "/amigos",
    mobileRoute: "/social",
    icon: "friends",
    order: 6,
    badge: "dm",
  },
  {
    id: "league",
    label: "Liga",
    shortLabel: "Liga",
    route: "/liga",
    mobileRoute: "/more/league",
    icon: "league",
    order: 7,
  },
  {
    id: "groups",
    label: "Grupos",
    shortLabel: "Grupos",
    route: "/grupos",
    mobileRoute: "/social",
    icon: "groups",
    order: 8,
    badge: "group",
  },
  {
    id: "store",
    label: "Loja",
    shortLabel: "Loja",
    route: "/loja",
    mobileRoute: "/more/store",
    icon: "store",
    order: 9,
    badge: "season",
  },
  {
    id: "garden",
    label: "Meu jardim",
    shortLabel: "Jardim",
    route: "/jardim",
    mobileRoute: "/more/garden",
    icon: "garden",
    order: 10,
  },
  {
    id: "profile",
    label: "Meu perfil",
    shortLabel: "Perfil",
    route: "/perfil",
    mobileRoute: "/profile",
    icon: "profile",
    order: 11,
  },
  {
    id: "settings",
    label: "Configurações",
    shortLabel: "Ajustes",
    route: "/configuracoes",
    mobileRoute: "/more/settings",
    icon: "settings",
    order: 12,
  },
] as const;

export type NavigationItemId = NavigationItem["id"];
