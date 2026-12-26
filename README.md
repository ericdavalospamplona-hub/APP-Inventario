# Inventario Pamplona 2.0

Aplicación web instalable (PWA) para el inventario físico de Pamplona. No necesita servidor, cuentas ni pagos. Los datos se guardan solamente en el teléfono y, una vez instalada, funciona sin internet.

Tiene cuatro módulos:

- **Inventario General:** carga el Excel del ERP (columnas A–E) y se cuenta por sector o por ubicación.
- **Inventario Herramentería:** mismo Excel, contado por estante.
- **Inventario - Cajas:** la app de cajas de etiquetas, ahora con nombres de caja editables.
- **Base de Datos:** Código, Nombre y Unidad de medida, más el tipo y el ancho para los artículos en M2.

## 1. Publicar en GitHub Pages (gratis)

1. Entrá a https://github.com con tu cuenta y tocá **New repository**.
2. Ponele un nombre, por ejemplo `inventario`, dejalo como **Public** y tocá **Create repository**.
3. En la página del repositorio tocá **uploading an existing file** (o **Add file → Upload files**).
4. Descomprimí el .zip en la computadora. Arrastrá **todo el contenido** de la carpeta `inventario-pamplona` (no la carpeta en sí): `index.html`, `manifest.webmanifest`, `sw.js` y las carpetas `css`, `js`, `vendor` e `icons`.
5. Tocá **Commit changes**.
6. Andá a **Settings → Pages**. En "Build and deployment" elegí **Deploy from a branch**, rama **main**, carpeta **/ (root)**, y tocá **Save**.
7. En uno o dos minutos la app queda en `https://TU-USUARIO.github.io/inventario/`.

> Abrir `index.html` directamente desde la computadora no sirve: el modo sin conexión y la instalación necesitan una dirección https.

### Actualizar a una versión nueva

Subí los archivos nuevos al mismo repositorio con **Add file → Upload files**; los que tienen el mismo nombre se reemplazan. Si el teléfono tiene internet, la app toma la versión nueva la próxima vez que la abrís. Si seguís viendo la anterior, cerrala del todo y volvé a abrirla. Los datos que ya cargaste no se borran al actualizar.

## 2. Instalar en el teléfono

**iPhone (Safari):** abrí la dirección en **Safari**; desde Chrome en iPhone no se puede instalar. Tocá **Compartir** (el cuadrado con la flecha hacia arriba), elegí **"Agregar a pantalla de inicio"** y tocá **Agregar**.

**Android (Chrome):** abrí la dirección, tocá el menú ⋮ y elegí **"Instalar app"** o **"Agregar a pantalla principal"**.

Abrila una vez con internet. Después funciona sin conexión.

## 3. Orden de uso recomendado

1. **Base de Datos → Importar Excel.** El archivo lleva las columnas A Código, B Nombre del producto y C Unidad de Medida.
2. Configurá a mano los artículos en **M2**: con el lápiz, elegí el tipo y, en los tipos B y C, el ancho en mm.
   - A = corte sin ancho fijo: la suma se hace por anchos.
   - B = corte de ancho fijo.
   - C = bobina madre.
3. **Inventario General → Importar / Exportar → Importar Excel del ERP.** Si el archivo tiene varias hojas, la app pregunta cuál leer.
4. **Cargar inventario:** elegís el sector, después la ubicación (o "Todo el sector"), y tocás el cuadro de cantidad para sumar.
5. Al terminar: **Exportar resultados** y después **Cerrar (pasa al historial)**.

## 4. Reglas que aplica la app

- Los códigos que empiezan con **DESV** no se cargan en el Inventario General.
- **Producción (DIPR001):** cada código aparece una sola vez, sin ubicaciones y con el disponible sumado.
- Un código repetido en distintas ubicaciones de un mismo sector se marca **en rojo**. En Producción no se marca.
- Un campo vacío es **Pendiente**. Si cargás 0, cuenta como contado.
- La cantidad de una observación (OBS) es informativa, salvo que marques "Sumar a la cantidad encontrada" (versión 2.9).
- El Excel exportado trae la hoja **Inventario** (o **Herramenteria**) y, cuando hay artículos en M2, la hoja **Detalle M2**. Por ejemplo, Detalles "(110x700)+(110x400)" y Agrupado "110: 121 m2 x 1100 mts".
- Cajas: cuando movés unidades, el sobrante viaja con las unidades movidas y el faltante queda en la caja de origen.

## 5. Importante

Los datos viven solo en ese teléfono. Si borrás los datos del navegador o desinstalás la app, se pierden. Exportá el Excel de cada inventario cuando lo termines. Durante el conteo, guardá una **Copia de seguridad** desde el Inicio (versión 2.10).

