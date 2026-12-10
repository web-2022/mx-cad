# MineSight / MinePlan MSR — soporte experimental

Se pueden cargar recursos `.msr` mediante **Cargar archivos**, selección múltiple, arrastre al visor y extracción local RAR. Esto no representa compatibilidad general con los formatos de MinePlan, proyectos completos ni modelos de bloques nativos.

## Compatible

Perfil binario de recursos con cabecera y arquitectura verificadas, un único origen de precisión, listas de vértices float32 y caras triangulares explícitas. El lector comprueba los límites de los registros, ignora las asignaciones libres del contenedor (incluidas las ranuras vacías codificadas con bytes cero), valida coordenadas e índices y rechaza caras no triangulares o perfiles ambiguos. El procesamiento se ejecuta en un worker local cancelable y tiene límites explícitos de tamaño y geometría.

Los datos de la malla se conservan como coordenadas float64: el contenedor usa X, vertical, Norte; la escena utiliza Este=X, Norte=Y, elevación=Z y aplica el origen float64 del recurso. No se centra cada archivo por separado. No se declara un sistema geográfico ni se reproyectan coordenadas.

Las unidades no se deducen del tamaño de los números: se conservan sin escalar y se pueden asignar explícitamente en **General → Unidades y medición**. Las mallas utilizan la navegación, selección, capas y apariencia CAD existentes. Propiedades identifica el perfil experimental y muestra cantidades y límites calculados.

## Limitaciones

- Polígonos, polilíneas, puntos sueltos, barrenos, modelos de bloques y otros objetos MSR no están implementados. Un recurso que declara polígonos/polilíneas se rechaza explícitamente, incluso si otros datos parecen coordenadas. No se inventa su conectividad ni se conectan buffers encontrados en orden de archivo.
- Solo se admite el perfil y arquitectura de las muestras binarias verificadas. No se promete compatibilidad con todas las versiones de MinePlan/MineSight.
- Materiales, estilos, visibilidad nativa, atributos propietarios, identificadores y nombres internos de los objetos no se recuperan. El nombre del archivo sí se conserva. La apariencia inicial de la malla es la del visor; los colores se pueden modificar mediante las herramientas existentes.
- No se escriben archivos MSR. **Guardar como DXF** produce una exportación parcial de las mallas compatibles y sus cambios, con advertencia previa. Los identificadores DXF se generan para esa representación; no son identificadores nativos MSR.
- La validación interna de coordenadas y caras no certifica equivalencia visual con el programa original. Se necesita una referencia DXF o captura del mismo recurso para confirmar esa comparación.

## Originales y variantes `.msr%`

Guardar y abrir `.mxproject` conserva el archivo MSR original, sus acompañantes y los ajustes del visor. El DXF de representación se genera localmente y no sustituye al original. Se mantiene el límite de 128 MiB de archivos fuente del formato de proyecto.

Si se seleccionan juntos un `.msr` y un `.msr%` homónimos, se carga el `.msr` y se conserva la variante como acompañante dentro del proyecto, evitando superponer versiones. Un `.msr%` se puede seleccionar por separado; se procesa como una variante del recurso y no se supone idéntico al principal.

La implementación del lector es local, sin servicios externos ni dependencias nuevas. Las pruebas publicadas usan recursos binarios sintéticos; los recursos proporcionados por el usuario no se incluyen en el repositorio.
