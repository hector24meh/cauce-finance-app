# Fórmulas y reglas financieras de Cauce

Todas las fórmulas están implementadas como funciones puras en `src/lib/finance/` y cubiertas por
pruebas unitarias (`tests/unit/`). El dinero se representa con `Decimal` (decimal.js, 34 dígitos de
precisión), se almacena como `NUMERIC(14,2)` y se redondea a centavos con *half-up* (convención
bancaria en México). Ningún monto se guarda ni se suma con punto flotante.

Cuando un denominador es cero, las funciones devuelven `null` y la interfaz muestra "—": nunca se
muestran `Infinity`, `NaN` ni porcentajes engañosos.

---

## 1. Libro mayor (`ledger.ts`)

El saldo de una cuenta **no se almacena**: se deriva siempre del libro mayor.

```
saldo(cuenta) = saldo inicial + Σ efecto(movimiento confirmado, cuenta)
```

| Tipo | Efecto en cuenta origen | Efecto en cuenta destino | ¿Ingreso? | ¿Gasto? |
|---|---|---|---|---|
| `INCOME` (ingreso) | + monto | — | Sí | No |
| `EXPENSE` (egreso) | − monto | — | No | Sí |
| `REFUND` (reembolso) | + monto | — | No | Resta del gasto |
| `TRANSFER` (transferencia) | − monto | + monto | No | No |
| `CARD_PAYMENT` (pago de tarjeta) | − monto | + monto (reduce el adeudo) | No | No |
| `GOAL_CONTRIBUTION` (aportación a meta) | − monto | + monto | No | No |
| `DEBT_PAYMENT` (abono a capital) | − monto | — (reduce el saldo de la deuda) | No | No |
| `ADJUSTMENT` (ajuste) | ± monto (con signo) | — | No | No |

- Sólo los movimientos `CLEARED` (confirmados) afectan saldos e indicadores. Los `PENDING`
  forman el "saldo con pendientes" y entran en la proyección; los `VOID` no tienen efecto.
- **Gasto neto del periodo** = Σ egresos − Σ reembolsos.
- **Ingreso extraordinario** (aguinaldo, bonos, ventas únicas) cuenta como ingreso, pero se excluye
  de la estabilidad de ingresos y de la línea base de proyecciones.

### Doble contabilización (tarjetas)

Una compra con tarjeta es un `EXPENSE` en la cuenta de la tarjeta (el saldo de la tarjeta se vuelve
más negativo). El pago posterior es un `CARD_PAYMENT` desde la cuenta bancaria hacia la tarjeta: mueve
dinero entre cuentas propias y **no** es un nuevo gasto. La misma regla se aplica en SQL
(`repositories/ledger-repository.ts`); las pruebas de integración verifican que ambas implementaciones
coinciden.

## 2. Indicadores fundamentales (`metrics.ts`)

| Indicador | Fórmula |
|---|---|
| Patrimonio neto | Activos totales − Pasivos totales |
| Balance mensual | Ingresos − Gastos |
| Tasa de ahorro | (Ingresos − Gastos) / Ingresos × 100 |
| Relación de servicio de deuda | Pagos de deuda del periodo (capital + interés) / Ingresos × 100 |
| Utilización de crédito | Saldo utilizado / Límite × 100 |
| Cobertura de emergencia (meses) | Fondo de emergencia / Gasto esencial mensual promedio |
| Endeudamiento | Pasivos / Activos × 100 |
| Liquidez (meses) | Activos líquidos / Gasto mensual promedio |
| Capacidad de ahorro | Ingreso regular promedio − Gasto esencial promedio − Pagos de deuda promedio |
| Capacidad de endeudamiento | min(35 % × ingreso − pagos de deuda actuales, ingreso − gasto − capital pagado), mínimo 0 |

- **Activos**: cuentas bancarias, efectivo, ahorro, digitales e inversión, más saldos a favor en tarjetas.
- **Activos líquidos**: todos los anteriores excepto inversión.
- **Pasivos**: adeudo en tarjetas + saldo insoluto de préstamos (monto original − Σ capital pagado).
- **Gasto esencial**: categorías marcadas como esenciales (vivienda, alimentación, transporte, salud,
  servicios, seguros por defecto; configurable).

