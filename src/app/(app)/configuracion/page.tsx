import type { Metadata } from "next";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { PageHeader } from "@/components/shared/page-header";
import { Section } from "@/components/shared/kpi";
import { CategoryManager } from "@/components/settings/category-manager";
import { PasswordForm, ProfileForm } from "@/components/settings/profile-form";
import { getUserContext } from "@/lib/auth/context";
import { listCategories } from "@/services/category-service";
import { ScoreConfigForm } from "@/components/settings/score-config-form";
import { db } from "@/lib/db";
import { mergeScoreConfig } from "@/lib/finance/health-score";
import Link from "next/link";
import { FinancialProfile } from "@/components/settings/financial-profile";

export const metadata: Metadata = { title: "Configuración" };

export default async function SettingsPage({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const { user } = await getUserContext();
  const tab = (await searchParams).tab ?? "perfil";
  const [categories, settings] = await Promise.all([
    listCategories(user.id, { includeArchived: true }),
    db.user.findUniqueOrThrow({ where: { id: user.id }, select: { scoreConfig: true } }),
  ]);
  return (
    <>
      <PageHeader title="Configuración" description="Perfil, perfil financiero, catálogos, avisos y seguridad." />
      <Tabs defaultValue={tab}>
        <TabsList className="mb-5">
          <TabsTrigger value="perfil">Perfil</TabsTrigger>
          <TabsTrigger value="financiero">Perfil financiero</TabsTrigger>
          <TabsTrigger value="categorias">Categorías</TabsTrigger>
          <TabsTrigger value="score">Health Score</TabsTrigger>
          <TabsTrigger value="avisos">Notificaciones</TabsTrigger>
          <TabsTrigger value="seguridad">Seguridad</TabsTrigger>
        </TabsList>
        <TabsContent value="perfil">
          <Section title="Perfil" description="Datos básicos y regionalización."><ProfileForm name={user.name} email={user.email} timezone={user.timezone} /></Section>
        </TabsContent>
        <TabsContent value="financiero">
          <Section title="Perfil financiero" description="Lo que configuraste al empezar. Cambia cualquier dato cuando quieras.">
            <FinancialProfile tourSeen={!!user.tourCompletedAt || !!user.tourDismissedAt} />
          </Section>
        </TabsContent>
        <TabsContent value="categorias">
          <CategoryManager
            categories={categories.map((c) => ({
              id: c.id,
              name: c.name,
              kind: c.kind,
              color: c.color,
              icon: c.icon,
              isEssential: c.isEssential,
              isSystem: c.isSystem,
              archived: c.archived,
              transactionCount: c._count.transactions,
              subcategories: c.subcategories.filter((s) => !s.archived).map((s) => s.name),
            }))}
          />
        </TabsContent>
        <TabsContent value="score">
          <Section title="Financial Health Score" description="Algoritmo transparente y configurable. No es una calificación crediticia.">
            <ScoreConfigForm initial={mergeScoreConfig(settings.scoreConfig)} />
          </Section>
        </TabsContent>
        <TabsContent value="avisos">
          <Section title="Notificaciones" description="Elige qué avisos recibir y con cuánta anticipación.">
            <p className="text-sm text-muted-foreground">Las preferencias se administran en el <Link href="/notificaciones" className="text-foreground underline underline-offset-4">centro de notificaciones</Link>.</p>
          </Section>
        </TabsContent>
        <TabsContent value="seguridad">
          <Section title="Contraseña" description="Se almacena con Argon2id; nunca en texto plano."><PasswordForm /></Section>
        </TabsContent>
      </Tabs>
    </>
  );
}
