# Curvas de nivel a superficie

Carga un DWG/DXF, pulsa **Curvas → superficie**, elige el archivo y marca únicamente las capas de curvas de nivel. Se procesan entidades visibles de Model en coordenadas originales, incluyendo transformaciones de bloques. Los Layouts no se triangulan.

**Crear superficie** genera un nuevo DXF con mallas polyface en `VG_SUPERFICIE`, conservando los archivos anteriores. Puedes ocultar las curvas desde el árbol, cambiar la apariencia de la superficie y guardar todo con **Guardar proyecto**. El DXF generado se puede exportar mediante Guardar como. Las unidades declaradas en el archivo se conservan; el límite de arista se introduce en esas unidades originales, independientemente de las unidades de visualización.

Es una interpolación TIN 2.5D, no un sólido ni una reconstrucción de detalle no medido. Requiere curvas horizontales con al menos dos elevaciones diferentes y tres puntos no colineales. Admite LINE, polilíneas, ARC y CIRCLE compatibles; arcos/bulges usan la discretización del lector. Entidades incompatibles o no horizontales se cuentan explícitamente. No obtiene cotas de rótulos ni puede resolver curvas cruzadas, solapadas o vértices interiores sobre segmentos no divididos.

Los segmentos de las curvas se conservan como restricciones de triangulación. El exterior se completa hasta la envolvente convexa; no se interpretan límites, islas, fallas o huecos. Arista máxima permite retirar explícitamente caras demasiado largas en XY (0 desactiva el límite); puede producir huecos, y el número de caras retiradas se informa.

Se conserva XYZ de cada vértice sin desplazar los datos; la triangulación usa un origen XY local reversible. Máximo 100 000 vértices únicos y 5 millones de comprobaciones topológicas por operación; si se exceden se informa, sin reducir datos silenciosamente. La operación corre en un worker cancelable mediante Cerrar/Escape. Las mallas se dividen en grupos compatibles con índices polyface DXF. No incorpora servicios externos ni bibliotecas de pago.
