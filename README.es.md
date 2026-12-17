# Elasticsearch Studio

[English](README.md) · [简体中文](README.zh.md) · [日本語](README.ja.md) · [Español](README.es.md)

Espacio de trabajo de solo lectura de Dory para Elasticsearch 8 / 9.

Explora índices, asignaciones y ajustes. Ejecuta Query DSL y agregaciones. Usa la URL raíz del clúster (incluido Elastic Cloud por HTTPS) con Basic o una clave API codificada. Cada página admite de 0 a 200 resultados. El controlador gestiona PIT y search_after y bloquea scripts y llamadas HTTP arbitrarias.

![Elasticsearch Studio](docs/workspace.png)

## Instalación

Usa Dory con la API remota v2. En el centro de aplicaciones instala el archivo `local.*.doryapp` de `dist/local` correspondiente a la plataforma y aprueba el controlador tras revisarlo. En Desktop crea y prueba la conexión. En Web autohospedada el administrador configura la fuente remota y la asigna a una organización. Los miembros seleccionan la fuente asignada.

Usa permisos de solo lectura en la base de datos y TLS. Habilita la red privada solo en entornos de confianza. Vuelve a introducir los ajustes al editar. Comprueba la conexión a la nube en tu entorno.

Selecciona un recurso y ejecuta los ejemplos en el editor correspondiente con Ctrl/Cmd + Enter. La imagen usa datos de ejemplo.

**Query DSL**

```json
{ "query": { "match_all": {} }, "size": 25 }
```

**Aggregations**

```json
{ "size": 0, "aggs": { "by_index": { "terms": { "field": "_index" } } } }
```

## Desarrollo

Usa Node.js 24 y npm. `vendor/` incluye paquetes preliminares de Dory. Compila en la plataforma de destino. `npm run preview` usa datos de ejemplo. Pulsa Ctrl+C para salir. `npm run package` prepara un borrador de catálogo sin firma. La versión local tiene sus propios identificadores de aplicación y controlador.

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
