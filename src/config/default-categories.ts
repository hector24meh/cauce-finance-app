/**
 * Catálogo inicial que recibe cada usuario nuevo. Es editable por el usuario
 * (salvo las marcadas como sistema, que el motor contable necesita).
 */
export interface DefaultCategory {
  name: string;
  kind: "INCOME" | "EXPENSE";
  color: string;
  icon: string;
  isEssential?: boolean;
  isSystem?: boolean;
  subcategories?: string[];
}

export const INTEREST_CATEGORY_NAME = "Intereses y comisiones";

export const DEFAULT_CATEGORIES: DefaultCategory[] = [
  { name: "Salario", kind: "INCOME", color: "#1F6F5C", icon: "briefcase", subcategories: ["Nómina", "Aguinaldo", "Bonos"] },
  { name: "Ingresos independientes", kind: "INCOME", color: "#3F8F7A", icon: "laptop", subcategories: ["Honorarios", "Proyectos"] },
  { name: "Rendimientos", kind: "INCOME", color: "#5E7E9B", icon: "trending-up", subcategories: ["Intereses", "Dividendos"] },
  { name: "Otros ingresos", kind: "INCOME", color: "#8A8F98", icon: "plus-circle", subcategories: ["Regalos", "Ventas"] },

  { name: "Vivienda", kind: "EXPENSE", color: "#4B6584", icon: "home", isEssential: true, subcategories: ["Renta", "Mantenimiento", "Predial"] },
  { name: "Alimentación", kind: "EXPENSE", color: "#C47F3B", icon: "shopping-basket", isEssential: true, subcategories: ["Supermercado", "Restaurantes", "Comida a domicilio"] },
  { name: "Transporte", kind: "EXPENSE", color: "#6B7B8C", icon: "car", isEssential: true, subcategories: ["Gasolina", "Transporte público", "Estacionamiento", "Mantenimiento auto"] },
  { name: "Salud", kind: "EXPENSE", color: "#B5504B", icon: "heart-pulse", isEssential: true, subcategories: ["Consultas", "Medicamentos", "Gimnasio"] },
  { name: "Entretenimiento", kind: "EXPENSE", color: "#8E6BAF", icon: "ticket", subcategories: ["Salidas", "Eventos", "Hobbies"] },
  { name: "Educación", kind: "EXPENSE", color: "#3D7EA6", icon: "graduation-cap", subcategories: ["Cursos", "Libros"] },
  { name: "Suscripciones", kind: "EXPENSE", color: "#7A6F9B", icon: "repeat", subcategories: ["Streaming", "Software", "Música"] },
  { name: "Servicios", kind: "EXPENSE", color: "#5C8A8A", icon: "plug", isEssential: true, subcategories: ["Luz", "Agua", "Gas", "Internet", "Teléfono"] },
  { name: "Seguros", kind: "EXPENSE", color: "#55707F", icon: "shield", isEssential: true, subcategories: ["Auto", "Gastos médicos", "Vida"] },
  { name: "Compras", kind: "EXPENSE", color: "#A0785A", icon: "shopping-bag", subcategories: ["Ropa", "Hogar", "Electrónica"] },
  { name: "Mascotas", kind: "EXPENSE", color: "#9A8C4E", icon: "paw-print", subcategories: ["Alimento", "Veterinario"] },
  { name: INTEREST_CATEGORY_NAME, kind: "EXPENSE", color: "#9B4D4D", icon: "percent", isSystem: true, subcategories: ["Intereses de créditos", "Comisiones bancarias"] },
  { name: "Otros", kind: "EXPENSE", color: "#8A8F98", icon: "circle", subcategories: [] },
];
