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

/**
 * Navegación agrupada por frecuencia de uso: lo diario arriba, el análisis al final.
 * Los títulos coinciden con el encabezado de cada página.
 */
export const NAVIGATION: NavGroup[] = [
  {
    label: "Día a día",
    items: [
      { title: "Inicio", href: "/", icon: LayoutGrid },
      { title: "Movimientos", href: "/transacciones", icon: ArrowLeftRight },
      { title: "Presupuestos", href: "/presupuestos", icon: PieChart },
      { title: "Metas de ahorro", href: "/metas", icon: Flag },
    ],
  },
  {
    label: "Cuentas y crédito",
    items: [
      { title: "Cuentas", href: "/cuentas", icon: Wallet },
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
