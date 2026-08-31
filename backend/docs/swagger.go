package docs

// SwaggerInfo holds exported Swagger Info so clients can modify it
// This is a simplified version for documentation purposes
var SwaggerInfo = &swaggerInfo{
	Version:     "1.0",
	Host:        "localhost:8080",
	BasePath:    "/api",
	Title:       "SeedX API",
	Description: "SeedX Platform API - Robinhood Chain mainnet token launch platform with bonding curve pricing",
}

type swaggerInfo struct {
	Version     string
	Host        string
	BasePath    string
	Title       string
	Description string
}

// APIDoc represents the API documentation structure
type APIDoc struct {
	OpenAPI string              `json:"openapi"`
	Info    Info                `json:"info"`
	Host    string              `json:"host"`
	Base    string              `json:"basePath"`
	Paths   map[string]PathItem `json:"paths"`
}

type Info struct {
	Title       string `json:"title"`
	Description string `json:"description"`
	Version     string `json:"version"`
}

type PathItem map[string]Operation

type Operation struct {
	Summary     string              `json:"summary"`
	Description string              `json:"description"`
	Tags        []string            `json:"tags"`
	Parameters  []Parameter         `json:"parameters,omitempty"`
	Responses   map[string]Response `json:"responses"`
}

type Parameter struct {
	Name     string `json:"name"`
	In       string `json:"in"`
	Required bool   `json:"required"`
	Schema   Schema `json:"schema"`
}

type Schema struct {
	Type string `json:"type"`
}

type Response struct {
	Description string `json:"description"`
}

// GetAPIDocumentation returns the API documentation
func GetAPIDocumentation() *APIDoc {
	return &APIDoc{
		OpenAPI: "3.0.0",
		Info: Info{
			Title:       SwaggerInfo.Title,
			Description: SwaggerInfo.Description,
			Version:     SwaggerInfo.Version,
		},
		Host: SwaggerInfo.Host,
		Base: SwaggerInfo.BasePath,
		Paths: map[string]PathItem{
			"/health": {
				"get": Operation{
					Summary:     "Health Check",
					Description: "Check API health status",
					Tags:        []string{"System"},
					Responses: map[string]Response{
						"200": {Description: "Health status"},
					},
				},
			},
			"/auth/nonce": {
				"get": Operation{
					Summary:     "Get SIWE Nonce",
					Description: "Get a nonce for SIWE authentication",
					Tags:        []string{"Auth"},
					Parameters: []Parameter{
						{Name: "address", In: "query", Required: true, Schema: Schema{Type: "string"}},
					},
					Responses: map[string]Response{
						"200": {Description: "Nonce and SIWE message"},
					},
				},
			},
			"/auth/login": {
				"post": Operation{
					Summary:     "SIWE Login",
					Description: "Login with SIWE signature",
					Tags:        []string{"Auth"},
					Responses: map[string]Response{
						"200": {Description: "Session token"},
					},
				},
			},
			"/projects": {
				"get": Operation{
					Summary:     "List Projects",
					Description: "Get all token projects",
					Tags:        []string{"Projects"},
					Responses: map[string]Response{
						"200": {Description: "Project list"},
					},
				},
			},
			"/projects/{address}": {
				"get": Operation{
					Summary:     "Get Project Detail",
					Description: "Get project details by address",
					Tags:        []string{"Projects"},
					Parameters: []Parameter{
						{Name: "address", In: "path", Required: true, Schema: Schema{Type: "string"}},
					},
					Responses: map[string]Response{
						"200": {Description: "Project detail"},
					},
				},
			},
			"/projects/{address}/klines": {
				"get": Operation{
					Summary:     "Get K-line Data",
					Description: "Get candlestick data for a project",
					Tags:        []string{"K-line"},
					Parameters: []Parameter{
						{Name: "address", In: "path", Required: true, Schema: Schema{Type: "string"}},
						{Name: "interval", In: "query", Required: false, Schema: Schema{Type: "string"}},
						{Name: "limit", In: "query", Required: false, Schema: Schema{Type: "integer"}},
					},
					Responses: map[string]Response{
						"200": {Description: "K-line data"},
					},
				},
			},
			"/users/{address}/portfolio": {
				"get": Operation{
					Summary:     "Get User Portfolio",
					Description: "Get user portfolio across all projects",
					Tags:        []string{"Users"},
					Parameters: []Parameter{
						{Name: "address", In: "path", Required: true, Schema: Schema{Type: "string"}},
					},
					Responses: map[string]Response{
						"200": {Description: "Portfolio data"},
					},
				},
			},
			"/users/{address}/badges": {
				"get": Operation{
					Summary:     "Get User Badges",
					Description: "Get user achievement badges",
					Tags:        []string{"Users"},
					Parameters: []Parameter{
						{Name: "address", In: "path", Required: true, Schema: Schema{Type: "string"}},
					},
					Responses: map[string]Response{
						"200": {Description: "Badge data"},
					},
				},
			},
			"/quotes/preview-buy": {
				"post": Operation{
					Summary:     "Preview Buy Quote",
					Description: "Get buy quote preview",
					Tags:        []string{"Quotes"},
					Responses: map[string]Response{
						"200": {Description: "Buy quote"},
					},
				},
			},
			"/quotes/preview-sell": {
				"post": Operation{
					Summary:     "Preview Sell Quote",
					Description: "Get sell quote preview",
					Tags:        []string{"Quotes"},
					Responses: map[string]Response{
						"200": {Description: "Sell quote"},
					},
				},
			},
		},
	}
}
