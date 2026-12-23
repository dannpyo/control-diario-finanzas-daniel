# Control Diario Finanzas Daniel · V2 (MVP)

PWA estática, en español, sin backend, CDN, telemetría ni dependencias de ejecución. El código inicia vacío. Datos locales en IndexedDB por origen; el archivo de respaldo real **no pertenece a este repositorio**. El título es el único identificador de producto. La demo es ficticia.

## Publicación en GitHub Pages
1. Crear un repositorio público vacío o con README llamado `control-diario-finanzas-daniel`. Usar rama `main`.
2. Descomprimir el ZIP de código en una carpeta separada del respaldo privado. Subir **el contenido de la carpeta**, incluida `.github/workflows/deploy.yml` y `.gitignore`. No subir el ZIP, extractos, ni el JSON privado.
3. En GitHub: Settings > Pages > Build and deployment > Source > GitHub Actions. En Actions ejecutar `Test and deploy Pages` si no se ejecuta al hacer push. El workflow prueba el motor y publica solamente la lista explícita de recursos públicos.
4. Abrir la URL que aparece en Settings > Pages / deployment. En Android Chrome: menú > Instalar aplicación / Añadir a pantalla de inicio. En iOS Safari: Compartir > Añadir a pantalla de inicio. La primera carga requiere internet; comprobar que el service worker terminó de instalarse antes de desconectar.
5. Desde Inicio, Importar respaldo, seleccionar el JSON V2 privado **desde el dispositivo**, no desde GitHub. Aceptar únicamente si el saldo es el esperado. Exportar respaldo tras los primeros movimientos.

## Desarrollo local
Requiere Node 22 para pruebas, Python 3 para servidor local. No hay paso de compilación. En la carpeta pública:

```sh
node --test tests/*.test.mjs
python -m http.server 8080
```
Abrir http://localhost:8080 (no `file://`; los módulos y service worker requieren origen HTTP local o HTTPS). Para publicar desde terminal, crear antes el repositorio en GitHub, clonar y copiar únicamente los archivos públicos, incluidos los ocultos:

```sh
git add .
git diff --cached --stat
git commit -m "MVP PWA offline V2"
git push origin main
```
No ejecutar `git add .` en una carpeta que contenga archivos privados. La lista de archivos del workflow es deliberadamente restringida. Revisar también el contenido y el historial de Git, no solo el artefacto publicado.

## Uso
Inicio: saldo de apertura + movimientos reales; gastos y presupuestos; recomendaciones y simulación previa. Movimientos: históricos, ingresos, gastos, transferencias, anulación. Obligaciones: pagos totales/parciales, reservas, edición y posposición. Presupuestos: gasto real, límites, reservas. Más: deudas, objetivos, calendario, ingresos previstos, suscripciones, configuración, exportación JSON/CSV. El botón de sueldo con débitos confirmados permite ingresar el neto bancario y los débitos efectivamente realizados: no seleccionar cuotas no debitadas. Si ya registraste el ingreso bruto neto de descuentos estatales, registrar cada débito solamente una vez, por separado.

## Límites y precauciones
MVP, no asesor automatizado ni conciliación bancaria conectada. Las fechas desconocidas y cuotas estimadas deben verificarse y corregirse. La proyección usa cobros previstos y reservas de presupuesto conservadoras; no considera dichos cobros efectivo. Editar obligaciones si llega un nuevo extracto. El capital de un préstamo no se reduce automáticamente por el valor íntegro de una cuota: faltan desgloses capital/interés. No hay notificaciones de fondo garantizadas ni sincronización entre dispositivos. Los planes avanzados de amortización, simulación multianual de aumentos no confirmados, migración automática de V1, gráficos y cifrado de respaldo se dejan para una siguiente versión. Importar otro JSON V2 sustituye el estado (con confirmación y copia local anterior); no mezcla transacciones. Las modificaciones en dos pestañas simultáneas no están soportadas: usar una sola pestaña. Una reserva no es una transferencia real. El almacenamiento IndexedDB no está cifrado por la aplicación: usar bloqueo del dispositivo y proteger los respaldos. Borrar datos del navegador puede eliminar la contabilidad.

## Antes del uso real
`node --test` prueba reglas puras. Probar además la instalación, IndexedDB, exportación/reimportación y registro sin conexión en el navegador real con demo o copia aislada. Si los datos de apertura son privados, no añadir sus valores a pruebas públicas. Comprobar que el service worker controla la página y que no hay peticiones externas. Actualizar el identificador CACHE en `service-worker.js` al modificar recursos públicos; no borrar IndexedDB al actualizar. Los tests de navegador no se incluyen como automatización de este MVP.

