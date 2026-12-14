# MineSight / MinePlan MSR — soporte experimental

Se pueden cargar recursos `.msr` mediante **Cargar archivos**, selección múltiple, arrastre al visor y extracción local RAR. Esto no representa compatibilidad general con los formatos de MinePlan, proyectos completos ni modelos de bloques nativos.

## Compatible

El perfil mixto 2.02.00 con cabecera 0x64 admite mallas independientes en listas paralelas `shellpoints` y `shellfaces`, con vista indexada por encima de 100 000 triángulos. En esa vista las polilíneas, los polígonos y los marcadores se agrupan por tipo. Los planos de anotación se validan por separado. El visor informa cuántas anotaciones de texto no se representan. Cada malla conserva sus índices locales. Los grupos numéricos pueden incluir polígonos, polilíneas y marcadores. Los marcadores se muestran como puntos en la capa `MSR_MARCADORES`. No se reproducen los símbolos ni los estilos propietarios.

Perfil binario de recursos con cabecera y arquitectura verificadas, un único origen de precisión, listas de vértices float32 y caras triangulares explícitas. Las listas se resuelven desde el directorio de recursos: los fragmentos se ordenan por su clave numérica y se concatenan antes de interpretar coordenadas o índices; un fragmento puede cortar una terna XYZ. El lector comprueba los límites de los registros, ignora las asignaciones libres del contenedor (incluidas las ranuras vacías codificadas con bytes cero), valida coordenadas e índices y rechaza caras no triangulares o perfiles ambiguos. El procesamiento se ejecuta en un worker local cancelable y tiene límites explícitos de tamaño y geometría.

Las curvas utilizan las tablas nativas de nombres, esquemas y recursos. Se recorren únicamente las listas de coordenadas referenciadas por propiedades `polyline` (abiertas) y `polygon` (cerradas), conservando el orden de los puntos y las etiquetas de plano como capas. No se deducen conexiones por cercanía ni por posición física de los buffers. Se admiten valores empaquetados de 1, 2, 4, 8, 16 y 32 bits con la longitud final declarada y planos horizontales con normal Z positiva; otras variantes se rechazan expresamente.

Los datos de la geometría se conservan como coordenadas float64: el contenedor usa X, vertical, Norte; la escena utiliza Este=X, Norte=Y, elevación=Z y aplica el origen float64 del recurso. Los orígenes locales son reversibles; no se desplazan los datos para forzar coincidencias entre archivos. No se declara un sistema geográfico ni se reproyectan coordenadas.

Las unidades no se deducen del tamaño de los números: se conservan sin escalar y se pueden asignar explícitamente en **General → Unidades y medición**. Las mallas utilizan la navegación, selección, capas y apariencia CAD existentes. Propiedades identifica el perfil experimental y muestra cantidades y límites calculados.

## Limitaciones

- No se admiten todas las variantes de curvas: curvas sobre planos con orientación no verificada, otros recursos mixtos o jerarquías ambiguas se rechazan. Fuera de este perfil, puntos sueltos, barrenos, modelos de bloques y otros objetos MSR siguen sin implementarse.
- Solo se admite el perfil y arquitectura de las muestras binarias verificadas. No se promete compatibilidad con todas las versiones de MinePlan/MineSight.
- Se recuperan el color RGB uniforme de cara y el nombre del objeto cuando sus referencias y codificación pertenecen al perfil verificado. Materiales, texturas, visibilidad nativa, colores por cara y otros atributos propietarios pueden no recuperarse. Se conservan el nombre del archivo y las etiquetas verificadas de plano; los identificadores DXF son derivados. El color uniforme verificado se usa con opacidad inicial completa; la iluminación puede diferir del programa de origen. los colores se pueden modificar mediante las herramientas existentes.
- No se escriben archivos MSR. **Guardar como DXF** produce una exportación parcial de la geometría compatible y sus cambios, con advertencia previa. Los identificadores DXF se generan para esa representación; no son identificadores nativos MSR.
- La validación interna de coordenadas y caras no certifica equivalencia visual con el programa original. Se necesita una referencia DXF o captura del mismo recurso para confirmar esa comparación.

