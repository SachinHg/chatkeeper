package main

import (
	"database/sql"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log"
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/google/uuid"
	_ "github.com/mattn/go-sqlite3"
)

type Snippet struct {
	ID        string          `json:"id"`
	UserID    string          `json:"user_id,omitempty"`
	Title     string          `json:"title,omitempty"`
	Content   string          `json:"content"`
	Metadata  json.RawMessage `json:"metadata,omitempty"`
	CreatedAt time.Time       `json:"created_at"`
}

var (
	db        *sql.DB
	config    *Config
	logger    *Logger
	aiService *AIService
)

func main() {
	// Load configuration
	config = LoadConfig()
	logger = NewLogger(config.EnableLogging)

	logger.Info("Starting snippet exporter backend", map[string]interface{}{
		"port":     config.Port,
		"database": config.DatabasePath,
	})

	// Initialize database
	var err error
	db, err = sql.Open("sqlite3", config.DatabasePath+"?_foreign_keys=1")
	if err != nil {
		logger.Error("Failed to open database", err, map[string]interface{}{
			"database_path": config.DatabasePath,
		})
		log.Fatalf("open db: %v", err)
	}
	defer db.Close()

	// Test database connection
	if err := db.Ping(); err != nil {
		logger.Error("Failed to ping database", err)
		log.Fatalf("database ping failed: %v", err)
	}

	// Run migrations
	if err := migrate(db); err != nil {
		logger.Error("Failed to run migrations", err)
		log.Fatalf("migrate: %v", err)
	}

	// Initialize AI service
	aiService = NewAIService(config)
	availableProviders := aiService.GetAvailableProviders()
	if len(availableProviders) == 0 {
		logger.Warn("No AI providers configured - export functionality will be limited", map[string]interface{}{
			"openai_key_configured": config.OpenAIAPIKey != "",
		})
	} else {
		logger.Info("AI service initialized", map[string]interface{}{
			"available_providers": availableProviders,
		})
	}

	// Setup routes
	http.HandleFunc("/api/snippets", withCORS(snippetsHandler))
	http.HandleFunc("/api/snippets/export", withCORS(exportHandler))
	http.HandleFunc("/api/health", withCORS(healthHandler))
	http.HandleFunc("/api/providers", withCORS(providersHandler))

	// Start server
	addr := ":" + config.Port
	logger.Info("Server starting", map[string]interface{}{
		"address":  addr,
		"database": config.DatabasePath,
	})

	if err := http.ListenAndServe(addr, nil); err != nil {
		logger.Error("Server failed to start", err)
		log.Fatal(err)
	}
}

func migrate(db *sql.DB) error {
	_, err := db.Exec(`
CREATE TABLE IF NOT EXISTS snippets (
  id TEXT PRIMARY KEY,
  user_id TEXT,
  title TEXT,
  content TEXT NOT NULL,
  metadata TEXT,
  created_at DATETIME NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_snippets_created ON snippets (created_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS idx_snippets_user ON snippets (user_id);
`)
	return err
}