## Actualización 2.1 — tarjetas inteligentes
- El botón Registrar gasto permite seleccionar débito, efectivo, transferencia bancaria o tarjeta específica. El importe se imputa una sola vez al presupuesto; una compra con tarjeta no modifica el efectivo. El motor deriva su reserva del saldo pendiente de cada compra, agrupado por ciclo. No crear otra reserva manual para esos ciclos. Las reservas se cubren con efectivo existente después de gastos protegidos; un déficit se muestra y nunca se considera crédito como efectivo.
- En Más > Tarjetas inteligentes: actualizar saldo inicial/residual, crédito informado, estado, condiciones, cierre y vencimiento; confirmar extractos; registrar pagos completos/parciales, cargos y reintegros acreditados. Confirmar el saldo de apertura solo antes de registrar operaciones nuevas; después conciliar movimientos faltantes, no sobreescribir el historial. Si un extracto difiere del libro, se conserva su importe informado y se advierte la diferencia: no genera automáticamente una deuda adicional. Los ciclos calculados son estimados hasta confirmar el extracto. Los importes para evitar intereses deben verificarse con el emisor.
- Promociones manuales, días/fechas, topes y compra mínima. El simulador compara medios y no registra gastos. El descuento directo reduce el cargo; el reintegro pendiente no aumenta saldo ni libera reserva. Los reintegros se registran una vez acreditados, vinculados a la compra, como ingreso bancario o crédito en tarjeta; no se presupone elegibilidad. El panel muestra costo neto; el presupuesto de consumo conserva el cargo original. Las alertas son internas, no notificaciones de fondo.
- Mantiene schemaVersion 2 con campos aditivos y `promotions`; los respaldos anteriores se abren con valores faltantes sin inventar saldos. La versión 2.1 actualiza el caché conservando IndexedDB. No reemplazar un respaldo con movimientos reales posteriores por un archivo de apertura sin conservarlos. El código no migra automáticamente una base privada de apertura a otra: importar sustituye el estado previa confirmación.
- Alcance: el MVP registra compras de cargo completo en su ciclo, no un plan automático de compras en cuotas. La estructura conserva datos de cuotas; generación de tramos y conciliación bancaria compleja se dejan para revisión posterior. Los topes y costos dependen de la información introducida. Revisar cada pago y el crédito disponible real tras liquidarlo.


## V2.2 — catálogo promociones_v1

Más → Promociones bancarias (o Configuración). Importá el archivo independiente de cada banco y confirmá la vista previa. La importación solo escribe la clave IndexedDB `promotions-catalog-v1`; las compras y acreditaciones vinculadas se conservan en el libro financiero. Nunca enviar el respaldo real al repositorio.

- El catálogo utiliza IDs estables y actualizaciones parciales, no borra bancos ausentes. `capGroupId` permite compartir topes entre promociones, `accumulationPeriodId` permite reiniciar únicamente cuando el documento define un nuevo periodo. `capScope` distingue tarjeta, cuenta, cliente, banco u otro. Para ámbito cuenta, verificar la cuenta vinculada.
- Las promociones no verificadas y condiciones faltantes aparecen como advertencias. Los reintegros esperados no aumentan efectivo ni reducen deuda. El descuento directo solo se registra si se confirma que el cargo real coincide. Para registrar sin promoción, seleccioná Sin promoción.
- Registrá tarjetas de débito locales (banco, nombre, marca/nivel, cuenta). No se almacenan números ni credenciales. El catálogo exportado no contiene instrumentos locales ni historial; guardá tanto el catálogo como el respaldo financiero. Después de reinstalar puede ser necesario configurar de nuevo las tarjetas de débito y filtros. No cambiar los IDs de catálogo una vez usados.
- Formulario manual básico y editor JSON para condiciones avanzadas. Los días son 0 domingo a 6 sábado, las horas HH:MM, los importes PYG enteros; los datos desconocidos son null. Los topes desconocidos no se interpretan como confirmación de ausencia de tope.
- Las compras anteriores permanecen bajo el registro V2.1 y se pueden comparar como opciones condicionadas. No volver a importar el maestro de apertura si ya hay movimientos nuevos.
- Indicadores mensuales/anuales desde registros nuevos: descuentos efectivos por fecha de compra, reintegros por fecha de acreditación y pendientes por cohorte de compra, costos registrados. No se presume que representen todos los costos bancarios históricos.
- El calendario de mes muestra desde hoy hasta fin de mes; el filtro Todas incluye archivadas. El buscador utiliza coincidencia de comercio en el catálogo; no busca en Internet.
- Pendiente: adjuntos PDF locales, extracción automática, alertas fuera de la app, cálculo automático de condiciones complejas (cuotas, acumulación, exclusiones, feriados, plazos hábiles), conciliación bancaria y migración automática de IDs de tarjetas de débito entre instalaciones. Las condiciones complejas se advierten para revisión manual.
- Pruebas: `node --test tests/*.test.mjs`. Importación de catálogo y persistencia en navegador deben comprobarse en la instalación final.

## V2.3 — Catálogo documental y reglas por modalidad

