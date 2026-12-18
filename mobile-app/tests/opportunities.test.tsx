import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import OpportunitiesPage from "@/app/(tabs)/opportunities";
import type { Project } from "@/lib/projects";

const mocks = vi.hoisted(() => ({
  fetchOpenProjectsPage: vi.fn(),
  fetchProjectCategories: vi.fn(),
  fetchMyProfile: vi.fn(),
  getUser: vi.fn(),
  push: vi.fn(),
}));

vi.mock("@/lib/projects", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/projects")>();
  return {
    ...actual,
    fetchOpenProjectsPage: mocks.fetchOpenProjectsPage,
    fetchProjectCategories: mocks.fetchProjectCategories,
    fetchMyProfile: mocks.fetchMyProfile,
  };
});

vi.mock("@/lib/supabase", () => ({
  supabase: {
    auth: {
      getUser: mocks.getUser,
    },
  },
}));

vi.mock("expo-router", () => ({
  useRouter: () => ({ push: mocks.push }),
}));

vi.mock("lucide-react-native", () => {
  const Stub = () => null;
  return {
    ChevronRight: Stub,
    Inbox: Stub,
    MapPin: Stub,
    RefreshCw: Stub,
    Search: Stub,
    X: Stub,
  };
});

vi.mock("react-native-reanimated", async () => {
  const ReactModule = await import("react");
  const { View } = await import("react-native");
  const animation = {
    duration: () => animation,
    delay: () => animation,
  };
  const AnimatedView = ({
    children,
    ...props
  }: {
    children?: React.ReactNode;
  }) =>
    ReactModule.createElement(
      View,
      props as React.ComponentProps<typeof View>,
      children,
    );
  return {
    __esModule: true,
    default: { View: AnimatedView },
    FadeIn: animation,
    FadeInDown: animation,
  };
});

vi.mock("react-native-safe-area-context", async () => {
  const ReactModule = await import("react");
  const { View } = await import("react-native");
  return {
    SafeAreaView: ({
      children,
      ...props
    }: {
      children?: React.ReactNode;
    }) =>
      ReactModule.createElement(
        View,
        props as React.ComponentProps<typeof View>,
        children,
      ),
  };
});

vi.mock("@/components/ui/ScreenHeader", async () => {
  const ReactModule = await import("react");
  const { Text } = await import("react-native");
  return {
    default: ({ title, subtitle }: { title: string; subtitle?: string }) =>
      ReactModule.createElement(Text, null, `${title} ${subtitle ?? ""}`),
  };
});

vi.mock("@/components/ui/Skeletons", () => ({
  ProjectCardSkeleton: () => null,
}));

