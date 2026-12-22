import { describe, expect, it } from "vitest";
import { McpServer } from "@modelcontextprotocol/server";
import { registerTools } from "./mcp-tools";

describe("AI connector tools", () => {
  it("registers every tool, with no tool that deletes for good or reads documents", () => {
    const server = new McpServer({ name: "test", version: "0" });
    const names: string[] = [];
    const orig = server.registerTool.bind(server);
    (server as unknown as { registerTool: typeof orig }).registerTool = ((name: string, ...rest: unknown[]) => {
      names.push(name);
      return (orig as (...a: unknown[]) => unknown)(name, ...rest);
    }) as typeof orig;
    registerTools(server);
    expect(names).toEqual(expect.arrayContaining(["get_tenant", "record_payment", "move_out", "delete_item", "restore_item", "set_dues_from_before"]));
    expect(names.some((n) => /purge|forever|document/.test(n))).toBe(false);
  });
});
