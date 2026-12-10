# MineSight / MinePlan MSR — soporte experimental

Se pueden cargar recursos `.msr` mediante **Cargar archivos**, selección múltiple, arrastre al visor y extracción local RAR. Esto no representa compatibilidad general con los formatos de MinePlan, proyectos completos ni modelos de bloques nativos.

## Compatible

Perfil binario de recursos con cabecera y arquitectura verificadas, un único origen de precisión, listas de vértices float32 y caras triangulares explícitas. El lector comprueba los límites de los registros, ignora las asignaciones libres del contenedor (incluidas las ranuras vacías codificadas con bytes cero), valida coordenadas e índices y rechaza caras no triangulares o perfiles ambiguos. El procesamiento se ejecuta en un worker local cancelable y tiene límites explícitos de tamaño y geometría.

Las curvas utilizan las tablas nativas de nombres, esquemas y recursos. Se recorren únicamente las listas de coordenadas referenciadas por propiedades `polyline` (abiertas) y `polygon` (cerradas), conservando el orden de los puntos y las etiquetas de plano como capas. No se deducen conexiones por cercanía ni por posición física de los buffers. Se admiten valores empaquetados de 8, 16 y 32 bits y planos horizontales con normal Z positiva; otras variantes se rechazan expresamente.

Los datos de la geometría se conservan como coordenadas float64: el contenedor usa X, vertical, Norte; la escena utiliza Este=X, Norte=Y, elevación=Z y aplica el origen float64 del recurso. No se centra cada archivo por separado. No se declara un sistema geográfico ni se reproyectan coordenadas.

Las unidades no se deducen del tamaño de los números: se conservan sin escalar y se pueden asignar explícitamente en **General → Unidades y medición**. Las mallas utilizan la navegación, selección, capas y apariencia CAD existentes. Propiedades identifica el perfil experimental y muestra cantidades y límites calculados.

## Limitaciones

- No se admiten todas las variantes de curvas: valores empaquetados por debajo de 8 bits, planos con orientación no verificada, recursos mixtos o jerarquías ambiguas se rechazan. Puntos sueltos, barrenos, modelos de bloques y otros objetos MSR siguen sin implementarse.
- Solo se admite el perfil y arquitectura de las muestras binarias verificadas. No se promete compatibilidad con todas las versiones de MinePlan/MineSight.
- Materiales, estilos, visibilidad nativa, atributos propietarios, identificadores y nombres internos de los objetos no se recuperan. Se conservan el nombre del archivo y las etiquetas verificadas de plano; los identificadores DXF son derivados. La apariencia inicial de la malla es la del visor; los colores se pueden modificar mediante las herramientas existentes.
- No se escriben archivos MSR. **Guardar como DXF** produce una exportación parcial de la geometría compatible y sus cambios, con advertencia previa. Los identificadores DXF se generan para esa representación; no son identificadores nativos MSR.
- La validación interna de coordenadas y caras no certifica equivalencia visual con el programa original. Se necesita una referencia DXF o captura del mismo recurso para confirmar esa comparación.

## Originales y variantes `.msr%`

Guardar y abrir `.mxproject` conserva el archivo MSR original, sus acompañantes y los ajustes del visor. El DXF de representación se genera localmente y no sustituye al original. Se mantiene el límite de 128 MiB de archivos fuente del formato de proyecto.

Si se seleccionan juntos un `.msr` y un `.msr%` homónimos, se carga el `.msr` y se conserva la variante como acompañante dentro del proyecto, evitando superponer versiones. Un `.msr%` se puede seleccionar por separado; se procesa como una variante del recurso y no se supone idéntico al principal.

La implementación del lector es local, sin servicios externos ni dependencias nuevas. Las pruebas publicadas usan recursos binarios sintéticos; los recursos proporcionados por el usuario no se incluyen en el repositorio.

## Validación de curvas

La comparación privada entre un MSR de curvas y su exportación DXF verificó 62 polilíneas, 133 710 vértices, 35 cierres y 27 curvas abiertas. Coincidieron todas las coordenadas y el orden de los puntos, con elevaciones de 670 a 930. Esta comprobación no certifica colores, estilos ni otras versiones del formato. Las pruebas públicas construyen directorios sintéticos con buffers sin referencia, referencias libres o ausentes, pertenencia incorrecta y ciclos.