## Originales y variantes `.msr%`

Guardar y abrir `.mxproject` conserva el archivo MSR original, sus acompañantes y los ajustes del visor. Los recursos pequeños utilizan un DXF derivado local, sin sustituir el original. Las mallas grandes utilizan buffers indexados de GPU y cámara ortográfica sin generar ese DXF intermedio. Se mantiene el límite de 128 MiB de archivos fuente del formato de proyecto.

Si se seleccionan juntos un `.msr` y un `.msr%` homónimos, se carga el `.msr` y se conserva la variante como acompañante dentro del proyecto, evitando superponer versiones. Un `.msr%` se puede seleccionar por separado; se procesa como una variante del recurso y no se supone idéntico al principal.

La implementación del lector es local, sin servicios externos ni dependencias nuevas. Las pruebas publicadas usan recursos binarios sintéticos; los recursos proporcionados por el usuario no se incluyen en el repositorio.

## Validación de curvas

La comparación privada entre un MSR de curvas y su exportación DXF verificó 62 polilíneas, 133 710 vértices, 35 cierres y 27 curvas abiertas. Coincidieron todas las coordenadas y el orden de los puntos, con elevaciones de 670 a 930. Esta comprobación no certifica colores, estilos ni otras versiones del formato. Las pruebas públicas construyen directorios sintéticos con buffers sin referencia, referencias libres o ausentes, pertenencia incorrecta y ciclos.

## Mallas fragmentadas y vista indexada

Las mallas grandes conservan todos los vértices y triángulos compatibles, sin reducir detalle para facilitar la carga. Los buffers GPU usan un origen local reversible y comparten coordenadas entre lotes de caras; cada lote conserva sus índices originales. Se recupera el RGB uniforme declarado, sin pintar el modelo con un color supuesto a partir de una captura. Las pruebas sintéticas incluyen fragmentos en orden físico inverso, claves 10/11 anteriores a 2, ternas XYZ e índices partidos entre fragmentos, relleno de bits, referencias ausentes y buffers libres.

La vista indexada admite órbita, selección, propiedades, color temporal, restauración del color original, alámbrico, opacidad y PNG. Los ajustes de apariencia y el MSR original se conservan al guardar/reabrir el proyecto. Los ajustes CAD de proyectos creados con la representación antigua se conservan por separado; no se reaplican cambios por índices de la antigua malla parcial.

Si cargas varios MSR compatibles y uno requiere la vista indexada, MX CAD reúne los originales en una escena 3D con un origen común. Cada archivo tiene un color de referencia, una casilla de visibilidad y controles de opacidad y color. Abre cada fuente individualmente para consultar sus ajustes específicos. La comparación usa la geometría original, sin aplicar ediciones CAD individuales ni convertir las unidades. Los archivos de otros formatos se consultan por separado de estas mallas grandes. Su exportación a DXF no está disponible; las exportaciones de trazos de sesión advierten que no incluyen la malla MSR. No se promete escritura MSR ni compatibilidad universal con otros tipos de objetos MinePlan. El límite de archivo sigue siendo 128 MiB; las superficies usan el presupuesto de memoria descrito a continuación, con rechazo explícito al excederlo.

### Presupuesto para superficies grandes

Las superficies triangulares MSR se decodifican directamente desde sus fragmentos ordenados, sin concatenar una segunda copia completa. El límite fijo de un millón de vértices y dos millones de caras se sustituye por una estimación conservadora de memoria: bytes del archivo + 72 bytes por vértice + 48 bytes por triángulo, hasta 512 MiB. Incluye buffers CPU/GPU y espacio de transferencia estimado; no garantiza que cualquier dispositivo disponga de esa memoria. Se rechaza la carga completa antes de reservar sus buffers si excede el presupuesto, sin simplificarla ni truncarla.

Permanece el límite de archivo de 128 MiB y el perfil de curvas mantiene sus límites anteriores. No implica soporte ilimitado para todos los formatos ni recuperación de atributos propietarios no interpretados. Los índices globales y coordenadas originales siguen validados; el color uniforme se conserva cuando el perfil lo declara.
