package main

import (
	"encoding/json"
	"fmt"
	"regexp"
	"strings"
	"unicode/utf8"
)

// ValidateSnippetInput validates the input for creating a snippet
func ValidateSnippetInput(input map[string]interface{}) *ValidationErrors {
	errors := &ValidationErrors{}

	// Validate content (required)
	if content, ok := input["content"].(string); !ok || strings.TrimSpace(content) == "" {
		errors.Add("content", "Content is required and cannot be empty", "")
	} else if utf8.RuneCountInString(content) > 1000000 { // 1MB limit
		errors.Add("content", "Content is too large (max 1MB)", "")
	}

	// Validate user_id (optional but if provided, should be reasonable)
	if userID, ok := input["user_id"].(string); ok && userID != "" {
		if len(userID) > 255 {
			errors.Add("user_id", "User ID is too long (max 255 characters)", userID)
		}
		// Check for valid characters (alphanumeric, dash, underscore)
		if matched, _ := regexp.MatchString(`^[a-zA-Z0-9_-]+$`, userID); !matched {
			errors.Add("user_id", "User ID contains invalid characters", userID)
		}
	}

	// Validate title (optional but if provided, should be reasonable)
	if title, ok := input["title"].(string); ok && title != "" {
		if len(title) > 500 {
			errors.Add("title", "Title is too long (max 500 characters)", title)
		}
	}

	// Validate metadata (optional but if provided, should be valid JSON)
	if metadata, ok := input["metadata"]; ok && metadata != nil {
		if metadataStr, ok := metadata.(string); ok {
			var temp interface{}
			if err := json.Unmarshal([]byte(metadataStr), &temp); err != nil {
				errors.Add("metadata", "Metadata must be valid JSON", metadataStr)
			}
		} else if metadataMap, ok := metadata.(map[string]interface{}); ok {
			// Convert to JSON string to validate
			if _, err := json.Marshal(metadataMap); err != nil {
				errors.Add("metadata", "Metadata must be serializable to JSON", "")
			}
		}
	}

	return errors
}

// ValidateExportRequest validates the input for export requests
func ValidateExportRequest(input map[string]interface{}) *ValidationErrors {
	errors := &ValidationErrors{}

	// Validate snippet_id (required)
	if snippetID, ok := input["snippet_id"].(string); !ok || strings.TrimSpace(snippetID) == "" {
		errors.Add("snippet_id", "Snippet ID is required", "")
	} else if len(snippetID) > 255 {
		errors.Add("snippet_id", "Snippet ID is too long", snippetID)
	}

	// Validate provider (required)
	if provider, ok := input["provider"].(string); !ok || strings.TrimSpace(provider) == "" {
		errors.Add("provider", "Provider is required", "")
	} else {
		validProviders := []string{"openai"}
		valid := false
		for _, validProvider := range validProviders {
			if provider == validProvider {
				valid = true
				break
			}
		}
		if !valid {
			errors.Add("provider", "Provider must be: openai", provider)
		}
	}

	// Validate options (optional but if provided, should be reasonable)
	if options, ok := input["options"].(map[string]interface{}); ok {
		if len(options) > 50 {
			errors.Add("options", "Too many options provided (max 50)", "")
		}
		// Check for reasonable option values
		for key, value := range options {
			if len(key) > 100 {
				errors.Add("options", "Option key too long", key)
			}
			if valueStr, ok := value.(string); ok && len(valueStr) > 1000 {
				errors.Add("options", "Option value too long", key)
			}
		}
	}

	return errors
}

// SanitizeString removes potentially dangerous characters from strings
func SanitizeString(input string) string {
	// Remove null bytes and control characters
	input = strings.ReplaceAll(input, "\x00", "")
	input = strings.ReplaceAll(input, "\r", "")
	
	// Limit length
	if len(input) > 10000 {
		input = input[:10000] + "... [truncated]"
	}
	
	return strings.TrimSpace(input)
}

// ValidateContentSize checks if content is within acceptable limits
func ValidateContentSize(content string, maxSize int) error {
	if len(content) > maxSize {
		return fmt.Errorf("content size %d exceeds maximum allowed size %d", len(content), maxSize)
	}
	return nil
}
