package main

import (
	"encoding/json"
	"fmt"
	"os"
	"time"
)

type LogLevel string

const (
	DEBUG LogLevel = "DEBUG"
	INFO  LogLevel = "INFO"
	WARN  LogLevel = "WARN"
	ERROR LogLevel = "ERROR"
)

type LogEntry struct {
	Level     LogLevel              `json:"level"`
	Timestamp time.Time             `json:"timestamp"`
	Message   string                `json:"message"`
	Fields    map[string]interface{} `json:"fields,omitempty"`
	Error     string                `json:"error,omitempty"`
}

type Logger struct {
	enabled bool
}

func NewLogger(enabled bool) *Logger {
	return &Logger{enabled: enabled}
}

func (l *Logger) Debug(msg string, fields ...map[string]interface{}) {
	l.log(DEBUG, msg, nil, fields...)
}

func (l *Logger) Info(msg string, fields ...map[string]interface{}) {
	l.log(INFO, msg, nil, fields...)
}

func (l *Logger) Warn(msg string, fields ...map[string]interface{}) {
	l.log(WARN, msg, nil, fields...)
}

func (l *Logger) Error(msg string, err error, fields ...map[string]interface{}) {
	l.log(ERROR, msg, err, fields...)
}

func (l *Logger) log(level LogLevel, msg string, err error, fields ...map[string]interface{}) {
	if !l.enabled {
		return
	}

	entry := LogEntry{
		Level:     level,
		Timestamp: time.Now().UTC(),
		Message:   msg,
		Fields:    make(map[string]interface{}),
	}

	if err != nil {
		entry.Error = err.Error()
	}

	// Merge fields
	for _, fieldMap := range fields {
		for k, v := range fieldMap {
			entry.Fields[k] = v
		}
	}

	// Output as JSON for structured logging
	jsonData, _ := json.Marshal(entry)
	fmt.Fprintf(os.Stderr, "%s\n", jsonData)
}

// HTTP error response structure
type HTTPError struct {
	Error   string `json:"error"`
	Code    string `json:"code,omitempty"`
	Details string `json:"details,omitempty"`
}

func NewHTTPError(message, code, details string) *HTTPError {
	return &HTTPError{
		Error:   message,
		Code:    code,
		Details: details,
	}
}

// Validation error structure
type ValidationError struct {
	Field   string `json:"field"`
	Message string `json:"message"`
	Value   string `json:"value,omitempty"`
}

type ValidationErrors struct {
	Errors []ValidationError `json:"errors"`
}

func (ve *ValidationErrors) Add(field, message, value string) {
	ve.Errors = append(ve.Errors, ValidationError{
		Field:   field,
		Message: message,
		Value:   value,
	})
}

func (ve *ValidationErrors) HasErrors() bool {
	return len(ve.Errors) > 0
}
