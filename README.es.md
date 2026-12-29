# Elasticsearch Studio

[English](README.md) · [简体中文](README.zh.md) · [日本語](README.ja.md) · [Español](README.es.md)

Espacio de trabajo de solo lectura de Dory para Elasticsearch 8 / 9.

Explora índices, asignaciones y ajustes. Ejecuta Query DSL y agregaciones. Usa la URL raíz del clúster (incluido Elastic Cloud por HTTPS) con Basic o una clave API codificada. Cada página admite de 0 a 200 resultados. El controlador gestiona PIT y search_after y bloquea scripts y llamadas HTTP arbitrarias.

![Elasticsearch Studio](docs/workspace.png)

## Flujos de trabajo

- Explora documentos, asignaciones y respuestas con `react-json-tree`. La vista JSON de solo lectura usa el editor Monaco de Dory, con plegado y búsqueda mediante Ctrl/Cmd + F. Query DSL usa el mismo editor con validación de sintaxis, sugerencias de campos y operadores y ejecución mediante Ctrl/Cmd + Enter.
- En Explorar, abre `logs-production`, divide el gráfico por `service`, arrastra para ampliar y selecciona un campo para examinar sus valores o ausencias. Filtra desde las celdas y abre los detalles para seguir una traza o ver los eventos cercanos. Los datos sin fecha se exploran directamente.
- Compara en el laboratorio los 20 primeros resultados de `products` en una misma instantánea PIT cambiando los pesos de `title` y `description`. Pulsa la posición para explicar la puntuación actual en un índice. El análisis de texto requiere permisos específicos.
- Selecciona un grupo de una agregación para ver sus documentos. **Abrir en DSL** crea una copia editable. El perfil manual repite la búsqueda con una sobrecarga adicional y desglosa el tiempo por fragmento.
- Las pestañas y el historial duran una sesión. Dory guarda las vistas y los favoritos por conexión en 64 KiB. Evita guardar secretos. La aplicación anfitriona controla la exportación de la página actual o de las agregaciones en CSV, JSON y JSONL.

El estado del clúster, los nodos, los fragmentos y los metadatos requieren permisos de lectura. La vista previa simula las consultas con datos sintéticos y no implementa todo el motor DSL. El cursor conserva las ocho páginas más recientes para volver atrás.

## Instalación

Usa Dory con la API remota v2. En el centro de aplicaciones instala el archivo `local.*.doryapp` de `dist/local` correspondiente a la plataforma y aprueba el controlador tras revisarlo. En Desktop crea y prueba la conexión. En Web autohospedada el administrador configura la fuente remota y la asigna a una organización. Los miembros seleccionan la fuente asignada.

Este controlador requiere un host compatible con las operaciones estándar de registros. La interfaz y la vista previa son de solo lectura. Con la aprobación del host y permisos en la base de datos, Work puede insertar, actualizar o eliminar un documento por ID. Limita los permisos de escritura a un índice concreto. Para insertar, usa un ID nuevo. Para actualizar o eliminar, consulta primero `query` y envía su `version`. Si el documento cambió, revísalo antes de volver a solicitar la escritura.

Para consultas, usa permisos de solo lectura en la base de datos y TLS. Habilita la red privada solo en entornos de confianza. Vuelve a introducir los ajustes al editar. Comprueba la conexión a la nube en tu entorno.

Selecciona un recurso y ejecuta los ejemplos en el editor correspondiente con Ctrl/Cmd + Enter. La imagen usa datos de ejemplo.

### Work · Chart · Report · Knowledge

Work usa `searchTable` para resultados ordenados y `aggregateTable` para métricas o un grupo de cubos con métricas. Ambos reciben `{index, body}`. Para los primeros K resultados, indica el mismo `topK` en la herramienta y el controlador. Los grupos omitidos, los recuentos inciertos y las cardinalidades aproximadas producen resultados parciales. Knowledge consulta `describeMetadata` por índice. Los alias y las asignaciones de varios índices tienen cobertura parcial.

Requiere Dory 0.45.0 o posterior. Work comprueba la consulta y la versión del contenido entre páginas. Una actualización manual de una lectura repetible crea otra instantánea.

**Query DSL**

```json
{ "query": { "match_all": {} }, "size": 25 }
```

**Aggregations**

```json
{ "size": 0, "aggs": { "by_index": { "terms": { "field": "_index" } } } }
```

## Desarrollo

En `driver/src`, `defineDriver` lee las capacidades de `dory.manifest.json`, gestiona las conexiones y valida las solicitudes. El controlador ejecuta las operaciones de base de datos. Dory gestiona la aprobación y la verificación mediante una nueva lectura en Work.

Usa Node.js 24 y npm. `vendor/` fija App Kit y el protocolo del controlador en la versión 1.2.0. Studio conserva la interfaz y el SDK del navegador 1.0.0 para el editor Monaco y la navegación lateral. La configuración de npm permite compartir el protocolo 1.2.0. Compila en la plataforma de destino. `npm run preview` usa datos de ejemplo. Pulsa Ctrl+C para salir. `npm run package` prepara un borrador de catálogo sin firma. La versión local tiene sus propios identificadores de aplicación y controlador.

```sh
npm ci
npm ci --prefix driver --ignore-scripts
npm run typecheck
npm run lint
npm run format:check
npm test
npm run check
npx playwright install chromium
npm run test:e2e
npm run build
npm run package:local
```