## 6. Novedades de la versión 2.1

- **Compartir app** (al pie del Inicio): manda por WhatsApp el link para instalar la app. No manda datos; los Excel se envían aparte.
- **Excel de resultados:** las columnas se llaman **Cantidad s/Sistema** y **Cantidad Encontrada**. Hay una hoja nueva, **Detalle por ancho**, con una fila por código y ancho (metros lineales, M2, bobinas equivalentes y N° de cargas). El Agrupado muestra también las bobinas equivalentes, por ejemplo "110: 121 m2 x 1100 mts (1,1 bob)".
- **Exportar por sector:** al exportar el Inventario General se eligen los sectores a incluir.
- **Marcar como terminado:** en cada ubicación, estante o sector de una sola ubicación. Lo que no se cargó sigue como pendiente en el Excel.
- **Observaciones en TON:** la cantidad se carga en kg y se guarda en TON.
- **Cajas:** el Excel exportado trae:
  - la hoja **Resumen** con el estado final, después de los movimientos (A–E igual al archivo de importación; F–I con el resultado);
  - una hoja por caja **lista para imprimir en A4 vertical**, con el encabezado repetido si ocupa más de una hoja;
  - la hoja **Movimientos**.

  No se exportan las líneas que quedaron en 0 ni las cajas vacías, y el mismo código repetido en una caja se une en una sola fila. Para imprimir, abrí la hoja de la caja y usá Archivo → Imprimir → "Imprimir hoja activa".

## 7. Novedades de la versión 2.2

- **Código del artículo:** en toda la app se muestra con letras blancas dentro de un recuadro oscuro. Si el código está repetido en el sector, el recuadro es rojo oscuro.
- **Colores de las diferencias:** en toda la app, incluido Inventario - Cajas: negativa en rojo, positiva en verde e igual (Dif. 0) en amarillo.

## 8. Novedades de la versión 2.3

- **Historial de suma y de observaciones:** la carga más reciente aparece primero. Cada carga conserva su número; por ejemplo, 3, 2, 1.

## 9. Novedades de la versión 2.4

- **Total y diferencia siempre arriba:** en las sumas (común, por anchos y por bobinas), el cuadro con el Total encontrado y la Diferencia aparece arriba al entrar y queda fijo arriba aunque bajes por el historial.

## 10. Novedades de la versión 2.5

- **Artículos en M2:** se cargan con M2 directo, en la misma suma que los demás artículos (por ejemplo, 120 + 85,5 + 40). Ya no se usan la suma por anchos ni la suma por bobinas.
- Las cargas hechas antes por anchos o por bobinas se pasan solas a M2 al abrir la suma, con el mismo total.
- En el Excel, el Detalle M2 muestra las cargas así: (120)+(85,5)+(40).

## 11. Novedades de la versión 2.6

- **Excel de Cajas, impresión:** se corrigió el pie de página de las hojas por caja. Al imprimir ya no sale un número gigante; el pie muestra la caja, "Hoja X de Y" y la fecha en letra chica.
- **Cajas, suma de cantidades:** al tocar el cuadro de cantidad de un código se abre la suma, igual que en General y Herramentería. Arriba está el total y la diferencia, y abajo el historial, con la carga más reciente primero. Los movimientos a otra caja quedan en el historial como "− 50 · Movido a 1B" y no se borran con el tacho; para anularlos, usá "Deshacer último" en Resumen.
- **Cajas, códigos movidos:** si movés todas las unidades de un código a otra caja y no queda faltante, ese código desaparece de la caja de origen: no se ve en la lista, ni en el buscador, ni en el Resumen, y no cuenta en "contadas". Si queda faltante (por ejemplo, sistema 120, encontradas 100 y movidas las 100), sigue visible con su diferencia. Lo contado a mano en 0 también sigue visible. Una caja que queda sin códigos se saca de la lista. En la caja de destino, lo movido ya cuenta como contado. "Deshacer último" vuelve todo a como estaba.
- **Cajas, hoja para imprimir:** ahora es A4 vertical. Si la descripción no entra a lo ancho, pasa a dos renglones. El pie de página solo muestra "Hoja X de Y".
- **Cuentas en la suma:** en todas las pestañas de suma podés escribir la cuenta, por ejemplo 12x25+3, y la app suma 303. Debajo del campo se ve el resultado en vivo y hay botones × y + para no buscarlos en el teclado. En el historial queda "Cuenta: 12 × 25 + 3". En los artículos en TON, la cuenta se hace en kg.
- **Buscadores:** a la derecha de cada barra de búsqueda aparece una X que borra todo lo escrito de un toque.

