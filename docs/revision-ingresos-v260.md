# Revisión de ingresos y conciliación en V2.6.0

## Problemas detectados

- El motor generaba previsiones por fuente y posición de desembolso. Un IPS dividido en dos desembolsos y otro registro llamado Anticipo IPS o Saldo IPS podían competir por la misma previsión. Un registro manual de guardias también podía coexistir con la previsión variable del mismo mes.
- Los IDs de programación y los de cobros anteriores podían distinguir dos registros de la misma ocurrencia. Un cobro acreditado se quedaba sin restar del previsto si se vinculaba con el otro ID.
- El historial carecía de resolución explícita para posibles registros duplicados. Un pago mínimo podía además sumarse a la protección de la liquidación completa de la misma tarjeta en la vista de liquidez.

## Correcciones

- Las únicas recurrencias automáticas admitidas son Anticipo IPS, Saldo IPS, MSPBS vínculo 1, MSPBS vínculo 2, MSPBS vínculo 3 y Guardias privadas. Se generan cuando están configuradas. Los aguinaldos y otros cobros puntuales mantienen su propia identidad. La configuración heredada se conserva en el respaldo incluso cuando no se reconoce como una de las seis recurrencias.
- La clave estable es `income:<concepto>:<AAAA-MM>`. El motor acepta los IDs anteriores de fuente y desembolso y los de previsiones mensuales. Usa `incomeId` para sumar únicamente los cobros activos vinculados. Una facturación confirmada sustituye la estimación del mismo mes. Se conservan destinos, fechas, estados, cobros parciales y ajustes salariales configurados.
- La migración conserva el esquema V2 y los movimientos originales. La aplicación valida el estado migrado y guarda una copia del anterior en IndexedDB si debe sustituirlo. Una segunda importación del mismo respaldo migrado conserva las mismas ocurrencias.
- En **Movimientos → Posibles movimientos duplicados**, se pueden revisar coincidencias y conservar ambos registros o anular el duplicado. Antes de anular, el diálogo muestra el saldo consolidado resultante y pide confirmación. La anulación conserva el registro y aplica las protecciones de pagos, reintegros y lotes existentes.
- Se evita sumar el mínimo cuando ya se provisiona la liquidación total de la misma deuda. Las pruebas verifican que un cobro acreditado, una obligación pagada y una reserva de ciclo heredada no vuelvan a descontarse o sumarse en la previsión correspondiente. Se conserva el diseño y el cálculo del presupuesto cotidiano. La caché pasa de 19 a 20.

## Posibles inconsistencias históricas

- Un registro genérico `IPS` sin desembolso identificado requiere revisión. Para una configuración IPS antigua de dos posiciones sin etiquetas, se mantiene la convención de anticipo primero y saldo segundo. Si el respaldo usa otro orden, verificá los conceptos contra los comprobantes.
- Dos facturas o fechas incompatibles para la misma ocurrencia quedan pendientes de conciliación. Si falta el vínculo de un cobro real, elegí **Vincular ingreso registrado** desde **Ingresos previstos**. Esto conserva el importe y la fecha del asiento.
- Coincidencias en el historial son indicios. Los depósitos o pagos legítimos que se parecen entre sí pueden conservarse con una decisión explícita. Una diferencia en los campos comparados puede requerir revisión manual.
- El respaldo financiero privado no estaba disponible en el entorno. No se verificaron inconsistencias concretas del libro de uso diario. Las pruebas utilizaron copias sintéticas del respaldo público `demo.json` de V2.6.0.

## Pruebas

- Suite Node.js con 157 pruebas, incluidas siete regresiones nuevas. Cubren migración inmutable e idempotente, las seis claves por mes, facturación, cobros con alias, cobros trasladados al siguiente mes, resolución de coincidencias y liquidez con deudas y reservas.
- 13 suites Chromium. La prueba específica instala la V2.6.0 anterior, importa una copia ficticia, instala la caché nueva y verifica en modo offline que se conservan saldos, movimientos y promociones. También vincula un abono real ya registrado, anula un duplicado con confirmación, reimporta el respaldo y avanza al mes siguiente.
- Comandos para reproducir las pruebas con Node.js, Python, Playwright y Chromium instalados.

```sh
node --test tests/*.test.mjs
for test in tests/browser*.py; do PYTHONDONTWRITEBYTECODE=1 python "$test" || exit; done
```