- `promociones_v1` conserva la versión del esquema. `catalogRevision: "1.1"` y `requiredEngineRevision: "2.3"` anuncian las extensiones. **Actualizar la PWA a V2.3 antes de importar archivos con estas extensiones.** No cargar catálogos personalizados en el repositorio público.
- Campos nuevos opcionales: `merchants` (nombres aceptados), `branchDirectory` (comercio → lista de sucursales), `requiresBranchConfirmation`, `eligibleDates`, `excludedDates`, `categoryAliases`, `modalities`, `processors`, `rateByModality`, `monthlyPurchaseCap` (independiente de `monthlyCap` de beneficio), `directPercent`, `directMaxPercent`, `rebateBase`, `purchaseCapBase`, `productKind`, `creditBusinessDays`, `creditBusinessHours`, `maxAdvertisedPercent`, `verificationNotes`.
- Modalidades: `physical`, `qr`, `google_pay`, `apple_pay`, `merchant_app`, `online`. Procesadoras: `bancard_infonet`, `dinelco`, `other`. No tratar billetera como procesadora ni sumar porcentajes alternativos. `rateByModality` contiene tasas TOTALES.
- `type: "combined"`: descuento directo separado del reintegro posterior. `percent` es la tasa de reintegro; `directPercent` es descuento fijo y `directMaxPercent` un máximo (requiere cargo real). Base desconocida `rebateBase: null` exige confirmación, sin estimar reintegro automático. `purchaseCapBase` distingue importe cargado u original; si falta se usa el original como provisión conservadora marcada, editable en el registro antes de confirmarlo. `capBenefitKind` evita consumir el tope de reintegro con descuentos directos. Un pago no es un segundo consumo.
- Para topes por cuenta de tarjeta, configurar `cardAccountId` como alias LOCAL no identificable (ej. `cuenta-a`), igual para titular y adicionales. No es cuenta bancaria de débito. Si no se confirma, el motor advierte; no cambiar alias después de registrar compras sin conciliar el historial. Los topes estimados solo contemplan compras registradas.
- `creditBusinessDays` y `creditBusinessHours` generan una fecha orientativa excluyendo fines de semana; no contempla feriados ni hora de corte. Confirmar fecha real manualmente. Nunca sumar reintegros esperados al saldo.
- Los registros pendientes aparecen en el catálogo con advertencias, no como sugerencias automáticas sin condiciones. La lista de comercios no garantiza sucursales. En compras con descuento, ingresar precio antes de descuento y cotejar cargo final con comprobante; si no coincide, registrar el cargo real sin promoción o corregir la condición documentada.
- Próximas mejoras: instalación en Android físico, editor visual avanzado, conciliación de consumo externo/feriados, revisión de condiciones especiales y automatización de cuotas. El módulo no sustituye términos del emisor.

modalityBonusPoints es información adicional: no se vuelve a sumar a rateByModality (tasa total).

### Respaldo y pruebas de navegador

- En **Más → Promociones bancarias → Respaldo privado de promociones** podés guardar el catálogo, los instrumentos de débito y el historial local. En una instalación nueva, restaurá primero el respaldo financiero para recuperar las cuentas asociadas. La exportación documental sigue separada.
- Si otra pestaña guardó cambios, recargá antes de repetir la operación. La aplicación conserva los cambios de la pestaña que guardó primero.
- Ejecutá `node --test tests/*.test.mjs` para validar el motor. Con Chromium y Playwright para Python instalados, ejecutá `python3 tests/browser_smoke.py` para probar la ruta de proyecto, el flujo ficticio en móvil y escritorio, los respaldos y la actualización offline. La instalación en un Android físico requiere una comprobación manual.

## Actualización V2.4

La PWA conserva su dirección, manifiesto, scope, base `control-finanzas-v2` y catálogo `promotions-catalog-v1`. V2.4 lee los respaldos con `schemaVersion: 2` y guarda los nuevos campos al usar cada función. El primer arranque no ejecuta una migración de datos. Los identificadores, movimientos históricos o anulados y campos adicionales se conservan. Las preferencias de apariencia se guardan localmente.

### Actualizar y recuperar

1. Antes de actualizar en Android, guardá el JSON desde **Más → Respaldos**. En **Promociones bancarias → Respaldo privado de promociones**, exportá también el catálogo, los instrumentos de débito y su historial.
2. Abrí la app con conexión después del despliegue. Cerrala y volvé a abrirla cuando termine de cargar la nueva versión. El encabezado debe mostrar **V2.4**. Confirmá el saldo, un movimiento conocido y el catálogo antes de registrar operaciones nuevas.
3. Si falla la actualización, conservá la instalación y los datos del sitio. Volvé a abrir con conexión para que el service worker reintente. Si la contabilidad del dispositivo requiere restauración, exportá primero una copia del estado actual. Importá el respaldo financiero, verificá el saldo y restaurá después el catálogo privado. La aplicación guarda en IndexedDB la contabilidad inmediatamente anterior a cada reemplazo. El botón **Restaurar respaldo anterior** recupera esa versión mientras siga disponible en el mismo dispositivo.

