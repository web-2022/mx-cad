# Rotación alrededor de un punto

En CAD 3D, modelos de bloques e IFC/GLB, **Orbitar** gira al arrastrar con el botón izquierdo. Un clic sin arrastre no mueve la cámara. El centro se identifica mediante un círculo con cruz de tamaño constante; es un indicador del visor y no se exporta como geometría.

El menú **Centro**, debajo de Orbitar en la barra derecha, ofrece:

- **Automático:** al iniciar el arrastre sobre geometría visible utiliza el punto alcanzado. Sobre espacio vacío conserva el centro anterior; si no hay uno, utiliza el centro de los límites visibles.
- **Fijar centro:** el siguiente clic sobre geometría establece un centro que se conserva entre arrastres. Un clic vacío no inventa un punto ni una elevación.
- **Centro de la selección:** utiliza el centro del conjunto conectado CAD, la línea seleccionada, el bloque activo seleccionado o el elemento BIM seleccionado, según el visor. No convierte una selección en un nuevo objeto.
- **Restablecer al conjunto visible:** calcula el centro de los límites actuales y vuelve al modo automático.
- **Vertical fija / Libre:** la primera mantiene la vertical del visor (Z en CAD/bloques; Y en los modelos BIM renderizados con esa convención). La segunda permite girar desde cualquier orientación.

Cambiar de centro no recentra la cámara: un punto fuera del centro de la pantalla permanece en la misma posición durante la rotación. El botón central conserva el desplazamiento y la rueda acerca hacia el cursor. Las presentaciones de papel no muestran estas opciones.

Escape cancela un arrastre y restaura su cámara inicial, cancela la elección pendiente de centro y oculta el indicador temporal. El centro fijado puede reutilizarse al volver a activar Orbitar. Los encuadres guardados y los proyectos conservan centro, modo y orientación; se admiten proyectos anteriores sin esos campos. Al incorporar archivos se conserva su posición mundial aunque cambie el origen local de precisión.

La elección precisa del centro y el modo libre se aplican a los gestos de ratón/lápiz. Los gestos multitáctiles conservan la navegación de OrbitControls. En vistas generales aproximadas de modelos grandes, un punto capturado pertenece a la representación aproximada visible. El centro de selección en escenas mixtas de bloques corresponde al bloque activo seleccionado; los objetos de archivos secundarios pueden utilizarse como punto de giro mediante el clic.

La navegación agrupa los movimientos con requestAnimationFrame y reutiliza la geometría GPU. Las pruebas verifican invariancia de proyección, coordenadas grandes, vistas polares, centros fijos y de selección, Escape y transiciones CAD/bloques/BIM.