function project(overrides: Partial<Project> = {}): Project {
  return {
    id: "project-1",
    name: "Health Center",
    category: "General",
    location: "Poblacion, San Pascual",
    description: "",
    budget: 250000,
    deadline: new Date(Date.now() + 5 * 24 * 60 * 60 * 1000).toISOString(),
    createdAt: "2026-01-01T00:00:00.000Z",
    status: "Approved",
    acceptingBids: true,
    daysLeft: 5,
    winningBidder: null,
    ...overrides,
  };
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

beforeEach(() => {
  mocks.fetchOpenProjectsPage.mockResolvedValue({
    projects: [project()],
    hasMore: false,
  });
  mocks.fetchProjectCategories.mockResolvedValue(["Education", "Infrastructure"]);
  mocks.fetchMyProfile.mockResolvedValue(null);
  mocks.getUser.mockResolvedValue({ data: { user: { id: "vendor-1" } } });
});

afterEach(() => {
  vi.clearAllMocks();
});

describe("OpportunitiesPage", () => {
  it("loads the first page with server filters", async () => {
    render(<OpportunitiesPage />);

    expect(await screen.findByText("Health Center")).toBeTruthy();
    expect(mocks.fetchOpenProjectsPage).toHaveBeenCalledWith({
      limit: 20,
      offset: 0,
      search: "",
      category: "All",
    });
    expect(await screen.findByText("Education")).toBeTruthy();
  });

  it("debounces keyword input and requests server-side search", async () => {
    render(<OpportunitiesPage />);
    await screen.findByText("Health Center");

    mocks.fetchOpenProjectsPage.mockClear();
    mocks.fetchOpenProjectsPage.mockResolvedValue({
      projects: [project({ id: "p2", name: "Education Center" })],
      hasMore: false,
    });

    fireEvent.change(
      screen.getByPlaceholderText("Search project, barangay, category..."),
      { target: { value: "education" } },
    );

    expect(mocks.fetchOpenProjectsPage).not.toHaveBeenCalled();

    await waitFor(
      () => {
        expect(mocks.fetchOpenProjectsPage).toHaveBeenCalledWith({
          limit: 20,
          offset: 0,
          search: "education",
          category: "All",
        });
      },
      { timeout: 1000 },
    );
    expect(await screen.findByText("Education Center")).toBeTruthy();
  });

  it("sends the selected category to the server query", async () => {
    render(<OpportunitiesPage />);
    await screen.findByText("Education");

    mocks.fetchOpenProjectsPage.mockClear();
    mocks.fetchOpenProjectsPage.mockResolvedValue({
      projects: [project({ id: "p2", name: "School Supplies" })],
      hasMore: false,
    });

    fireEvent.click(screen.getByText("Education"));

    await waitFor(() => {
      expect(mocks.fetchOpenProjectsPage).toHaveBeenCalledWith({
        limit: 20,
        offset: 0,
        search: "",
        category: "Education",
      });
    });
    expect(await screen.findByText("School Supplies")).toBeTruthy();
  });

  it("ignores an older response that arrives after a newer one", async () => {
    render(<OpportunitiesPage />);
    await screen.findByText("Health Center");

    mocks.fetchOpenProjectsPage.mockClear();
    const first = deferred<{ projects: Project[]; hasMore: boolean }>();
    const second = deferred<{ projects: Project[]; hasMore: boolean }>();
    mocks.fetchOpenProjectsPage
      .mockReturnValueOnce(first.promise)
      .mockReturnValueOnce(second.promise);

    const input = screen.getByPlaceholderText(
      "Search project, barangay, category...",
    );
    fireEvent.change(input, { target: { value: "first" } });

    await waitFor(
      () => {
        expect(mocks.fetchOpenProjectsPage).toHaveBeenCalledTimes(1);
      },
      { timeout: 1000 },
    );

    fireEvent.change(input, { target: { value: "second" } });

    await waitFor(
      () => {
        expect(mocks.fetchOpenProjectsPage).toHaveBeenCalledTimes(2);
      },
      { timeout: 1000 },
    );

    await act(async () => {
      second.resolve({
        projects: [project({ id: "p2", name: "Second Result" })],
        hasMore: false,
      });
    });
    expect(await screen.findByText("Second Result")).toBeTruthy();

    await act(async () => {
      first.resolve({
        projects: [project({ id: "p3", name: "First Result" })],
        hasMore: false,
      });
    });

    expect(screen.getByText("Second Result")).toBeTruthy();
    expect(screen.queryByText("First Result")).toBeNull();
  });

  it("shows a category catalog error and keeps the opportunity list usable", async () => {
    mocks.fetchProjectCategories.mockRejectedValue(new Error("Catalog offline"));

    render(<OpportunitiesPage />);

    expect(await screen.findByText("Category filters unavailable")).toBeTruthy();
    expect(await screen.findByText(/Catalog offline/)).toBeTruthy();
    expect(await screen.findByText("Health Center")).toBeTruthy();
    expect(screen.queryByText("No matching procurements")).toBeNull();
  });

  it("shows the filter hint when a filtered search has no results", async () => {
    render(<OpportunitiesPage />);
    await screen.findByText("Health Center");

    mocks.fetchOpenProjectsPage.mockClear();
    mocks.fetchOpenProjectsPage.mockResolvedValue({
      projects: [],
      hasMore: false,
    });

    fireEvent.change(
      screen.getByPlaceholderText("Search project, barangay, category..."),
      { target: { value: "no-such-contract" } },
    );

    expect(await screen.findByText("No matching procurements")).toBeTruthy();
    expect(
      screen.getByText("Try a different keyword or category."),
    ).toBeTruthy();
    expect(
      screen.queryByText("No procurements are open for bidding right now."),
    ).toBeNull();
  });
});
