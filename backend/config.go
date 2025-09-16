package main

import (
	"os"
	"strconv"
)

type Config struct {
	Port            string
	DatabasePath    string
	OpenAIAPIKey    string
	AnthropicAPIKey string
	DefaultProvider string
	MaxContentSize  int
	EnableLogging   bool
}

func LoadConfig() *Config {
	return &Config{
		Port:            getEnv("PORT", "8080"),
		DatabasePath:    getEnv("SNIPPETS_DB", "snippets.db"),
		OpenAIAPIKey:    getEnv("OPENAI_API_KEY", ""),
		AnthropicAPIKey: getEnv("ANTHROPIC_API_KEY", ""),
		DefaultProvider: getEnv("DEFAULT_PROVIDER", "openai"),
		MaxContentSize:  getEnvAsInt("MAX_CONTENT_SIZE", 50000),
		EnableLogging:   getEnvAsBool("ENABLE_LOGGING", true),
	}
}

func getEnv(key, defaultValue string) string {
	if value := os.Getenv(key); value != "" {
		return value
	}
	return defaultValue
}

func getEnvAsInt(key string, defaultValue int) int {
	if value := os.Getenv(key); value != "" {
		if intValue, err := strconv.Atoi(value); err == nil {
			return intValue
		}
	}
	return defaultValue
}

func getEnvAsBool(key string, defaultValue bool) bool {
	if value := os.Getenv(key); value != "" {
		if boolValue, err := strconv.ParseBool(value); err == nil {
			return boolValue
		}
	}
	return defaultValue
}