### Operaciones nuevas

- **Cuentas → Conciliar** compara el saldo informado con el saldo calculado a la fecha ingresada. La diferencia se registra como un ajuste explícito y queda fuera de los totales de ingresos y egresos.
- **Obligaciones → Más** permite planificar una fecha sugerida aparte del vencimiento, vincular un gasto existente o registrar un pago previo al corte. Usá pagos históricos solo cuando ya estén reflejados en los saldos de apertura.
- **Movimientos → Editar** conserva el identificador y las versiones anteriores. Los movimientos de tarjeta, promociones y suscripciones permiten corregir descripción, categoría y presupuesto. Sus importes y vínculos requieren el flujo contable que corresponda. Los lotes de salario y débitos se pueden anular en conjunto.
- **Suscripciones** permite confirmar renovaciones y registrar sus cargos. La planificación de renovaciones se activa al editar una suscripción anterior. Revisá las provisiones existentes antes de activarla. Las cuotas históricas de tarjeta y los cargos ya registrados se conservan al cancelar.

### Verificación

`node --test tests/*.test.mjs` ejecuta las pruebas financieras. Con Chromium y Playwright para Python instalados, `python3 tests/browser_smoke.py` prueba el flujo de promociones y los respaldos. `python3 tests/browser_v24.py` usa el commit V2.3 `92ba959` del historial Git y prueba la actualización de la PWA al mismo origen. Incluye comprobaciones en 320, 360, 390, 412, 430 y 1280 px con texto normal y grande. Ambos scripts usan exclusivamente fixtures ficticios.

### Mis tarjetas y cuentas Comecipar

- **Tarjetas → Mis tarjetas** organiza los instrumentos por crédito o débito. Desde la ficha, **Actualizar** permite elegir una plantilla, un color y una ilustración decorativa local, además de editar el alias y los cuatro dígitos opcionales. El cambio de tipo contable se permite en instrumentos sin historial vinculado, con apertura conciliada en cero para pasar de crédito a débito.
- Las compras de débito usan la cuenta vinculada en el momento del cargo. Si cambiás esa vinculación, los movimientos previos conservan sus cuentas originales. Los reintegros iniciados desde la tarjeta de débito acreditan la cuenta del cargo original. Varias tarjetas pueden representar la misma cuenta.
- El respaldo financiero incluye las cuentas y el crédito. El **respaldo privado de promociones** conserva los instrumentos de débito, su apariencia, el catálogo y su historial. Para las ilustraciones, usá fondos decorativos sin información bancaria. El archivo documental de promociones sigue separado.
- En **Cuentas → Editar** podés seleccionar la plantilla Comecipar e indicar Infonet cuando corresponda. Los préstamos se gestionan desde Deudas.
- `python3 tests/browser_wallet.py` comprueba la actualización desde el commit V2.4 `ef3f90c`, las seis plantillas, el registro y reintegro de débito, el cambio de tipo en ambas direcciones, el almacenamiento de la ilustración y el acceso offline.

### Mis cuentas e ingresos previstos

- **Inicio → Mis cuentas** muestra las favoritas visibles en el orden configurado. Mientras no haya favoritas visibles, muestra las primeras tres cuentas disponibles. **Ver todas** abre el listado completo.
- En **Cuentas → Editar** podés configurar el nombre, alias, banco, tipo, plantilla, color, icono, orden, visibilidad e ilustración local. Comecipar usa el degradado azul institucional. Las cuentas con la plantilla verde guardada pasan a mostrar el diseño azul al actualizar. La marca Infonet aparece cuando está indicada en la cuenta.
- En **Ingresos previstos**, elegí una cuenta de destino al crear el cobro o desde **Cambiar destino**. La confirmación puede usar otra cuenta. El importe pasa al saldo real cuando se registra el ingreso efectivo.
- El respaldo financiero privado conserva las preferencias de cuenta, las ilustraciones y las asignaciones de cobros. La ficha de cada cuenta muestra las tarjetas de débito vinculadas y los ingresos previstos pendientes.
- `python3 tests/browser_accounts.py` comprueba la actualización desde la revisión `98a0cca`, las plantillas, la privacidad de importes, la confirmación de ingresos, las transferencias, la conciliación y la persistencia offline con datos ficticios.

### Panel de cuentas, tarjetas y obligaciones

- **Más → Cuentas** presenta el saldo consolidado y ordena primero las cuentas bancarias, luego Efectivo y Otras cuentas. El orden configurado se respeta dentro de cada grupo.
- **Mis tarjetas** muestra crédito y débito con sus cifras correspondientes. **Cargar demostración** incluye perfiles ficticios de Eko e Itaú vinculados a cuentas de ejemplo. Los perfiles reales se conservan en el respaldo privado de promociones.
- El flujo de obligaciones mantiene las acciones de registro, reserva y edición o reprogramación. `python3 tests/browser_ui_refresh.py` verifica esos controles, los dos respaldos y la demostración offline con perfil Samsung emulado.

