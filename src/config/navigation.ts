import {
  ArrowLeftRight,
  BarChart3,
  CreditCard,
  FileText,
  Flag,
  Gauge,
  Landmark,
  LayoutGrid,
  PieChart,
  Settings,
  TrendingUp,
  Wallet,
  Waves,
  type LucideIcon,
} from "lucide-react";

export interface NavItem {
  title: string;
  href: string;
  icon: LucideIcon;
}

export interface NavGroup {
  label: string;
  items: NavItem[];
}

export const NAVIGATION: NavGroup[] = [
  {
    label: "General",
    items: [
      { title: "Resumen financiero", href: "/", icon: LayoutGrid },
      { title: "Transacciones", href: "/transacciones", icon: ArrowLeftRight },
      { title: "Cuentas", href: "/cuentas", icon: Wallet },
    ],
  },
  {
    label: "Planeación",
    items: [
      { title: "Presupuestos", href: "/presupuestos", icon: PieChart },
      { title: "Metas de ahorro", href: "/metas", icon: Flag },
    ],
  },
  {
    label: "Crédito",
    items: [
      { title: "Tarjetas de crédito", href: "/tarjetas", icon: CreditCard },
      { title: "Deudas y préstamos", href: "/deudas", icon: Landmark },
    ],
  },
  {
    label: "Análisis",
    items: [
      { title: "Flujo de efectivo", href: "/flujo", icon: Waves },
      { title: "Análisis financiero", href: "/analisis", icon: BarChart3 },
      { title: "Proyecciones", href: "/proyecciones", icon: TrendingUp },
      { title: "Reportes", href: "/reportes", icon: FileText },
    ],
  },
];

export const SETTINGS_NAV: NavItem = { title: "Configuración", href: "/configuracion", icon: Settings };
export const HEALTH_ICON = Gauge;
