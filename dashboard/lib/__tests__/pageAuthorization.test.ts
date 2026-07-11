import fs from "node:fs";
import path from "node:path";
import { describe, it, expect } from "vitest";

// Every guild page must authorize on its own. The [guildId] layout also calls requireGuildAccess,
// but a layout does not gate its pages: Next renders layout and page in parallel, so the page's
// queries run regardless of what the layout decides. Authorization belongs next to the data access.
const GUILD_ROUTES = path.join(process.cwd(), "app", "dashboard", "[guildId]");

function guildPages(): string[] {
  return fs
    .readdirSync(GUILD_ROUTES, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => path.join(GUILD_ROUTES, entry.name, "page.tsx"))
    .filter((file) => fs.existsSync(file));
}

describe("guild page authorization", () => {
  it("finds the guild pages", () => {
    expect(guildPages().length).toBeGreaterThan(10);
  });

  it.each(guildPages().map((file) => [path.relative(GUILD_ROUTES, file), file]))(
    "%s authorizes the guild before reading its data",
    (_name, file) => {
      const source = fs.readFileSync(file, "utf8");

      expect(source).toContain("requireGuildPage(guildId)");
    }
  );
});
