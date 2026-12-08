import type { McpGateway } from './client'

const DEVICE_ID = /"(?:deviceId|device_id)"\s*:\s*"([^"]+)"/g

/**
 * Device ids in list_devices text. FastMCP sends a returned list as one text block per item, which the
 * client joins with newlines, so the text is one JSON object, several, or an array: match the field instead
 * of parsing the whole.
 */
export function parseDeviceIds(text: string): string[] {
  return [...text.matchAll(DEVICE_ID)].map((m) => m[1] as string)
}

/** The device ids on the MCP account; empty when the MCP is down or list_devices fails. */
export async function listDeviceIds(mcp: McpGateway): Promise<string[]> {
  try {
    const res = await mcp.callTool('list_devices', {})
    return res.isError ? [] : parseDeviceIds(res.text)
  } catch {
    return []
  }
}