### Buscador de promociones

- **Promociones bancarias** busca por comercio, banco, rubro, producto, sucursal y palabras clave mientras escribís. Los filtros de fecha, banco, tarjeta, categoría y subcategoría se pueden combinar. **Este mes** muestra las promociones con alguna fecha disponible desde hoy hasta fin de mes.
- Las categorías visuales se derivan del catálogo. **Corregir clasificación**, dentro del detalle de una promoción, guarda la corrección en el respaldo privado y conserva la categoría original del catálogo documental.
- El comparador usa un importe y una fecha de compra. Los descuentos y reintegros se muestran por separado. Las estimaciones que pueden ordenarse por ahorro consideran los topes, la compatibilidad, la vigencia y la liquidez registrada.
- `python3 tests/browser_promo_search.py` comprueba la actualización del catálogo, la búsqueda sin acentos, el comparador y la persistencia offline con datos ficticios. Las herramientas de importación, exportación y respaldo privado están en **Administración del catálogo**.

### Beneficios y membresías

En **Promociones y beneficios → Membresías** podés elegir un proveedor y registrar tu categoría, el estado, la fecha de inicio, el vencimiento conocido y la cuota mensual o anual. Club Olimpia está disponible como proveedor inicial. El enlace a la Red de Beneficios abre la fuente oficial. Los comercios, porcentajes y condiciones se cargan con documentación del programa.

El catálogo independiente sigue usando `promociones_v1`. Los registros bancarios anteriores se importan con su campo `bank`. Para otro programa, enviá un elemento en `providers` con `id`, `name` y `type: "membership"` (o `"bank"` para un banco). Un descuento de socio usa `providerId`, `merchant`, `type: "discount"` y un `id` estable. Podés enviar el proveedor en la misma importación o en una anterior. El identificador incorporado de Olimpia es `club-olimpia`. Los campos desconocidos admiten `null`. La acumulación admite `yes`, `no` y `unknown`. El comparador muestra cada alternativa por separado. Una oferta con topes periódicos pendientes de comprobar indica que hay que verificar el disponible.

Los beneficios con fechas documentadas y membresía activa aparecen en **Calendario**. Desde el detalle de la promoción, **Registrar descuento obtenido** guarda el ahorro que figura en el comprobante. **Registrar cuota pagada** guarda el importe abonado y el periodo. El informe usa la fecha efectiva de cada comprobante y resta la cuota una vez, también cuando es anual. El importe configurado en la membresía sirve para completar el formulario de pago. Usá referencias locales sin datos personales. Estos registros pertenecen al informe de beneficios y se incluyen en el respaldo privado de promociones. La exportación documental contiene las campañas y proveedores.

Con Playwright y Chromium instalados, `python3 tests/browser_memberships.py` prueba la actualización desde la versión anterior con un gasto ficticio, compara el respaldo financiero completo y verifica el uso sin conexión.

## V2.5 · Planificación, conciliación, objetivos e informes

- En **Ingresos previstos** se editan ocurrencias individuales. El importe facturado reemplaza la estimación para ese mes. El importe cobrado se calcula con los movimientos vinculados. Configurá los destinos habituales y los feriados locales al planificar guardias.
- En **Inicio → Sueldo con descuentos**, elegí si ingresás la acreditación efectiva o el importe anterior al descuento. Seleccioná las cuotas que el banco ya descontó. El calendario conserva el vencimiento contractual de cada cuota.
- En **Tarjetas**, conciliá la deuda informada o registrá una liquidación parcial o total. La aplicación muestra la distribución del pago antes de confirmarlo. Las rutas inferidas de transferencias se verifican desde el historial de cuentas.
- En **Presupuestos**, configurá ideal y máximo como serie, excepción mensual o plan del resto del mes. En **Planificación**, simulá cobros y pagos, revisá flujos por cuenta y compará estrategias de deuda. Las estimaciones dependen de los datos registrados.
- En **Informes**, prepará una vista previa y descargá PDF A4 o texto sin conexión. El modo personal incluye objetivos privados. El modo compartido omite esos objetivos, sus pagos y los agregados de liquidez que podrían revelar sus importes.

Antes de actualizar, exportá el respaldo financiero y el respaldo privado de promociones desde la PWA. El esquema financiero sigue siendo V2. Cuando hay ajustes de tarjeta legados, la actualización guarda automáticamente la versión anterior del libro y conserva el saldo de apertura, los identificadores y el efecto en la deuda. **Respaldos → Restaurar respaldo anterior** recupera esa copia local. Para deshacer una publicación, revertí el PR y publicá una revisión de caché nueva sobre el código anterior. En esa versión, importá el respaldo financiero anterior para recuperar la clasificación de los ajustes compatible con V2.4. Usá una exportación de V2.5 para conservar los movimientos posteriores a la actualización antes de volver atrás.

