import { describe, expect, it } from 'vitest'
import { listDeviceIds, parseDeviceIds } from '../src/mcp/devices'
import type { McpGateway, McpToolResult } from '../src/mcp/client'

function mcpReturning(result: McpToolResult | Error): McpGateway {
  return {
    listTools: async () => [],
    callTool: async () => {
      if (result instanceof Error) throw result
      return result
    },
  }
}

describe('parseDeviceIds', () => {
  it('reads one device object, as FastMCP sends a one-item list', () => {
    expect(parseDeviceIds('{\n  "id": "6b16",\n  "deviceId": "ESP32S3_Zone1",\n  "name": "Zone1"\n}')).toEqual(['ESP32S3_Zone1'])
  })

  it('reads several objects joined by newlines and a plain JSON array', () => {
    expect(parseDeviceIds('{"deviceId":"a"}\n{"deviceId":"b"}')).toEqual(['a', 'b'])
    expect(parseDeviceIds('[{"device_id":"a"},{"device_id":"b"}]')).toEqual(['a', 'b'])
  })

  it('returns nothing for text without device ids', () => {
    expect(parseDeviceIds('(không có dữ liệu)')).toEqual([])
  })
})

describe('listDeviceIds', () => {
  it('returns the ids list_devices reports', async () => {
    expect(await listDeviceIds(mcpReturning({ text: '{"deviceId":"z1"}', isError: false }))).toEqual(['z1'])
  })

  it('returns nothing when list_devices fails or the MCP is down', async () => {
    expect(await listDeviceIds(mcpReturning({ text: '{"deviceId":"z1"}', isError: true }))).toEqual([])
    expect(await listDeviceIds(mcpReturning(new Error('fetch failed')))).toEqual([])
  })
})
