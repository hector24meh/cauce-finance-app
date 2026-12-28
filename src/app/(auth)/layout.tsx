import { redirect } from "next/navigation";
import { Logo } from "@/components/layout/logo";
import { getCurrentUser } from "@/lib/auth/session";

export default async function AuthLayout({ children }: { children: React.ReactNode }) {
  if (await getCurrentUser()) redirect("/");
  return (
    <div className="grid min-h-svh lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
      <div className="flex flex-col px-6 py-8 sm:px-12">
        <Logo />
        <main className="flex flex-1 items-center justify-center py-10">
          <div className="w-full max-w-[380px]">{children}</div>
        </main>
        <p className="text-xs text-muted-foreground">
          Tus datos financieros se guardan cifrados en tránsito y aislados por usuario. Cauce no solicita ni almacena
          credenciales bancarias.
        </p>
      </div>
      <aside className="hidden border-l bg-sidebar lg:flex lg:flex-col lg:justify-center lg:px-16">
        <div className="max-w-md space-y-10">
          <p className="font-heading text-[28px] leading-tight font-semibold tracking-tight text-balance">
            La contabilidad exacta de tu dinero, con la claridad de un tablero ejecutivo.
          </p>
          <dl className="grid gap-6 text-sm">
            {[
              ["Libro mayor auditable", "Cada saldo se reconstruye a partir de sus movimientos. Sin cifras de relleno."],
              ["Sin doble contabilidad", "Pagos de tarjeta, transferencias y abonos a capital nunca se cuentan como gasto."],
              ["Proyección explicable", "Escenarios y puntajes con reglas transparentes que puedes ajustar."],
            ].map(([title, body]) => (
              <div key={title} className="border-l-2 border-primary/60 pl-4">
                <dt className="font-medium">{title}</dt>
                <dd className="mt-1 text-muted-foreground">{body}</dd>
              </div>
            ))}
          </dl>
        </div>
      </aside>
    </div>
  );
}