`node --test tests/*.test.mjs` valida el motor. Con Playwright y Chromium, `python3 tests/browser_v25.py --output docs/v25` valida la actualización de la PWA, genera capturas y descarga un PDF de ejemplo. Las pruebas usan exclusivamente datos ficticios.

### Financiación de objetivos e hitos

Desde **Más → Objetivos**, abrí **Simular compra del objetivo** o **Simular compra del hito**. Podés probar contado por efectivo o transferencia, tarjeta en un pago, cuotas y entrega con saldo financiado. Ingresá las condiciones confirmadas por el comercio o el banco. La proyección usa el precio total informado y ajusta la última cuota para que la suma coincida en guaraníes. Las comparaciones por plazo reutilizan ese precio como hipótesis. La tasa se conserva como referencia de la oferta y el simulador toma el total y la cuota pactados.

Elegí si el banco ocupa la línea por el total financiado o solo por el capital. La compra registra el consumo una vez. El saldo de la cuenta se actualiza con la entrega y con cada pago confirmado. Los ciclos y el calendario muestran las cuotas pendientes. En el objetivo podés consultar lo pagado al comercio, el capital pendiente y los pagos de cuotas. En **Planificación**, el excedente para amortizar protege el ahorro, las reservas y los compromisos de 90 días con los fondos existentes.

Al migrar `planning.decemberRemaining`, la aplicación usa el mes y la fecha de corte del plan, con la fecha de corte del respaldo como valor predeterminado. Acepta filas por presupuesto o categoría con importes restantes ideales y máximos. El consumo ya registrado se suma al límite mensual y el consumo desde el corte reduce el disponible. Se conservan los identificadores, las asignaciones protegidas y los planes recurrentes. Los campos desconocidos quedan disponibles en el respaldo privado. Revisá la vista previa antes de importar y exportá ambos respaldos desde tu copia local.

Los importes de crédito y liquidez son estimaciones sujetas al extracto y a las condiciones del banco. Los cambios en condiciones de una compra ya asentada se registran mediante la anulación de sus movimientos vinculados y la confirmación de una compra corregida.

### Correcciones de movimientos y gasto cotidiano

**Editar movimiento** está disponible en los movimientos recientes de Inicio, el historial, las cuentas, las tarjetas y **Presupuestos → Ver gastos**. **Ver impacto** calcula el efecto sobre los saldos, el presupuesto, los compromisos, las reservas, las tarjetas y la proyección a 30 días. **Confirmar corrección** guarda el cambio con el identificador original, los valores anteriores y la fecha. **Deshacer corrección** aplica una reversión validada y conserva ambas entradas del historial.

Las correcciones vinculadas respetan el instrumento y la operación original. Los cambios de fecha o cuenta en lotes salariales o de liquidación se aplican al lote cuando corresponde. Se protege el importe contractual de promociones y compras financiadas. Para corregir esos términos, usá el flujo de la operación original con sus comprobantes. Los movimientos históricos y los de conciliación se conservan en el historial con su tratamiento contable.

En **Inicio**, **Puedo gastar hoy** y **Me queda esta semana** muestran el espacio hasta el máximo del presupuesto cotidiano, limitado por la liquidez efectiva. Cada indicador abre el detalle del ideal, el máximo, los consumos y los fondos protegidos. La semana va de lunes a domingo en America/Asuncion. Si falta un cobro previsto, el cálculo usa 30 días y limita la asignación al mes en curso. El presupuesto sin consumir se redistribuye en los días restantes.

Los gastos cotidianos se asignan primero al presupuesto vinculado y luego, si falta el vínculo, a la categoría coincidente. Los presupuestos de ahorro, emergencia y objetivos se protegen como asignaciones separadas. El cálculo actualiza los indicadores con cada operación y al detectar un cambio de fecha. Los importes negativos indican exceso o falta de liquidez.

## V2.5.1 · Gasto cotidiano, Inicio y migración de presupuestos

- En **Presupuestos**, cada partida puede clasificarse como cotidiana, fija o programada, extraordinaria, objetivo personal, ahorro o contingencia. El reparto diario y semanal usa únicamente las cotidianas. En respaldos anteriores reconoce categorías cotidianas habituales. Las partidas sin clasificación reconocible quedan fuera del reparto hasta que el usuario las clasifique.
- **Editar límite cotidiano conjunto** guarda ideal y máximo por mes. El alcance **Restante desde una fecha** fija el consumo incluido como importe o por movimientos confirmados. Los gastos posteriores del mismo día reducen el restante. La distribución puede terminar en el próximo cobro o a fin de mes y nunca traslada una excepción al mes siguiente.
- Inicio muestra el máximo utilizable hoy y esta semana. El desglose presenta el ideal y el máximo de cada periodo, las partidas incluidas y excluidas, los excesos por nombre y el dinero libre de asignaciones. Un exceso mensual se muestra por separado aunque la semana todavía tenga margen.
- Desde **Tarjetas → Conciliar deuda** y **Obligaciones → Planificar**, se puede vincular un cobro previsto. Solo se difiere la parte cubierta por un cobro con fecha igual o anterior al vencimiento. El escenario conservador mantiene la protección que corresponde al efectivo. La proyección distribuye el cobro entre las deudas vinculadas sin usarlo dos veces. Cuando el cobro y el pago usan cuentas distintas, queda indicada la transferencia necesaria.
- **Mis cuentas** muestra todas las cuentas activas visibles, con las favoritas primero. El ajuste **Mostrar en Inicio** sigue siendo individual.

