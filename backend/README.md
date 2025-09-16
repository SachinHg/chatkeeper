# Backend (Go + SQLite) for the extension

Requirements:
- Go 1.20+
- github.com/mattn/go-sqlite3 (CGO required)

Run:
```bash
cd backend
go mod download
go run .
# Server listens on :8080
```

CORS:
- The backend allows CORS from any origin for simplicity. In production restrict allowed origins.
