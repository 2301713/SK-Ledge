import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  from: vi.fn(),
}));

vi.mock("@/lib/supabase", () => ({
  supabase: {
    from: mocks.from,
  },
}));

import {
  ALL_CATEGORIES,
  buildProjectSearchFilter,
  fetchOpenProjectsPage,
  fetchProjectCategories,
  type ProjectRow,
} from "./projects";

const DAY_MS = 24 * 60 * 60 * 1000;
const SEARCH_COLUMNS = ["name", "location", "barangay", "category"];

function projectRow(overrides: Partial<ProjectRow> = {}): ProjectRow {
  return {
    id: "project-1",
    name: "Barangay Health Center",
    category: "Infrastructure",
    budget: "250000.00",
    status: "Approved",
    location: "Poblacion",
    barangay: "San Pascual",
    description: null,
    bid_deadline: new Date(Date.now() + 5 * DAY_MS).toISOString(),
    is_open_for_bidding: true,
    created_at: "2026-01-01T00:00:00.000Z",
    ...overrides,
  };
}

type QueryResult = { data: unknown; error: { message: string } | null };
type QueryCall = { method: string; args: unknown[] };

function createQuery(result: QueryResult) {
  const calls: QueryCall[] = [];
  const builder: Record<string, unknown> = {};

  for (const method of ["select", "eq", "not", "or", "order", "range"]) {
    builder[method] = vi.fn((...args: unknown[]) => {
      calls.push({ method, args });
      return builder;
    });
  }

  builder.then = (
    resolve: (value: QueryResult) => unknown,
    reject?: (reason: unknown) => unknown,
  ) => Promise.resolve(result).then(resolve, reject);

  return { builder, calls };
}

function useProjectsQuery(result: QueryResult) {
  const query = createQuery(result);
  mocks.from.mockReturnValue(query.builder);
  return query;
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe("buildProjectSearchFilter", () => {
  it("searches name, location, barangay, and category", () => {
    expect(buildProjectSearchFilter("health")).toBe(
      SEARCH_COLUMNS.map((column) => `${column}.ilike."%health%"`).join(","),
    );
  });

  it("returns null for blank or missing input", () => {
    expect(buildProjectSearchFilter("")).toBeNull();
    expect(buildProjectSearchFilter("   \n\t ")).toBeNull();
    expect(buildProjectSearchFilter(null)).toBeNull();
    expect(buildProjectSearchFilter(undefined)).toBeNull();
  });

  it("normalizes whitespace and control characters", () => {
    expect(buildProjectSearchFilter("  health \n\t center  ")).toContain(
      '"%health center%"',
    );
  });

  it("escapes PostgREST grammar and LIKE wildcard characters", () => {
    const pattern = String.raw`%50\\% off\\_1\\* \"quoted\" \\\\ path, (brgy).%`;

    expect(
      buildProjectSearchFilter('50% off_1* "quoted" \\ path, (brgy).'),
    ).toBe(
      SEARCH_COLUMNS.map((column) => `${column}.ilike."${pattern}"`).join(","),
    );
  });

  it("does not treat a wildcard-only search as a blank query", () => {
    const filter = buildProjectSearchFilter("%");

    expect(filter).toContain('"%\\\\%%"');
    expect(filter).not.toContain('"%%"');
  });
});

describe("fetchOpenProjectsPage", () => {
  it("applies filters before ordering and pagination", async () => {
    const row = projectRow({ id: "later-page-project" });
    const { calls } = useProjectsQuery({ data: [row], error: null });

    const result = await fetchOpenProjectsPage({
      limit: 20,
      offset: 20,
      search: "health",
      category: "Infrastructure",
    });

    expect(result.projects.map((project) => project.id)).toEqual([
      "later-page-project",
    ]);

    const methods = calls.map((call) => call.method);
    expect(methods).toEqual([
      "select",
      "eq",
      "eq",
      "not",
      "or",
      "eq",
      "order",
      "order",
      "range",
    ]);

    expect(calls[1].args).toEqual(["status", "Approved"]);
    expect(calls[2].args).toEqual(["is_open_for_bidding", true]);
    expect(calls[3].args).toEqual(["bid_deadline", "is", null]);
    expect(calls[4].args[0]).toBe(buildProjectSearchFilter("health"));
    expect(calls[5].args).toEqual(["category", "Infrastructure"]);
    expect(calls[6].args).toEqual([
      "bid_deadline",
      { ascending: true, nullsFirst: false },
    ]);
    expect(calls[7].args).toEqual(["id", { ascending: true }]);
    expect(calls[8].args).toEqual([20, 40]);
  });

  it("keeps the ordinary query when search and category are empty", async () => {
    const { calls } = useProjectsQuery({
      data: [projectRow()],
      error: null,
    });

    await fetchOpenProjectsPage({
      search: "   ",
      category: ALL_CATEGORIES,
    });

    expect(calls.some((call) => call.method === "or")).toBe(false);
    expect(
      calls.some(
        (call) => call.method === "eq" && call.args[0] === "category",
      ),
    ).toBe(false);
    expect(calls.find((call) => call.method === "range")?.args).toEqual([
      0,
      20,
    ]);
  });

  it("uses the filtered offset and reports more rows from the database", async () => {
    const rows = Array.from({ length: 21 }, (_, index) =>
      projectRow({ id: `project-${index}` }),
    );
    const { calls } = useProjectsQuery({ data: rows, error: null });

    const result = await fetchOpenProjectsPage({
      offset: 40,
      search: "center",
      category: "Education",
    });

    expect(result.projects).toHaveLength(20);
    expect(result.hasMore).toBe(true);
    expect(calls.find((call) => call.method === "range")?.args).toEqual([
      40,
      60,
    ]);
  });

  it("reports no more rows when the extra row is missing", async () => {
    useProjectsQuery({ data: [projectRow()], error: null });

    const result = await fetchOpenProjectsPage({ limit: 20, offset: 0 });

    expect(result.projects).toHaveLength(1);
    expect(result.hasMore).toBe(false);
  });

  it("throws the Supabase error message", async () => {
    useProjectsQuery({
      data: null,
      error: { message: "permission denied" },
    });

    await expect(fetchOpenProjectsPage()).rejects.toThrow("permission denied");
  });
});

describe("fetchProjectCategories", () => {
  it("loads project categories from the shared catalog", async () => {
    const { calls } = useProjectsQuery({
      data: [
        { name: "Infrastructure" },
        { name: " Education " },
        { name: "Infrastructure" },
        { name: "   " },
      ],
      error: null,
    });

    await expect(fetchProjectCategories()).resolves.toEqual([
      "Education",
      "Infrastructure",
    ]);

    expect(mocks.from).toHaveBeenCalledWith("categories");
    expect(calls.map((call) => call.method)).toEqual([
      "select",
      "eq",
      "order",
    ]);
    expect(calls[0].args).toEqual(["name"]);
    expect(calls[1].args).toEqual(["kind", "project"]);
    expect(calls[2].args).toEqual(["name", { ascending: true }]);
  });

  it("throws the Supabase error message when categories fail", async () => {
    useProjectsQuery({
      data: null,
      error: { message: "catalog offline" },
    });

    await expect(fetchProjectCategories()).rejects.toThrow("catalog offline");
  });
});
