# Gasto cotidiano en V2.6.0

## Cambios

- Inicio y el desglose muestran el ideal y el máximo autorizados. El esencial diario se configura desde **Gasto disponible → Editar esencial diario** y se usa como referencia para alimentación, transporte y necesidades básicas.
- Con presupuesto excedido y liquidez positiva, **Replanificar hasta próximo cobro** permite fijar un nuevo ideal y máximo. La primera acción muestra la vista previa. Solo la confirmación guarda el plan y su línea de base.
- El respaldo V2 conserva el presupuesto original, los movimientos existentes y el historial de planes confirmados. Cada plan guarda el exceso mensual original al confirmarse. La vista muestra ese exceso por separado del exceso posterior del nuevo plan. Si se reemplaza un plan vigente, queda guardado también el exceso que tenía en ese momento.
- Una acreditación real vinculada al próximo ingreso cierra el plan vigente, incluso si se adelanta o es parcial. Un ingreso previsto sin movimiento real tampoco aumenta el saldo. El plan vence como máximo en su fecha de fin confirmada.
- El libro conserva `incomeId` y `obligationId`. El pago manual de préstamos y la conciliación de un salario neto mantienen sus flujos existentes.

## Fórmulas

1. **Horizonte de liquidez.** Hasta el día anterior al siguiente ingreso pendiente. Si vence hoy, se evalúa el día corriente. Sin cobro identificado, se usan 30 días desde hoy. El plan ordinario puede terminar antes, al cierre mensual. Una replanificación confirmada puede cruzar el mes.
2. **Liquidez cotidiana.** Saldo bancario registrado al día − obligaciones y objetivos próximos − respaldo pendiente de tarjetas − otras provisiones y reservas netas − colchón. Se reutiliza el cálculo de compromisos del libro. Una reserva destinada al mismo pago cubre esa obligación una vez. Los pagos parciales reducen la obligación por el importe efectivamente pagado.
3. **Restante.** Ideal o máximo inicial − consumo elegible. Para una replanificación se descuenta solo el consumo desde la confirmación mediante la captura de importes ya registrados en esa fecha. Los valores negativos se conservan para calcular el exceso.
4. **Autorización diaria.** Mayor entre cero y la parte entera de `mínimo(restante, liquidez) / días restantes`. La semana multiplica esa cuota diaria por los días de la semana que aún pertenecen al horizonte. El importe restante se redistribuye al cambiar el día, registrar un gasto o corregirlo. Las fracciones de guaraní quedan en el remanente hasta el último día.
5. **Esencial.** La necesidad equivale al importe esencial diario × días de liquidez. El déficit de efectivo es el mayor entre cero y la necesidad menos la liquidez positiva. Se informa también la parte cubierta por efectivo que excede el presupuesto máximo. La referencia esencial se financia dentro de la misma autorización.
6. **Proyección con replanificación.** Se provisiona el ideal confirmado para el escenario habitual y el máximo para el escenario de gasto máximo. El presupuesto cotidiano ordinario correspondiente a los días que cubre la replanificación se sustituye por esa provisión. Las obligaciones que pueden financiarse con el próximo ingreso aparecen separadas del efectivo reservado antes del cobro.

Los cálculos trabajan por fecha contable. El reparto diario supone que los gastos cotidianos pendientes pueden distribuirse uniformemente dentro del horizonte. Los montos futuros siguen siendo previsiones y se distinguen del efectivo registrado.

## Validación

- **174 pruebas Node.js**, incluidas siete regresiones nuevas para excesos, categorías excluidas, nivel esencial, replanificación, rebalanceo, cambio de mes, cobro anticipado, pagos parciales, descuentos bancarios y obligaciones ya pagadas.
- **15 suites Chromium**. La prueba específica actualiza la PWA, funciona sin conexión, verifica que cerrar una vista previa conserva el libro, confirma la replanificación y comprueba el rebalanceo tras un gasto y el cambio de día.
- Todas las pruebas usan datos ficticios. La validación con un libro privado se hace en la instalación local.

```sh
node --test tests/*.test.mjs
for test in tests/browser*.py; do PYTHONDONTWRITEBYTECODE=1 python "$test" || exit; done
```