// withCORS wraps handlers to allow localhost extension requests
func withCORS(h func(http.ResponseWriter, *http.Request)) func(http.ResponseWriter, *http.Request) {
	return func(w http.ResponseWriter, r *http.Request) {
		// Set CORS headers
		w.Header().Set("Access-Control-Allow-Origin", "*")
		w.Header().Set("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
		w.Header().Set("Access-Control-Allow-Headers", "Content-Type, Authorization")
		w.Header().Set("Access-Control-Max-Age", "3600")

		// Handle preflight requests
		if r.Method == http.MethodOptions {
			w.WriteHeader(http.StatusNoContent)
			return
		}

		// Add request logging
		logger.Debug("Request received", map[string]interface{}{
			"method":      r.Method,
			"path":        r.URL.Path,
			"remote_addr": r.RemoteAddr,
		})

		h(w, r)
	}
}

// Health check endpoint
func healthHandler(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodGet {
		http.Error(w, "Method not allowed", http.StatusMethodNotAllowed)
		return
	}

	// Check database connection
	if err := db.Ping(); err != nil {
		logger.Error("Health check failed - database unreachable", err)
		w.WriteHeader(http.StatusServiceUnavailable)
		json.NewEncoder(w).Encode(map[string]interface{}{
			"status": "unhealthy",
			"error":  "database unreachable",
		})
		return
	}

	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(map[string]interface{}{
		"status":       "healthy",
		"timestamp":    time.Now().UTC(),
		"database":     "connected",
		"ai_providers": aiService.GetAvailableProviders(),
	})
}

// Providers endpoint
func providersHandler(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodGet {
		http.Error(w, "Method not allowed", http.StatusMethodNotAllowed)
		return
	}

	providers := aiService.GetAvailableProviders()
	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(map[string]interface{}{
		"providers": providers,
		"default":   config.DefaultProvider,
	})
}

// POST create, GET list
func snippetsHandler(w http.ResponseWriter, r *http.Request) {
	switch r.Method {
	case http.MethodPost:
		createSnippet(w, r)
	case http.MethodGet:
		listSnippets(w, r)
	default:
		http.Error(w, "Method not allowed", http.StatusMethodNotAllowed)
	}
}

func createSnippet(w http.ResponseWriter, r *http.Request) {
	// Limit request body size
	r.Body = http.MaxBytesReader(w, r.Body, int64(config.MaxContentSize))
	defer r.Body.Close()

	// Parse request body
	body, err := io.ReadAll(r.Body)
	if err != nil {
		logger.Error("Failed to read request body", err)
		http.Error(w, "Failed to read request body", http.StatusBadRequest)
		return
	}

	var input map[string]interface{}
	if err := json.Unmarshal(body, &input); err != nil {
		logger.Error("Failed to parse JSON", err)
		http.Error(w, "Invalid JSON", http.StatusBadRequest)
		return
	}

	// Validate input
	if validationErrors := ValidateSnippetInput(input); validationErrors.HasErrors() {
		logger.Warn("Validation failed", map[string]interface{}{
			"errors": validationErrors.Errors,
		})
		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(http.StatusBadRequest)
		json.NewEncoder(w).Encode(validationErrors)
		return
	}

	// Extract and sanitize fields
	userID := SanitizeString(getString(input, "user_id"))
	title := SanitizeString(getString(input, "title"))
	content := SanitizeString(getString(input, "content"))

	// Validate content size
	if err := ValidateContentSize(content, config.MaxContentSize); err != nil {
		logger.Warn("Content too large", map[string]interface{}{
			"content_size": len(content),
			"max_size":     config.MaxContentSize,
		})
		http.Error(w, err.Error(), http.StatusRequestEntityTooLarge)
		return
	}

	// Handle metadata
	var metadata json.RawMessage
	if meta, ok := input["metadata"]; ok && meta != nil {
		if metaStr, ok := meta.(string); ok {
			metadata = json.RawMessage(metaStr)
		} else {
			metaBytes, _ := json.Marshal(meta)
			metadata = json.RawMessage(metaBytes)
		}
	}

	// Create snippet
	id := uuid.New().String()
	createdAt := time.Now().UTC()

	_, err = db.Exec(`INSERT INTO snippets (id, user_id, title, content, metadata, created_at) VALUES (?, ?, ?, ?, ?, ?)`,
		id, userID, title, content, string(metadata), createdAt.Format(time.RFC3339Nano))
	if err != nil {
		logger.Error("Failed to insert snippet", err, map[string]interface{}{
			"snippet_id": id,
		})
		http.Error(w, "Failed to create snippet", http.StatusInternalServerError)
		return
	}

	// Return created snippet
	snippet := Snippet{
		ID:        id,
		UserID:    userID,
		Title:     title,
		Content:   content,
		Metadata:  metadata,
		CreatedAt: createdAt,
	}

	logger.Info("Snippet created", map[string]interface{}{
		"snippet_id":     id,
		"user_id":        userID,
		"content_length": len(content),
	})

	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(http.StatusCreated)
	json.NewEncoder(w).Encode(snippet)
}

// Helper function to safely get string from map
func getString(m map[string]interface{}, key string) string {
	if val, ok := m[key].(string); ok {
		return val
	}
	return ""
}

// cursor = base64("ts|id")
func encodeCursor(t time.Time, id string) string {
	raw := fmt.Sprintf("%s|%s", t.UTC().Format(time.RFC3339Nano), id)
	return base64.RawURLEncoding.EncodeToString([]byte(raw))
}

func decodeCursor(s string) (time.Time, string, error) {
	if s == "" {
		return time.Time{}, "", nil
	}
	b, err := base64.RawURLEncoding.DecodeString(s)
	if err != nil {
		return time.Time{}, "", err
	}
	parts := strings.SplitN(string(b), "|", 2)
	if len(parts) != 2 {
		return time.Time{}, "", errors.New("invalid cursor")
	}
	t, err := time.Parse(time.RFC3339Nano, parts[0])
	if err != nil {
		return time.Time{}, "", err
	}
	return t, parts[1], nil
}

func listSnippets(w http.ResponseWriter, r *http.Request) {
	q := r.URL.Query()
	limitStr := q.Get("limit")
	if limitStr == "" {
		limitStr = "20"
	}
	limit, err := strconv.Atoi(limitStr)
	if err != nil || limit <= 0 || limit > 200 {
		limit = 20
	}

	cursor := q.Get("cursor")
	cutT, cutID, err := decodeCursor(cursor)
	if err != nil {
		logger.Warn("Invalid cursor", map[string]interface{}{
			"cursor": cursor,
			"error":  err.Error(),
		})
		http.Error(w, "Invalid cursor: "+err.Error(), http.StatusBadRequest)
		return
	}

	var rows *sql.Rows
	if cutT.IsZero() {
		rows, err = db.Query(`SELECT id, user_id, title, content, metadata, created_at FROM snippets ORDER BY created_at DESC, id DESC LIMIT ?`, limit+1)
	} else {
		rows, err = db.Query(`SELECT id, user_id, title, content, metadata, created_at FROM snippets
WHERE (created_at < ?) OR (created_at = ? AND id < ?) ORDER BY created_at DESC, id DESC LIMIT ?`,
			cutT.Format(time.RFC3339Nano), cutT.Format(time.RFC3339Nano), cutID, limit+1)
	}
	if err != nil {
		logger.Error("Failed to query snippets", err)
		http.Error(w, "Database query failed", http.StatusInternalServerError)
		return
	}
	defer rows.Close()

	list := make([]Snippet, 0, limit)
	for rows.Next() {
		var s Snippet
		var createdAtStr string
		var meta sqlNullString
		if err := rows.Scan(&s.ID, &s.UserID, &s.Title, &s.Content, &meta.Value, &createdAtStr); err != nil {
			logger.Error("Failed to scan snippet", err)
			http.Error(w, "Failed to read snippet", http.StatusInternalServerError)
			return
		}
		if meta.Valid {
			s.Metadata = json.RawMessage(meta.Value)
		}
		t, _ := time.Parse(time.RFC3339Nano, createdAtStr)
		s.CreatedAt = t
		list = append(list, s)
	}

	var nextCursor string
	if len(list) > limit {
		last := list[limit]
		nextCursor = encodeCursor(last.CreatedAt, last.ID)
		list = list[:limit]
	}

	resp := map[string]interface{}{
		"snippets":   list,
		"nextCursor": nextCursor,
	}
	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(resp)
}

type sqlNullString struct {
	Value string
	Valid bool
}

func (n *sqlNullString) Scan(src interface{}) error {
	if src == nil {
		n.Value, n.Valid = "", false
		return nil
	}
	b, ok := src.([]byte)
	if !ok {
		return fmt.Errorf("unexpected type for sqlNullString: %T", src)
	}
	n.Value, n.Valid = string(b), true
	return nil
}

// Export handler with real AI analysis
func exportHandler(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		http.Error(w, "Method not allowed", http.StatusMethodNotAllowed)
		return
	}

	// Limit request body size
	r.Body = http.MaxBytesReader(w, r.Body, 1024) // Small request for export
	defer r.Body.Close()

	// Parse request body
	body, err := io.ReadAll(r.Body)
	if err != nil {
		logger.Error("Failed to read export request body", err)
		http.Error(w, "Failed to read request body", http.StatusBadRequest)
		return
	}

	var input map[string]interface{}
	if err := json.Unmarshal(body, &input); err != nil {
		logger.Error("Failed to parse export JSON", err)
		http.Error(w, "Invalid JSON", http.StatusBadRequest)
		return
	}

	// Validate input
	if validationErrors := ValidateExportRequest(input); validationErrors.HasErrors() {
		logger.Warn("Export validation failed", map[string]interface{}{
			"errors": validationErrors.Errors,
		})
		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(http.StatusBadRequest)
		json.NewEncoder(w).Encode(validationErrors)
		return
	}

	snippetID := getString(input, "snippet_id")
	provider := getString(input, "provider")
	options := make(map[string]interface{})
	if opts, ok := input["options"].(map[string]interface{}); ok {
		options = opts
	}

	// Get snippet from database
	row := db.QueryRow(`SELECT id, user_id, title, content, metadata, created_at FROM snippets WHERE id = ?`, snippetID)
	var s Snippet
	var createdAtStr string
	var meta sqlNullString
	if err := row.Scan(&s.ID, &s.UserID, &s.Title, &s.Content, &meta.Value, &createdAtStr); err != nil {
		if err == sql.ErrNoRows {
			logger.Warn("Snippet not found", map[string]interface{}{
				"snippet_id": snippetID,
			})
			http.Error(w, "Snippet not found", http.StatusNotFound)
			return
		}
		logger.Error("Failed to query snippet", err, map[string]interface{}{
			"snippet_id": snippetID,
		})
		http.Error(w, "Database query failed", http.StatusInternalServerError)
		return
	}

	if meta.Valid {
		s.Metadata = json.RawMessage(meta.Value)
	}
	t, _ := time.Parse(time.RFC3339Nano, createdAtStr)
	s.CreatedAt = t

	// Check if AI service is available
	availableProviders := aiService.GetAvailableProviders()
	if len(availableProviders) == 0 {
		logger.Warn("Export requested but no AI providers available", map[string]interface{}{
			"snippet_id": snippetID,
			"provider":   provider,
		})

		// Return a mock response when no AI service is available
		analysisResult := &AIAnalysisResult{
			Provider: provider,
			Summary:  fmt.Sprintf("Mock analysis for snippet %s (length: %d characters). Configure an OpenAI API key to get real AI analysis.", s.ID, len(s.Content)),
			KeyPoints: []string{
				"AI analysis not available - no API key configured",
				"Install OpenAI API key to enable real analysis",
				"Content captured successfully from chat interface",
			},
			Sentiment:  "neutral",
			Confidence: 0.5,
			Error:      "No AI provider configured",
			Metadata: map[string]interface{}{
				"snippet_id":         s.ID,
				"user_id":            s.UserID,
				"title":              s.Title,
				"created_at":         s.CreatedAt,
				"analysis_timestamp": time.Now().UTC(),
				"mock_analysis":      true,
			},
		}

		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(analysisResult)
		return
	}

	// Perform AI analysis
	analysisReq := &AIAnalysisRequest{
		Content:  s.Content,
		Provider: AIProvider(provider),
		Options:  options,
	}

	logger.Info("Starting AI analysis", map[string]interface{}{
		"snippet_id":     snippetID,
		"provider":       provider,
		"content_length": len(s.Content),
	})

	analysisResult, err := aiService.AnalyzeSnippet(r.Context(), analysisReq)
	if err != nil {
		logger.Error("AI analysis failed", err, map[string]interface{}{
			"snippet_id": snippetID,
			"provider":   provider,
		})
		http.Error(w, "AI analysis failed: "+err.Error(), http.StatusInternalServerError)
		return
	}

	// Add snippet info to result
	analysisResult.Metadata = map[string]interface{}{
		"snippet_id":         s.ID,
		"user_id":            s.UserID,
		"title":              s.Title,
		"created_at":         s.CreatedAt,
		"analysis_timestamp": time.Now().UTC(),
	}

	logger.Info("AI analysis completed", map[string]interface{}{
		"snippet_id": snippetID,
		"provider":   provider,
		"has_error":  analysisResult.Error != "",
	})

	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(analysisResult)
}
