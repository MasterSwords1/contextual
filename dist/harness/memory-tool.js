// Both MCP servers offer memory_supersede. Only local calls own RDF receipts.
export const MEMORY_TOOL = /^(?:mcp__(?:plugin_[\w-]+_)?contextual__)?memory_(assert|supersede)$/;
