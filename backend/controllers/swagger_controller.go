package controllers

import (
	"seedx-launchpad/backend/docs"
)

// SwaggerController API documentation controller
type SwaggerController struct {
	BaseController
}

// GetSwaggerJSON returns the API documentation in JSON format
// GET /api/swagger.json
func (c *SwaggerController) GetSwaggerJSON() {
	doc := docs.GetAPIDocumentation()
	c.Data["json"] = doc
	c.ServeJSON()
}

// GetSwaggerUI returns the Swagger UI page
// GET /api/docs
func (c *SwaggerController) GetSwaggerUI() {
	html := `<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="UTF-8">
    <title>SeedX API Documentation</title>
    <link rel="stylesheet" type="text/css" href="https://unpkg.com/swagger-ui-dist@5/swagger-ui.css">
    <style>
        html { box-sizing: border-box; overflow-y: scroll; }
        *, *:before, *:after { box-sizing: inherit; }
        body { margin: 0; background: #fafafa; }
    </style>
</head>
<body>
    <div id="swagger-ui"></div>
    <script src="https://unpkg.com/swagger-ui-dist@5/swagger-ui-bundle.js"></script>
    <script>
        SwaggerUIBundle({
            url: '/api/swagger.json',
            dom_id: '#swagger-ui',
            deepLinking: true,
            presets: [
                SwaggerUIBundle.presets.apis,
                SwaggerUIBundle.SwaggerUIStandalonePreset
            ],
            layout: "StandaloneLayout"
        });
    </script>
</body>
</html>`
	c.Ctx.Output.Header("Content-Type", "text/html; charset=utf-8")
	c.Ctx.Output.Body([]byte(html))
}
