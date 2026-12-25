export function renderScalarHtml(): string {
  const config = JSON.stringify({
    url: "/openapi.json",
    theme: "kepler",
    darkMode: true,
    hideClientButton: false,
    authentication: {
      preferredSecurityScheme: "BearerAuth",
    },
    metaData: {
      title: "PintaSend API Reference — Interactive Playground",
    },
  });

  return `<!doctype html>
<html lang="id">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>PintaSend API Reference — Interactive Playground</title>
    <meta
      name="description"
      content="Dokumentasi interaktif OpenAPI 3.1 untuk PintaSend REST API (/v1/*). Uji endpoint langsung dari browser."
    />
  </head>
  <body>
    <script id="api-reference" data-url="/openapi.json" data-configuration='${config}'></script>
    <script src="https://cdn.jsdelivr.net/npm/@scalar/api-reference"></script>
  </body>
</html>`;
}