Al importar la planificación heredada, se prioriza la fecha específica de la partida y después `planning.asOf` o la fecha que figure en el bloque importado. Cuando solo hay una fecha de corte heredada, se usa como referencia. Los límites `dailyIdeal` y `dailyMax` quedan en el conjunto cotidiano. `holidayIdeal` y `holidayMax` se guardan como partida extraordinaria. Los componentes identificados con certeza conservan sus vínculos y se muestran dentro de su presupuesto agregado. **Revisión de presupuestos importados** permite confirmar solapamientos ambiguos y el consumo que formaba parte de la línea de base. La migración no genera movimientos y puede aplicarse de nuevo sin duplicar partidas.

`node --test tests/*.test.mjs` verifica los cálculos. La prueba `python3 tests/browser_v251.py` usa el respaldo ficticio de `tests/fixtures/budget-v251.json` para comprobar el flujo de revisión, reimportación y edición sin conexión.

## V2.5.2 · Indicadores diarios y semanales

En **Inicio → Puedo gastar hoy** o **Me queda esta semana**, abrí **Editar planificación cotidiana**. Podés elegir el ideal y el máximo, la fecha de referencia, el horizonte, los presupuestos incluidos y los movimientos cuyo consumo ya formaba parte del cálculo. La vista previa muestra el efecto antes de confirmar. La planificación no modifica los movimientos ni el saldo bancario.

El presupuesto restante guarda los límites iniciales, la fecha de creación y los identificadores e importes de los movimientos incluidos. A partir de ese punto, el consumo es la diferencia entre los movimientos vigentes y la línea de base. Una edición cuenta por su diferencia y una anulación libera el importe correspondiente. Los gastos sin presupuesto asignado solo se incorporan si su categoría se puede vincular a una partida cotidiana incluida.

El disponible se limita por la liquidez después de proteger compromisos y reservas. Se divide entre los días del horizonte. La cifra semanal usa los días restantes de la semana dentro de ese mismo horizonte. Los importes se redondean hacia abajo en guaraníes. Los gastos reales del día y de la semana se muestran aparte. Cuando hay un plan conjunto, se usan sus límites y los límites de las categorías se muestran como referencia. Sin plan conjunto se mantienen los presupuestos cotidianos de cada categoría.

Al actualizar un respaldo V2.5 o V2.5.1, el indicador pide revisión si los movimientos ya contemplados no se pueden reconstruir con certeza. El editor permite confirmarlos. La actualización conserva el libro financiero, las obligaciones, los saldos y el catálogo de promociones.

`node --test tests/*.test.mjs` verifica el caso de aceptación y las regresiones. `python3 tests/browser_v252.py` comprueba una actualización desde V2.5.1, la revisión de la línea de base y la reimportación sin conexión con un libro ficticio.

## V2.5.3 · Anulación de compras y administración de presupuestos

La anulación de compras, incluidas las financiadas, usa las asignaciones del libro de tarjeta. Un pago del saldo anterior o de un ciclo distinto conserva su registro. Si un pago o reintegro se aplicó a la compra, la aplicación indica qué movimiento se debe resolver. Las asignaciones heredadas ambiguas requieren revisión.

En **Presupuestos → Editar** podés archivar solo un mes o archivar la serie desde el mes actual. **Ver archivados** permite consultar sus gastos y reactivar el periodo o la serie. Se conservan los identificadores, los movimientos y las obligaciones. Los presupuestos archivados y sus reservas asociadas quedan fuera de la disponibilidad y las proyecciones. **Eliminar presupuesto** se ofrece únicamente cuando la partida carece de vínculos, incluidos los históricos.

## V2.6.0 — Consolidación financiera

### Actualización y recuperación

