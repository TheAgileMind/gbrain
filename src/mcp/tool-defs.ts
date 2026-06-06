import type { Operation, ParamDef } from '../core/operations.ts';

export interface McpToolDef {
  name: string;
  description: string;
  inputSchema: {
    type: 'object';
    properties: Record<string, unknown>;
    required: string[];
  };
}

/**
 * Convert a single ParamDef to a JSON Schema fragment. Recursive on `items`.
 *
 * Single source of truth for ParamDef→JSON Schema mapping. Consumed by:
 * - buildToolDefs (stdio MCP server.ts via tool-defs.ts)
 * - serve-http.ts tools/list handler (HTTP MCP path)
 * - brain-allowlist.ts paramsToInputSchema (subagent tool registry)
 *
 * The three call sites previously each had their own inline destructure that
 * drifted from each other (live HTTP MCP path dropped `items` entirely in
 * v0.32 PR review). Centralizing here closes the bug class at the
 * architecture level instead of patching one site at a time.
 *
 * Key ordering (type, description, enum, default, items) is intentional —
 * matches the pre-v0.34 inline mappers so JSON.stringify output stays
 * byte-stable for the byte-equality regression test.
 */
export function paramDefToSchema(p: ParamDef): Record<string, unknown> {
  return {
    type: p.type === 'array' ? 'array' : p.type,
    ...(p.description ? { description: p.description } : {}),
    ...(p.enum ? { enum: p.enum } : {}),
    ...(p.default !== undefined ? { default: p.default } : {}),
    ...(p.items ? { items: paramDefToSchema(p.items) } : {}),
  };
}

export const DEFAULT_STDIO_MCP_READ_TOOL_NAMES = [
  'search',
  'query',
  'get_page',
  'list_pages',
] as const;

export function buildDefaultStdioMcpOperations(ops: Operation[]): Operation[] {
  const byName = new Map(ops.map(op => [op.name, op]));
  return DEFAULT_STDIO_MCP_READ_TOOL_NAMES.map((name) => {
    const op = byName.get(name);
    if (!op) throw new Error(`Default stdio MCP tool ${name} is missing from operations`);
    if (op.mutating || op.localOnly || op.scope !== 'read') {
      throw new Error(`Default stdio MCP tool ${name} must be read-scope, non-mutating, and remote-callable`);
    }
    return op;
  });
}

const DEFAULT_STDIO_MCP_DESCRIPTION_PREFIX =
  'GBrain MCP read-only agent-memory corpus tool for startup-brain retrieval. ';

export function buildDefaultStdioMcpToolDefs(ops: Operation[]): McpToolDef[] {
  return buildToolDefs(buildDefaultStdioMcpOperations(ops)).map(def => ({
    ...def,
    description: `${DEFAULT_STDIO_MCP_DESCRIPTION_PREFIX}${def.description}`,
  }));
}

export function buildToolDefs(ops: Operation[]): McpToolDef[] {
  return ops.map(op => ({
    name: op.name,
    description: op.description,
    inputSchema: {
      type: 'object' as const,
      properties: Object.fromEntries(
        Object.entries(op.params).map(([k, v]) => [k, paramDefToSchema(v)]),
      ),
      required: Object.entries(op.params)
        .filter(([, v]) => v.required)
        .map(([k]) => k),
    },
  }));
}