## 3. Préstamos (`amortization.ts`)

**Pago fijo (sistema francés)**

```
r = tasa anual / 100 / periodos por año   (12 mensual, 26 catorcenal, 52 semanal)
pago = P · r / (1 − (1 + r)^−n)            (si r = 0: pago = P / n)
```

Por periodo: `interés = saldo · r` (redondeado a centavos), `capital = pago − interés`. El último pago
del plazo absorbe los centavos residuales del redondeo, de modo que el saldo cierra exactamente en cero
y Σ capital = monto original.

**Registro de un abono real**: se separa en interés (sobre el saldo vigente) y capital. Se crean dos
transacciones ligadas al pago: `DEBT_PAYMENT` por el capital (no es gasto) y `EXPENSE` por el interés,
en la categoría de sistema "Intereses y comisiones". Las aportaciones extraordinarias van íntegras a
capital. El usuario puede capturar el desglose exacto de su banco.

**Simuladores**
- *Reducir plazo*: se conserva el pago; el abono extra acorta el número de pagos.
- *Reducir mensualidad*: tras el abono, el pago se recalcula con el saldo y el plazo restantes.
- *Bola de nieve vs. avalancha*: simulación mes a mes; cada deuda recibe su mínimo y el excedente del
  presupuesto va a la deuda de menor saldo (bola de nieve) o de mayor tasa (avalancha). Al liquidarse una
  deuda, su mínimo se suma al excedente.

## 4. Tarjetas de crédito (`credit-card.ts`, `installments.ts`)

- **Ciclo**: corte el día configurado (si el mes es más corto, el último día); fecha límite = corte + días de pago.
- **Disponible** = límite + saldo del libro (el saldo es negativo cuando hay adeudo).
- **Meses sin intereses (MSI)**: el gasto se reconoce completo en la fecha de compra (base devengado).
  Las mensualidades son `total / meses` redondeadas a la baja; la última absorbe el residuo para que
  sumen exactamente el total. La primera mensualidad vence en la fecha límite del ciclo de la compra.
- **Pago para no generar intereses** = adeudo al corte − mensualidades MSI que aún no se facturan.
- **Pago mínimo** (regla Banxico): mayor entre
  `1.5 % × saldo revolvente + intereses + IVA de intereses` y `1.25 % × límite`, acotado al saldo
  exigible, más las mensualidades MSI del periodo.
- **Interés estimado si sólo se paga el mínimo**: saldo no pagado × tasa anual / 12 × 1.16 (IVA).
  Es una aproximación: los bancos usan saldo promedio diario.
- Los **estados de cuenta** se guardan como fotografía al cierre de cada ciclo (no se recalculan).

## 5. Metas (`goals.ts`)

| Cálculo | Fórmula |
|---|---|
| Faltante | max(objetivo − acumulado, 0) |
| Meses restantes | meses calendario entre hoy y la fecha objetivo (mínimo 0) |
| Ahorro mensual necesario | faltante / max(meses restantes, 1) |
| Fecha estimada | hoy + ⌈faltante / ritmo⌉ meses; ritmo = promedio real de los últimos 6 meses (o el planeado si no hay historial) |
| Esperado a hoy | objetivo × días transcurridos / días totales del plan |
| Desviación | acumulado − esperado a hoy (positivo = adelantado) |

## 6. Presupuestos (`budget.ts`)

- Consumido = gasto neto de la categoría en el periodo (reembolsos incluidos; nunca negativo).
- Estado: *en rango* bajo el umbral, *cerca del límite* desde el umbral (por defecto 80 %), *excedido* sobre el 100 %.
- Proyección al cierre = consumido × días del periodo / días transcurridos.

## 7. Flujo de efectivo (`forecast.ts`)

Proyección diaria del **saldo líquido**:

```
saldo(t) = saldo líquido inicial (con pendientes)
         + ingresos recurrentes × (1 + Δingreso)
         − gastos recurrentes × (1 + Δgasto) × inflación acumulada
         + ingreso variable promedio × (1 + Δingreso)           (repartido por día)
         − gasto variable promedio × (1 + Δgasto) × inflación   (repartido por día)
         − obligaciones contractuales en su fecha (estados de cuenta, MSI, préstamos)
```

- Inflación mensual = (1 + inflación anual)^(1/12), compuesta desde hoy.
- La línea base variable (6 meses cerrados) excluye lo generado por reglas recurrentes, las compras a
  MSI, los intereses y abonos de deudas y los ingresos extraordinarios: así nada se cuenta dos veces.
- Las transferencias entre cuentas líquidas no cambian la liquidez y se excluyen.
- Escenarios por defecto (editables): optimista (+5 % ingreso, −10 % gasto, 3.5 % inflación),
  base (0 %, 0 %, 4.5 %), pesimista (−10 %, +10 %, 6 %).

## 8. Analítica (`analytics.ts`)

| Análisis | Método |
|---|---|
| Tendencia | Regresión lineal por mínimos cuadrados; "estable" si \|pendiente\| < 1.5 % mensual del promedio o R² < 0.15 |
| Estacionalidad | Índice por mes calendario = promedio de ese mes / promedio general (requiere 12 meses) |
| Recurrentes | Mismo comercio ≥ 3 veces, intervalo mediano dentro de un patrón (semanal … anual), ≥ 70 % de intervalos regulares, variación del monto ≤ 15 %, aún activo |
| Suscripciones | Recurrente de la categoría "Suscripciones", o de monto casi fijo (≤ 3 %), mensual o anual, menor a $1,500 y de categoría no esencial |
| Gastos atípicos | z robusto = 0.6745 · (x − mediana) / MAD > 3.5 y x ≥ 2 × mediana; la línea base es el propio comercio si tiene ≥ 4 cargos, o la categoría (≥ 6) |
| Crecimiento por categoría | Promedio de los últimos 3 meses vs. los 3 anteriores |
| Concentración | Índice Herfindahl-Hirschman sobre participaciones (< 1,500 diversificado; > 2,500 concentrado) |
| Proyección de patrimonio | Regresión lineal sobre los últimos 12 cierres, extendida 12 meses |

## 9. Financial Health Score (`health-score.ts`)

Indicador interno de 0 a 100. **No es una calificación crediticia.**

Cada componente se interpola linealmente entre un umbral de 0 puntos y uno de 100 puntos
(configurables por el usuario en Configuración › Health Score):

| Componente | Medición (6 meses cerrados) | 0 pts | 100 pts | Peso |
|---|---|---|---|---|
| Tasa de ahorro | (ingresos − gastos) / ingresos | 0 % | 20 % | 20 |
| Servicio de deuda | pagos de préstamos / ingreso | 45 % | 10 % | 20 |
| Liquidez | activos líquidos / (adeudo en tarjetas + 1 mes de préstamos) | 0.5× | 2× | 15 |
| Fondo de emergencia | fondo / gasto esencial mensual | 0 meses | 6 meses | 15 |
| Cumplimiento presupuestal | % del gasto presupuestado dentro de su límite | 60 % | 100 % | 10 |
| Estabilidad de ingresos | coeficiente de variación del ingreso regular | 50 % | 5 % | 10 |
| Evolución del patrimonio | Δ patrimonio en 6 meses / 6 meses de ingreso | −10 % | +10 % | 10 |

```
score = Σ (puntos_i × peso_i) / Σ peso_i     (sólo componentes con datos)
```

Si falta un componente se excluye y su peso se reparte entre los demás (la interfaz lo indica). Con
menos de 3 componentes con datos no se emite puntaje. Bandas: ≥ 80 excelente, ≥ 65 buena, ≥ 45 regular,
< 45 débil. Las recomendaciones se generan con reglas a partir de los componentes más bajos.
