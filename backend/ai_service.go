package main

import (
	"context"
	"encoding/json"
	"fmt"
	"log"
	"time"

	"github.com/sashabaranov/go-openai"
)

type AIProvider string

const (
	OpenAI AIProvider = "openai"
)

type AIAnalysisRequest struct {
	Content  string                 `json:"content"`
	Provider AIProvider             `json:"provider"`
	Options  map[string]interface{} `json:"options"`
}

type AIAnalysisResult struct {
	Provider    string                 `json:"provider"`
	Summary     string                 `json:"summary"`
	KeyPoints   []string               `json:"key_points,omitempty"`
	Sentiment   string                 `json:"sentiment,omitempty"`
	Confidence  float64                `json:"confidence,omitempty"`
	RawResponse interface{}            `json:"raw_response,omitempty"`
	Error       string                 `json:"error,omitempty"`
	Metadata    map[string]interface{} `json:"metadata,omitempty"`
}

type AIService struct {
	openaiClient *openai.Client
	config       *Config
}

func NewAIService(config *Config) *AIService {
	service := &AIService{
		config: config,
	}

	if config.OpenAIAPIKey != "" && config.OpenAIAPIKey != "test" {
		service.openaiClient = openai.NewClient(config.OpenAIAPIKey)
	}

	return service
}

func (s *AIService) AnalyzeSnippet(ctx context.Context, req *AIAnalysisRequest) (*AIAnalysisResult, error) {
	// Validate content size
	if len(req.Content) > s.config.MaxContentSize {
		return &AIAnalysisResult{
			Error: fmt.Sprintf("Content too large: %d bytes (max: %d)", len(req.Content), s.config.MaxContentSize),
		}, nil
	}

	// Truncate content if needed for API limits
	content := req.Content
	if len(content) > 100000 { // Conservative limit for most APIs
		content = content[:100000] + "... [truncated]"
	}

	switch req.Provider {
	case OpenAI:
		return s.analyzeWithOpenAI(ctx, content, req.Options)
	default:
		return &AIAnalysisResult{
			Error: fmt.Sprintf("Unsupported provider: %s", req.Provider),
		}, nil
	}
}

func (s *AIService) analyzeWithOpenAI(ctx context.Context, content string, options map[string]interface{}) (*AIAnalysisResult, error) {
	if s.openaiClient == nil || s.config.OpenAIAPIKey == "" {
		return &AIAnalysisResult{
			Error: "No AI provider configured",
		}, nil
	}

	prompt := s.buildAnalysisPrompt(content)

	req := openai.ChatCompletionRequest{
		Model: openai.GPT4,
		Messages: []openai.ChatCompletionMessage{
			{
				Role:    openai.ChatMessageRoleSystem,
				Content: "You are an AI assistant that analyzes chat conversations and provides insights. Respond with a JSON object containing summary, key_points (array), sentiment, and confidence (0-1).",
			},
			{
				Role:    openai.ChatMessageRoleUser,
				Content: prompt,
			},
		},
		Temperature: 0.3,
		MaxTokens:   1000,
	}

	resp, err := s.openaiClient.CreateChatCompletion(ctx, req)
	if err != nil {
		log.Printf("OpenAI API error: %v", err)
		return &AIAnalysisResult{
			Error: fmt.Sprintf("OpenAI API error: %v", err),
		}, nil
	}

	if len(resp.Choices) == 0 {
		return &AIAnalysisResult{
			Error: "No response from OpenAI",
		}, nil
	}

	// Parse the JSON response
	var result AIAnalysisResult
	responseText := resp.Choices[0].Message.Content

	// Try to parse as JSON first
	if err := json.Unmarshal([]byte(responseText), &result); err != nil {
		// If JSON parsing fails, create a simple result
		result = AIAnalysisResult{
			Summary:    responseText,
			KeyPoints:  []string{},
			Sentiment:  "neutral",
			Confidence: 0.8,
		}
	}

	result.Provider = "openai"
	result.RawResponse = resp
	result.Metadata = map[string]interface{}{
		"model":      resp.Model,
		"usage":      resp.Usage,
		"created_at": time.Now().UTC(),
	}

	return &result, nil
}

func (s *AIService) buildAnalysisPrompt(content string) string {
	return fmt.Sprintf(`Please analyze the following chat conversation and provide insights in JSON format:

Content:
%s

Please provide:
1. A concise summary (2-3 sentences)
2. Key points as an array of strings
3. Overall sentiment (positive, negative, neutral)
4. Confidence level (0-1)

Format your response as JSON with these exact keys: summary, key_points, sentiment, confidence`, content)
}

func (s *AIService) GetAvailableProviders() []string {
	providers := []string{}
	if s.openaiClient != nil && s.config.OpenAIAPIKey != "" {
		providers = append(providers, "openai")
	}
	return providers
}