1. En **Más → Respaldos**, exportá el JSON financiero. Exportá también el respaldo privado de promociones desde su módulo, que usa almacenamiento independiente.
2. Abrí la PWA con conexión hasta que el encabezado indique **V2.6.0**. La actualización conserva el esquema V2 y cambia la caché a 19. Si la migración modifica el respaldo local, la aplicación valida el resultado y guarda primero el estado anterior en IndexedDB. La conciliación de previsiones no acredita dinero automáticamente.
3. Compará el saldo consolidado, los movimientos activos y anulados, los presupuestos y el catálogo con los respaldos previos. Abrí **Ingresos previstos → Revisar** para las relaciones heredadas ambiguas. La consolidación usa fuente, mes y desembolso cuando hay referencias suficientes, conserva los alias de cobros y deja pendiente el resto.
4. Para revertir datos, guardá una exportación actual y usá **Restaurar respaldo anterior** o importá la copia financiera que guardaste. Si también necesitás recuperar el catálogo, restauralo por separado. La restauración de datos mantiene la versión instalada de la PWA.

### Conciliar ingresos y retenciones

- En **Ingresos previstos**, editá la fuente para modificar su configuración recurrente y **Editar este mes** para corregir una ocurrencia. La facturación de guardias del mes reemplaza su estimación. Guardias y feriados permite configurar turnos, tarifas y escenarios.
- En **Conciliar previsión**, indicá si un registro manual es independiente, si corresponde a un desembolso existente o si es una previsión duplicada. Para un depósito que ya está registrado, usá **Vincular ingreso registrado**. Para un depósito nuevo, usá **Confirmar cobro** e ingresá el importe recibido. Un cobro parcial conserva el saldo pendiente.
- Registrá un pago o débito bancario separado desde **Obligaciones**, en la cuota correspondiente. La proyección conserva los seis ingresos habituales antes del descuento del préstamo y cuenta cada cuota pendiente por separado, según su fecha de débito configurada o su vencimiento contractual.
- Si el banco descontó las cuotas antes de depositar el sueldo, abrí **Conciliar sueldo con descuentos** junto al ingreso MSPBS, o **Sueldo con descuentos** desde Inicio. Elegí una acreditación ya registrada o ingresá una nueva por el neto acreditado. Marcá únicamente las cuotas que aparecen descontadas en el comprobante. Al conciliar una acreditación existente se mantiene su identificador y su efecto neto en el saldo. El historial muestra el sueldo antes de préstamos y los descuentos confirmados.

### Interpretar las proyecciones

En **Más → Calendario → Proyección de liquidez**, elegí horizonte y escenario. El saldo bancario al cierre se reconcilia con inicial + ingresos − egresos. Las reservas, presupuestos y otras coberturas explican la diferencia con el disponible libre. Los periodos incompletos aparecen como parciales. Abrí cada mes para ver importes por cuenta y partidas sin cuenta asignada. Revisá el mínimo diario, el primer déficit y el máximo déficit junto con las alertas de conciliación. La revisión de vencimientos estimados de tarjeta se resuelve con el extracto.

En **Inicio**, las tarjetas de gasto cotidiano muestran ideal y máximo. Usá **Editar planificación cotidiana → Consumo ya contemplado** para seleccionar movimientos o capturar los ya registrados. Revisá la vista previa antes de confirmar. Las correcciones posteriores de un movimiento capturado ajustan el restante por su diferencia.

### Simular una compra

En **Objetivos**, abrí el simulador de un objetivo o hito. Seleccioná la modalidad y completá los términos documentados. **Simular** muestra el cronograma, el costo financiero, los mínimos de liquidez y la comparación con los demás plazos. Las alternativas sin precio documentado usan el contado como referencia matemática. Para asentar una compra ya efectuada, usá el botón separado **Registrar compra realizada** y confirmá. En el detalle de tarjeta, verificá el vencimiento con el extracto y usá **Corregir ciclo** para compras de cargo completo sin pagos ni reintegros vinculados.

### Validación con datos ficticios

```sh
node --test tests/*.test.mjs
for test in tests/browser*.py; do python "$test" || break; done
python tests/browser_v260.py --output docs/v260
```

La prueba V2.6 actualiza una instalación V2.5.3 en Chromium, conserva el libro y el catálogo, activa el modo sin conexión y verifica pantallas táctiles de 320 y 390 px con modo claro y oscuro. Las capturas de ejemplo están en [docs/v260](docs/v260/).

Para validar con extractos en el dispositivo, compará cada desembolso, retención y obligación con su fecha e importe confirmado y verificá que los totales mensuales cierren antes de usar la proyección para decidir un pago. Quedan pendientes la instalación en Android físico, una vista comparativa persistente de cambios por migración, la financiación de ahorro asignado a un mes distinto y la edición de precios documentados para todos los plazos en una misma comparación. La corrección de ciclos financiados con cuotas vinculadas sigue requiriendo conciliación manual.

### Gasto cotidiano y replanificación

En **Inicio → Gasto disponible**, configurá el importe esencial diario. Si el presupuesto se excedió, podés previsualizar y confirmar una replanificación con la liquidez real hasta el próximo ingreso. El nuevo límite conserva por separado el presupuesto mensual y su exceso. El desglose, las fórmulas y las pruebas se documentan en el [informe de gasto cotidiano](docs/gasto-cotidiano-v260.md).
