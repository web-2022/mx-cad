# MX CAD

Aplicación de escritorio para Windows que permite visualizar planos **DWG y DXF** de manera local, sin instalar AutoCAD ni subir los dibujos a un servidor.

![MX CAD mostrando el plano DXF de ejemplo](docs/visor.png)

## Funciones

- Abrir un archivo o arrastrarlo al visor.
- Importación experimental nativa de superficies triangulares y curvas MineSight/MinePlan `.msr`, con referencias verificadas y original conservado en el proyecto: [alcance y limitaciones](docs/minesight-msr.md).
- Vista 2D con zoom, desplazamiento y ajuste a pantalla.
- Vista 3D alámbrica de líneas, puntos, arcos y polilíneas compatibles, con coordenadas Z originales.
- Giro, desplazamiento, zoom y vistas isométrica, superior y frontal en 3D.
- Buscar capas y activar o desactivar su visualización.
- Exportar la vista actual a PNG.
- Plano DXF de ejemplo incluido.
- Avisos de lectura y cancelación de la apertura.

## Ejecutar

Requisitos: Windows y Node.js 22.12 o posterior, con npm.

```powershell
npm install
npm start
```

`npm start` compila el proyecto y abre la ventana de escritorio. Electron sirve los recursos exclusivamente en `127.0.0.1` con un puerto asignado por el sistema. No hay servicio de subida de planos.

Para desarrollo en navegador: `npm run dev`. Para compilar: `npm run build`.

Atajos: **Ctrl+O** abre un plano y **F** ajusta la vista. La rueda hace zoom y arrastrar desplaza el plano.

## Compatibilidad

Es un visor con vista 2D y vista 3D alámbrica, no un editor ni un sustituto completo de AutoCAD. La compatibilidad DWG depende de LibreDWG. La vista 3D utiliza la geometría que entrega el lector: un plano sin alturas Z permanece plano. No reconstruye volúmenes ni renderiza sólidos ACIS o mallas. Las entidades propietarias, otros objetos 3D, referencias externas y fuentes ausentes pueden generar una vista parcial. No se garantiza fidelidad de todas las versiones de DWG/DXF. No se modifica el archivo original. Los cambios de visibilidad de capas afectan únicamente a la vista.

## Pruebas

`npm test` inicia Electron con ventana oculta y comprueba la apertura del DXF incluido, las capas, el zoom, la exportación PNG y el tratamiento de archivos inválidos. Requiere haber ejecutado `npm run build`.