## 12. Novedades de la versión 2.7

- **Excel de Cajas, resultado final:** la hoja **Resumen** ahora trae solo **Caja · Código · Descripción · Cliente · Cantidad**, con filtros y el **TOTAL** al pie. Ya no lleva las columnas de sistema, encontrado, diferencia ni estado. Sigue la hoja por caja para imprimir. Ya no se exporta la hoja **Movimientos** (los movimientos se siguen viendo en Resumen dentro de la app).
- **Volver a importar el resultado:** el Excel que exporta la app se puede importar de nuevo para hacer el próximo inventario. La cantidad de cada línea pasa a ser la cantidad "de sistema", y durante el conteo podés mover unidades y crear cajas nuevas como siempre. El formato original (Código · Nombre · Cantidad · Caja · Cliente) también se sigue aceptando.

## 13. Novedades de la versión 2.8

Todo en **Inventario - Cajas**:

- **Agregar artículo no listado:** botón al pie de cada caja. Se busca en la Base de Datos o se crea a mano (queda guardado también en la Base). Entra con Sistema 0 y la etiqueta "Agregado". El cliente se completa solo si ese código ya figura con un único cliente en el inventario; si no, la app lo pregunta (los ESI no llevan cliente). Si lo agregaste por error, cargale 0: no sale en el Excel.
- **Observaciones:** botón **OBS** en cada código, con texto, cantidad opcional e historial. No cambia la diferencia. Si movés todas las unidades a otra caja, las observaciones van con ellas.
- **Completar caja:** da por contados los códigos pendientes con la cantidad del Excel importado. Lo ya contado no se toca. Se hace dentro de una caja o, desde la lista, con **Completar varias cajas**. La caja se puede reabrir: los códigos que se completaron solos vuelven a pendiente, salvo los que se movieron a otra caja.
- **Faltan / Terminadas / Todas:** filtro en la lista de cajas. También cuenta como terminada la caja con todos sus códigos contados a mano.
- **Excel:** si hay observaciones, se agrega la hoja **Observaciones**. El Resumen y las hojas por caja no cambian de formato, y el archivo se puede volver a importar.

Para seguir un inventario ya empezado, importá el Excel que exportó la app **después** del conteo: "Completar caja" usa las cantidades de ese archivo.

## 14. Novedades de la versión 2.9

En los tres módulos (General, Herramentería y Cajas):

- **OBS que suman, si querés:** al cargar una observación con cantidad se puede marcar **Sumar a la cantidad encontrada**. Viene sin marcar. Después se cambia con el botón **Suma / No suma** de cada observación. La lista avisa cuánto viene de OBS y el historial de suma muestra esas cargas, que se cambian desde **Ver OBS**.
- **Cuentas en OBS:** en la cantidad se puede escribir, por ejemplo, 12x25+3. En los artículos en TON la cuenta se hace en kg.
- Si un código pendiente recibe una observación que suma, pasa a figurar como contado. Las observaciones cargadas antes quedan como "No suma".
- **Excel:** en Cajas, la hoja Observaciones agrega la columna **Suma** (Sí/No). En General y Herramentería, la columna Observación aclara "sumado".
- **Cajas:** si movés todas las unidades a otra caja, la observación viaja con ellas y su cantidad ya va dentro de lo movido. Para cambiarla, deshacé el movimiento en Resumen.

## 15. Novedades de la versión 2.10

- **Punto de miles:** si escribís 1.500, la app pregunta si es 1.500 o 1,5. Vale para las sumas, las cuentas, OBS, Mover y el ancho de los artículos en M2. Si el Excel trae cantidades así como texto, pregunta una vez al importar. Con 1500 o 1,5 no pregunta nada.
- **Cajas, exportar:** si faltan contar códigos, avisa cuántos son y cuánto del total sale con la cantidad del sistema. Se pueden ver los pendientes o exportar igual. El formato del Excel no cambia.
- **Cajas, "Deshacer último":** lo que cargaste en la caja de destino después de mover, a mano o con una OBS que suma, ya no se borra. Queda en esa caja como artículo agregado.
- **Si no se pueden leer los datos al abrir:** la app avisa y no deja guardar hasta poder leerlos, para no reemplazar tu inventario por uno vacío.
- **Copia de seguridad** (al pie del Inicio): un archivo .txt con los inventarios activos, el historial, la Base de Datos y las observaciones. Al recuperarla, reemplaza todo lo que hay en el teléfono; antes muestra qué tiene y pide confirmar. Después de 100 cargas sin copia, el Inicio lo recuerda.
