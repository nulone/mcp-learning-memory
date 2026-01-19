/**
 * Core data structures for ACE Flash Memory MCP
 */

export interface Insight {
  id: string;
  title: string;
  tags: string[];
  content: string;
  helpful: number;
  harmful: number;
  created: string;
  lastUsed: string;
  sourceUrl?: string;
}

export interface Memory {
  insights: Insight[];
}

export interface IndexEntry {
  id: string;
  title: string;
  tags: string[];
  helpful: number;
  harmful: number;
  created: string;
  lastUsed: string;
  contentPreview: string;
  contentTruncated: boolean;
  sourceUrl?: string;
  trustScore: number;
  warning?: string;
}

export interface ToolResponse {
  success: boolean;
  message: string;
  data?: unknown;
}

export interface ListIndexParams {
  tags?: string[];
  minHelpful?: number;
  sortBy?: 'created' | 'lastUsed' | 'helpful';
  limit?: number;
}

export interface SearchInsightsParams {
  query: string;
  limit?: number;
}

export interface ScoredInsight extends IndexEntry {
  score: number;
}