También se probó la apertura de `example_2000.dwg` de [LibreDWG](https://github.com/LibreDWG/libredwg/tree/master/test/test-data). Para incluir otro DWG en las pruebas, define `MX_CAD_DWG_FIXTURE` con su ruta antes de ejecutar `npm test`. Los archivos personales de prueba no se incluyen en el repositorio.

## Motor y licencia

Este proyecto usa [@flyfish-dev/cad-viewer](https://github.com/flyfish-dev/cad-viewer), bajo AGPL-3.0-only, y su lector DWG basado en [LibreDWG WebAssembly](https://github.com/mlightcad/libredwg-web). MX CAD se distribuye bajo **AGPL-3.0-only**. Las dependencias conservan sus licencias respectivas; ver `THIRD_PARTY_NOTICES.md`.


## Vista 3D

Abre un DXF o DWG y pulsa **3D**. Arrastra para girar, usa **Mayúsculas + arrastrar** para desplazar y la rueda o los botones +/− para acercar. El selector cambia entre isométrica, superior y frontal. Las capas controlan también la vista 3D y **Exportar PNG** guarda la vista actual. Pulsa **2D** para volver a las herramientas de dibujo. Los trazos de sesión permanecen en la vista 2D.


## Model y presentaciones

Al abrir DWG o DXF, las pestañas **Model** y los nombres de las presentaciones aparecen sobre el visor. Cada hoja agrupa sus entidades por nombre de Layout o propietario BLOCK_RECORD; no se mezclan las entidades de papel con el modelo. La vista 3D y los trazos de sesión corresponden a Model.

Las hojas representan el tamaño y las unidades recuperados del archivo, sus entidades y cajetines, y las ventanas ortográficas superiores del modelo, con escala, giro, recorte rectangular o poligonal recto y capas congeladas disponibles. Si falta el tamaño, se informa y se ajusta al contenido sin asumir A4/A3. Los patrones hatch y sus islas, colores, transparencia explícita y grosores disponibles se representan en Canvas. Los límites curvos se discretizan y las tramas demasiado densas se simplifican a resolución de pantalla.

**Cargar imágenes, fuentes o Xrefs** permite aportar PNG/JPEG/WebP/BMP, SHX, TTF/OTF y archivos DWG/DXF externos desde el equipo. Se vinculan por nombre, nunca se descargan automáticamente desde las rutas del dibujo. Se muestran los nombres de los recursos que faltan. La exportación PNG guarda la presentación y el encuadre seleccionados.

### Límites de fidelidad

No es un motor de impresión AutoCAD. No reproduce completamente CTB/STB, overrides gráficos de viewport, escalas anotativas, texto MTEXT enriquecido, bigfonts ni imágenes recortadas. Los viewports en perspectiva o inclinados y los recortes curvos no compatibles se omiten con aviso; no se sustituyen por una ventana rectangular inventada. Las splines hatch no recuperables se señalan. Las cotas usan su bloque gráfico cuando existe; si falta, no se reconstruye automáticamente todo DIMSTYLE. Los sólidos ACIS, objetos proxy y algunas referencias pueden seguir incompletos.

El control **Avisos del dibujo** distingue recursos ausentes y representaciones aproximadas o no compatibles. Para verificar fidelidad con planos de producción, compare una hoja con su PDF de referencia de AutoCAD.

### Motor local y pruebas

Se conserva una copia identificada del motor AGPL en `src/vendor/cad` para corregir la extracción y el renderizado: ver `src/vendor/cad/UPSTREAM.md`. No hay servicios externos ni dependencias de pago. Vite empaqueta el worker modificado y usa los recursos WASM del paquete fijado.

La suite añade separación de espacios, tamaños de hoja, transformación de viewports, límites hatch, apertura de un DXF con varias hojas y un DWG público real, exportación y carga de imágenes locales. Las pruebas Electron requieren la compilación y una plataforma con Electron.


## Modelos BIM gratuitos: IFC y glTF/GLB

El botón **Abrir plano** y el área de arrastre aceptan también `.ifc`, `.glb` y `.gltf`. Se visualizan como modelos 3D con giro, zoom, ajuste, selección, búsqueda de elementos, visibilidad individual, propiedades básicas y exportación PNG. Un IFC se procesa en un worker local cancelable. Para glTF con recursos externos, selecciona a la vez el `.gltf`, sus `.bin` y las imágenes; las rutas remotas no se descargan. Se recomienda GLB autocontenido. Los datos no se suben a servicios externos y no hay una licencia de visualización de pago.

**NWD, NWC y NWF no son formatos admitidos directamente.** Este visor no incluye un conversor Navisworks. Usa una herramienta que pueda convertir tu archivo, o exporta IFC/GLB desde la aplicación que creó el modelo original. La conversión puede requerir una herramienta con licencia y puede perder propiedades; comprueba su resultado antes de usarlo.

Límites: WebGL2 requerido; IFC depende de web-ifc y de las representaciones geométricas que soporte. Solo se muestran propiedades básicas de entidades, no todos los conjuntos de propiedades o relaciones BIM. GLB/glTF conserva geometría, materiales y propiedades `extras` disponibles; no convierte mallas en objetos BIM. Animaciones, Draco, Meshopt y texturas comprimidas KTX2 no se configuran en esta versión. Los modelos se centran para visualizarse; no se ofrece coordinación geográfica ni federación. Archivos muy grandes pueden superar la memoria del equipo. Los Layouts y herramientas de dibujo continúan disponibles al abrir un DWG/DXF.

Bibliotecas: Three.js 0.180.0 (MIT) y web-ifc 0.0.72 (MPL-2.0). Se sirven desde el propio sitio, incluidos sus recursos WASM y licencias, sin CDN ni servicios de pago.

## Comandos y rendimiento

La barra vertical derecha permanece disponible en Model, Layouts, CAD 3D y BIM. Incluye selección cuando es compatible, Pan con botón central, zoom, ajuste, ventana, encuadre anterior y vistas 3D. Consulta [navegación y mediciones](docs/navigation-performance.md) para conocer las optimizaciones, la metodología y las limitaciones de fidelidad pendientes.

### Alturas de DWG en la vista 3D

La vista alámbrica aplica la elevación de polilíneas 2D y la orientación OCS de las entidades y bloques compatibles antes de situarlos en coordenadas del modelo. Conserva las cotas de las polilíneas 3D y muestra el rango Z y el número de trazos en Z=0. No desplaza automáticamente planos, perfiles o anotaciones para hacerlos coincidir con un diseño minero. Si el archivo contiene geometría realmente dibujada en Z=0 junto a labores a otra cota, esa diferencia se conserva. Los sólidos, mallas y objetos de aplicaciones mineras no compatibles pueden seguir incompletos; para validar un caso concreto hacen falta su DWG y una referencia visual.

## Superficies CAD 3D

La vista 3D renderiza caras compatibles con WebGL2 y permite elegir sombreado, aristas, alámbrico, líneas ocultas o transparencia desde Propiedades → Representación 3D. El botón Aspecto abre estos controles. Consulta [capacidades, uso, límites y mediciones con stopes.dxf](docs/cad-gpu-surfaces.md). El guardado DWG editado y la teselación completa de ACIS/objetos propietarios siguen sin estar disponibles.


## Modelos de bloques Datamine

Lectura local de DM heredado compatible, bloques GPU con dimensiones reales, filtros AND/OR, leyendas editables/reutilizables, cortes, selección y exportación CSV/JSON/PNG. CSV/texto tiene asistente y se distingue del formato nativo. Consulta [guía, formatos y limitaciones](docs/block-models.md). DMX y variantes no verificadas no se anuncian como compatibles.

### Archivos de dibujo y proyecto portátil

En el menú **Proyecto**, **Nuevo proyecto** permite nombrar y guardar un proyecto
vacío o empezar con **Crear sin guardar**. **Abrir proyecto** restaura un archivo `.mxproject` y **Guardar proyecto** permite elegir el nombre y
la ubicación si el navegador ofrece un selector de guardado. En los demás casos,
el archivo se descarga con el nombre indicado. Si el selector da permiso de
escritura, los siguientes guardados de esa sesión actualizan el mismo archivo,
también al abrirlo desde **Abrir proyecto**. Cuando el navegador solo permite
descargas, los siguientes guardados descargan una copia con el nombre elegido.
**Cargar archivos** incorpora
planos y modelos al proyecto actual. Estos paquetes incluyen
copias de los archivos importados, referencias y ajustes, además de los archivos
de dibujo nuevos. También
se admite un proyecto que contenga únicamente dibujos nuevos.

**Guardar proyecto** incluye los originales mientras el navegador pueda construir y guardar el paquete. Desde 16 MiB,
el paquete usa el formato binario v3 con bloques de 8 MiB y verificación SHA-256.
Los proyectos pequeños siguen usando v2. Se pueden abrir proyectos v1 y v2.

**Guardar como vinculado** incluye los ajustes, los dibujos creados y referencias
a los originales. Conserva los archivos fuente o el RAR. Al abrir el proyecto,
selecciona los originales en una o varias carpetas y pulsa **Verificar y abrir**.
Si un archivo cambió de nombre o contenido, el visor detendrá la apertura.
Con **Guardar como completo** puedes volver a incluir los originales.
Ctrl+S mantiene la modalidad actual. La capacidad para visualizar cada modelo
depende del formato y de la memoria disponible.

En **Dibujar** puedes crear puntos, líneas, polígonos, rectángulos, cuadrados,
circunferencias y figuras 3D sombreadas (esfera, cubo, cilindro y cono).
En DXF, estas figuras 3D se exportan como contornos alámbricos. Marca los puntos
con el mouse o usa
**Ingresar coordenadas…** para elegir la figura y escribir o pegar filas X/Y/Z.
Puedes marcar su origen o centro en el visor sin perder los valores escritos.
La circunferencia admite centro y radio, centro y diámetro, o centro y punto
del borde. El formulario pide las dimensiones de cada figura. Cierra un polígono con
**clic derecho**, **Enter** o **Cerrar polígono**. Selecciona una figura y usa **Editar coordenadas
y medidas…** para cambiarla. Las coordenadas se interpretan en las unidades
de visualización y se guardan en las unidades originales del dibujo. Al iniciar
un trazo se activa **Snap punto** si no has elegido otro modo de captura. Si
no hay un vértice cercano, el clic coloca el punto libremente. Sin snap se usa
el plano XY a la elevación indicada. En 3D, Cara requiere una intersección real;
Puntos y Línea capturan vértices y aristas de la cara triangular bajo el cursor,
dentro de una tolerancia de pantalla. No se inventa una posición cuando falta
una captura. Las presentaciones de papel no admiten este dibujo espacial.

**Nuevo archivo de dibujo** crea un archivo independiente y **Guardar dibujo
DXF** descarga sus puntos y líneas con sus coordenadas originales. Son trazos
superpuestos en el visor, no modificaciones del DWG ni sólidos nuevos; el snap
a arista puede incluir diagonales de triangulación. No es escritura DWG. Los
archivos se seleccionan en la sección Archivos de dibujo de la izquierda; sus
entidades se seleccionan en pantalla para consultar coordenadas y longitud.
Escape cancela la operación y limpia la selección conservando los trazos ya
confirmados. Guarde `.mxproject` para continuar trabajando en otra sesión.

### Archivos RAR

**Cargar archivos** admite RAR con modelos o planos compatibles. La extracción se ejecuta en el equipo mediante WebAssembly. Se admiten hasta 512 MiB por RAR comprimido, 768 MiB por entrada y 1500 MiB de contenido compatible extraído en total. Los RAR cifrados o de varios volúmenes se deben extraer primero. Para archivos grandes dentro de un RAR con varias entradas se usa almacenamiento temporal del navegador. La recuperación de sesión conserva una sola copia del RAR cuando ocupa menos que los originales.

### Modelos DM grandes

Abre el `.dm` extraído directamente en **Cargar archivos**. A partir de 128 MiB, MX CAD abre automáticamente la vista general del archivo completo y lee el DM local por páginas. Usa **Ver sector cargado** si quieres consultar los registros en orden. Usa **Anterior**, **Siguiente** o **Ir al registro** para navegar por el orden del archivo, o **Buscar por coordenadas XYZ** para cargar centros de bloques dentro de un rango en coordenadas de mundo. La búsqueda puede recorrer el archivo completo y se puede cancelar. Si el rango supera la capacidad de un sector, **Siguiente** continúa la búsqueda.

Los filtros, estadísticas y exportaciones CSV se aplican al sector cargado. En escenas Datamine la memoria estimada del equipo y el número de bloques determinan qué modelos secundarios se muestran agrupados. El original se conserva. Se admite el mismo formato DM heredado de 32 o 64 bits que utiliza el lector ordinario.

En **Vista general**, el visor recorre el DM completo y muestra hasta 12.000 grupos de bloques. Los colores indican la cantidad por grupo y las cajas muestran su extensión aproximada. Haz doble clic en un grupo para abrir sus bloques originales. Si hay más de un sector de detalle, usa **Siguiente**. Los filtros por atributos, las propiedades individuales y el CSV están disponibles en el detalle.

En la vista general, **Colorear por** permite elegir un atributo. Los campos numéricos muestran el promedio de los valores válidos de cada grupo, sin ponderar por volumen. Los campos categóricos distinguen grupos de una sola categoría, grupos mixtos y ausencia de valores. Combina condiciones con **AND** u **OR** y pulsa **Aplicar filtros** para volver a leer el archivo por partes. Cambiar **Colorear por** aplica el atributo de inmediato y conserva los filtros aplicados. El operador **Entre** incluye ambos límites. El filtro se aplica a los bloques fuente antes de agrupar y se conserva al abrir el detalle de un grupo.

Para un atributo numérico de la vista general, **Editar escala y rangos** permite fijar los límites de la escala continua o usar intervalos con límites y etiquetas editables y colores elegidos con el selector o con su código HEX. El mínimo y máximo se calculan con los bloques originales que cumplen los filtros, excluyendo valores ausentes. El color de cada grupo representa su promedio. Selecciona **Por intervalos**, elige de 2 a 64 y pulsa **Generar intervalos iguales**. Puedes editar límites, etiquetas y colores. **Restablecer automática** recupera el rango detectado. En **Editor de leyenda** del sector también puedes generar intervalos con los límites del sector cargado. **Aplicar escala** recolorea los grupos cargados sin volver a leer el DM. Guarda o carga la leyenda en JSON para reutilizarla con el mismo atributo.

### Unidades y capas (VG CAD)

**General → Unidades y medición** permite mostrar unidades originales, m, cm,
mm, km, ft o in y elegir de 0 a 8 decimales. Las conversiones de longitudes,
coordenadas, áreas y volúmenes son de visualización: no se escalan las entidades
originales. La entrada de coordenadas convierte de la unidad elegida a la unidad
del archivo antes de crear el punto o la línea. Cuando faltan unidades, asígnelas
explícitamente al archivo activo. Las asignaciones y preferencias se guardan en
`.mxproject`; no cambian por sí solas el encabezado del archivo original. Una
escena conjunta con unidades desconocidas o incompatibles exige consultar y
configurar sus archivos individualmente antes de convertir sus mediciones.
Los registros originales de atributos conservan sus valores sin reinterpretarlos.

El editor **Herramientas CAD del archivo activo** está en el árbol izquierdo,
dentro del archivo CAD abierto individualmente. Seleccione filas con clic,
Ctrl/Cmd y Shift; las casillas controlan la visibilidad, y la lista de capa activa
elige dónde dibujar trazos CAD. Las acciones permiten mostrar, ocultar, aislar,
restaurar visibilidad, crear, renombrar y eliminar. La eliminación muestra capas
entre las afectadas y número de entidades, y requiere elegir entre cancelar,
trasladar a otra capa o eliminar el contenido. `0`, `Defpoints` y capas de Xrefs
están protegidas. Los botones ↶/↷ Capas deshacen/rehacen estas operaciones;
son independientes del historial de dibujo y del historial de colores.
Las operaciones se guardan en el proyecto y se aplican a una copia DXF ASCII al
usar **Guardar DXF como…**; el DWG original no se sobrescribe. Las definiciones de bloques
pueden afectar a todas sus instancias. Las referencias externas no se editan.

La selección normal resalta la entidad completa sin grips de vértices. Para
consultar/editar componentes compatibles, active **General → Editar vértices /
componentes**. Los marcadores de snap durante el dibujo siguen disponibles.

Se corrigieron además los arcos de polilíneas DXF mayores de 180°, la precisión
de sus extremos y su encuadre. La aproximación gráfica 2D se adapta al zoom,
reutiliza geometría durante pan y evita preparar curvas fuera del encuadre.
Los vértices/bulges originales y las elevaciones permanecen sin resamplear.
Esta corrección general no certifica la fidelidad de un DXF privado no probado.

Los archivos de dibujo nuevos conservan las unidades del contexto de creación.
Se pueden asignar unidades desde sus propiedades, sin escalar coordenadas. La
exportación DXF escribe esas unidades. Si un archivo de dibujo y la escena
declaran unidades distintas, cree uno compatible o consulte cada documento
individualmente: no se convierten sus geometrías silenciosamente.

### Mallas Datamine (.pt + .tr)

En **Abrir**, elige un ZIP con uno o varios pares (por ejemplo, `minapt.dm` y `minatr.dm`, hasta 1500 MiB descomprimidos) o selecciona los dos archivos DM sueltos. También puedes seleccionar juntos los dos archivos con el mismo nombre base (por ejemplo, `mina.pt` y `mina.tr`) o arrástralos juntos al visor. Puedes incluir varios pares. El archivo de puntos debe contener PID, XP, YP y ZP. El de triángulos debe contener PID1, PID2 y PID3. Se admite DM clásico con firma de 32 o 64 bits y texto simple con encabezados y separadores de coma, punto y coma, tabulación o espacios. Usa punto decimal.

Los pares binarios pt.dm/tr.dm se leen en un proceso de trabajo como mallas indexadas. Los pares .pt/.tr binarios de más de 32 MiB usan la misma vista. Para los demás pares, MX CAD genera en memoria un DXF de caras 3D. Se conservan las coordenadas y el orden de los vértices. Sirve para superficies abiertas y envolventes de sólidos. No comprueba el cierre, no crea sólidos volumétricos ni transfiere atributos. Conserva los originales. Las mallas grandes pueden requerir bastante memoria.

### Topografía y bloques Datamine en una misma vista

En **Cargar archivos** selecciona tus modelos de bloques y las mallas, juntos o en varias cargas. También puedes abrir un ZIP con varios pares y modelos DM. Mantén juntos los dos archivos de cada par. Los archivos deben compartir coordenadas y unidades. MX CAD conserva las coordenadas de origen sin reproyección automática.

Usa las casillas de **Archivos** para ocultar y mostrar cada modelo. Con clic derecho puedes ajustar la vista al archivo o quitarlo. Para cambiar color, brillo o transparencia, selecciona la malla. Selecciona un DM secundario y elige **Activar para filtros, leyenda y estadística** en Propiedades para trabajar en ese modelo dentro de la escena. Los DM secundarios se leen por páginas. En la vista detallada se aplican sus filtros y colores guardados. En los DM grandes la vista general trabaja con agrupaciones y la estadística corresponde al sector cargado.

La carga, la apertura y la recuperación ya no tienen un límite fijo de modelos. En escenas Datamine con muchos bloques, al alejar la cámara se muestran puntos y al acercarla vuelven los sólidos. Ocultar un DM secundario libera su geometría. Al mostrarlo se vuelve a leer desde el archivo local. La capacidad depende de la memoria, la tarjeta gráfica y el espacio del navegador. Los límites de descompresión y de tamaño de los metadatos siguen vigentes. Para proyectos muy grandes conviene guardar un proyecto vinculado y conservar los archivos de origen.

### Menú Modelo de bloques

Con un modelo abierto, usa **Modelo de bloques** en la barra superior para editar la leyenda, configurar filtros, calcular estadísticas por campo o mostrar la leyenda gráfica. Arrastra la cabecera de la leyenda para moverla y su esquina inferior derecha para redimensionarla. Los límites largos se muestran abreviados en la vista general. Pasa el puntero sobre el intervalo para ver los límites exactos.

**Estadísticas por campo** abre una tabla con una fila por cada campo del modelo y calcula todos los resultados en una sola lectura de los registros originales. Desplázate para recorrer la tabla y abre los apartados bajo ella para consultar las frecuencias de los campos categóricos. En la vista general puedes analizar el modelo completo o los bloques que cumplen los filtros de atributos aplicados. En un sector puedes consultar el sector cargado, ese sector con filtros o el archivo completo. Los cortes visuales y la ocultación manual no cambian el cálculo. Las estadísticas numéricas excluyen valores ausentes y muestran media simple y desviación poblacional sin ponderar por volumen. Para categorías se muestran las 30 frecuencias principales y su porcentaje de valores válidos. Si hay más de 50 000 categorías, aplica filtros para reducirlas.

Pasa el puntero sobre **Modelo de bloques** para desplegar sus opciones. En **Estadísticas por campo**, arrastra un borde lateral para cambiar el ancho, el superior o inferior para cambiar la altura o una esquina para ajustar ambas dimensiones. La ventana se mantiene centrada. **Paneles** y **Exportar PNG** se encuentran en **General**. En pantallas pequeñas abre **Más → General**.

### Recuperación automática local

MX CAD guarda la última sesión en el navegador. Tras abrir archivos, espera a que el menú **Proyecto** indique **Sesión guardada localmente** antes de recargar o cerrar la pestaña. Al volver a la misma dirección con el mismo perfil del navegador, se restauran los archivos, la vista, los dibujos y los ajustes del modelo de bloques. Los archivos grandes pueden tardar en abrirse.

**Nuevo proyecto** borra la sesión local al confirmar. Los archivos originales se mantienen intactos. Si abres varias pestañas, una pestaña desactualizada deja de guardar para proteger la copia más reciente.

El espacio disponible depende del navegador. Borrar los datos del sitio o cerrar una sesión privada puede eliminar la copia local. Usa **Guardar proyecto** para conservar un respaldo independiente o trasladarlo a otro equipo.

### Propiedades geométricas

Selecciona el nombre del archivo en el árbol izquierdo. Para líneas y polilíneas CAD, el grosor en píxeles se aplica al archivo completo. El valor 0 recupera el estilo de origen. Los selectores de línea y tramo permiten leer las coordenadas de los extremos, el desnivel, las longitudes, el azimut desde el norte y la pendiente en el sentido del trazado. En un tramo vertical el porcentaje queda indefinido. Los decimales solo cambian la presentación. Los arcos de polilíneas se aproximan mediante tramos rectos.

Para mallas trianguladas CAD y Datamine, el área suma las caras. El volumen se obtiene mediante tetraedros orientados tras verificar que cada arista aparezca dos veces en sentidos opuestos. Las mallas abiertas o inconsistentes pueden mostrar área sin volumen. La comprobación no detecta todas las autointersecciones ni descuenta solapes entre sólidos. En mallas grandes se usan los índices originales, por lo que las costuras con vértices duplicados pueden impedir verificar el cierre. Si falta la unidad de origen se muestran u, u² y u³.

En la vista 3D puedes elegir sombreado, Wireframe, alto brillo o superficie con aristas. Los ajustes de visualización quedan en el proyecto y en la sesión local. El archivo de origen se mantiene intacto.
