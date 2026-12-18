import ScreenHeader from "@/components/ui/ScreenHeader";
import { ProjectCardSkeleton } from "@/components/ui/Skeletons";
import {
  ALL_CATEGORIES,
  daysLeftLabel,
  fetchMyProfile,
  fetchOpenProjectsPage,
  fetchProjectCategories,
  formatPeso,
  getErrorMessage,
  PROJECTS_PAGE_SIZE,
  type Project,
} from "@/lib/projects";
import { supabase } from "@/lib/supabase";
import { useRouter } from "expo-router";
import {
  ChevronRight,
  Inbox,
  MapPin,
  RefreshCw,
  Search,
  X,
} from "lucide-react-native";
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Animated, { FadeIn, FadeInDown } from "react-native-reanimated";
import {
  ActivityIndicator,
  FlatList,
  RefreshControl,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

const SEARCH_DEBOUNCE_MS = 300;

export default function OpportunitiesPage() {
  const [searchQuery, setSearchQuery] = useState("");
  const [debouncedQuery, setDebouncedQuery] = useState("");
  const [activeCategory, setActiveCategory] = useState(ALL_CATEGORIES);
  const [categoryOptions, setCategoryOptions] = useState<string[]>([]);
  const [categoryError, setCategoryError] = useState("");
  const [projects, setProjects] = useState<Project[]>([]);
  const [companyName, setCompanyName] = useState("");
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [hasMore, setHasMore] = useState(true);
  const [error, setError] = useState("");
  const requestIdRef = useRef(0);
  const router = useRouter();

  const resetListForNewQuery = () => {
    setLoading(true);
    setRefreshing(false);
    setLoadingMore(false);
    setHasMore(true);
    setError("");
  };

  useEffect(() => {
    const nextQuery = searchQuery.trim();
    if (nextQuery === debouncedQuery) return;

    const timer = setTimeout(() => {
      resetListForNewQuery();
      setDebouncedQuery(nextQuery);
    }, SEARCH_DEBOUNCE_MS);

    return () => {
      clearTimeout(timer);
    };
  }, [searchQuery, debouncedQuery]);

  const loadProjects = useCallback(
    async (offset: number, append: boolean) => {
      const requestId = ++requestIdRef.current;

      try {
        const { projects: page, hasMore: more } = await fetchOpenProjectsPage({
          limit: PROJECTS_PAGE_SIZE,
          offset,
          search: debouncedQuery,
          category: activeCategory,
        });

        if (requestId !== requestIdRef.current) return;

        setProjects((current) => {
          // A refresh can land while a "load more" is in flight; drop the stale
          // append rather than duplicating rows.
          if (append && current.length !== offset) return current;
          return append ? [...current, ...page] : page;
        });
        setHasMore(more);
      } catch (err) {
        if (requestId !== requestIdRef.current) return;
        if (!append) {
          setError(getErrorMessage(err, "Could not load opportunities."));
        }
      } finally {
        if (requestId !== requestIdRef.current) return;
        setLoading(false);
        setRefreshing(false);
        setLoadingMore(false);
      }
    },
    [activeCategory, debouncedQuery],
  );

  useEffect(() => {
    const requestId = ++requestIdRef.current;

    fetchOpenProjectsPage({
      limit: PROJECTS_PAGE_SIZE,
      offset: 0,
      search: debouncedQuery,
      category: activeCategory,
    })
      .then(({ projects: page, hasMore: more }) => {
        if (requestId !== requestIdRef.current) return;
        setProjects(page);
        setHasMore(more);
      })
      .catch((err) => {
        if (requestId !== requestIdRef.current) return;
        setError(getErrorMessage(err, "Could not load opportunities."));
      })
      .finally(() => {
        if (requestId !== requestIdRef.current) return;
        setLoading(false);
        setRefreshing(false);
        setLoadingMore(false);
      });

    return () => {
      requestIdRef.current += 1;
    };
  }, [activeCategory, debouncedQuery]);

  useEffect(() => {
    let active = true;

    supabase.auth
      .getUser()
      .then(({ data: { user } }) => {
        if (!user) return null;
        return fetchMyProfile(user.id);
      })
      .then((profile) => {
        if (!active || !profile) return;
        setCompanyName(
          profile.full_name?.trim() ||
            profile.email?.split("@")[0] ||
            "",
        );
      })
      .catch(() => {
        // The header name is optional; the procurement list still works.
      });

    return () => {
      active = false;
    };
  }, []);

  const loadCategories = useCallback(async () => {
    try {
      const names = await fetchProjectCategories();
      setCategoryOptions(names);
      setCategoryError("");
    } catch (err) {
      setCategoryError(
        getErrorMessage(err, "Could not load category filters."),
      );
    }
  }, []);

  useEffect(() => {
    let active = true;

    fetchProjectCategories()
      .then((names) => {
        if (!active) return;
        setCategoryOptions(names);
      })
      .catch((err) => {
        if (!active) return;
        setCategoryError(
          getErrorMessage(err, "Could not load category filters."),
        );
      });

    return () => {
      active = false;
    };
  }, []);

  const onRefresh = () => {
    setRefreshing(true);
    setHasMore(true);
    setError("");
    void loadProjects(0, false);
  };

  const loadMore = () => {
    if (loading || loadingMore || refreshing || !hasMore) return;
    setLoadingMore(true);
    void loadProjects(projects.length, true);
  };

  const categories = useMemo(
    () => [ALL_CATEGORIES, ...categoryOptions],
    [categoryOptions],
  );

  const hasActiveFilters =
    debouncedQuery.length > 0 || activeCategory !== ALL_CATEGORIES;

  const renderItem = ({ item, index }: { item: Project; index: number }) => (
    <Animated.View
      entering={FadeInDown.duration(320).delay(Math.min(index, 5) * 40)}
    >
      <TouchableOpacity
        className="overflow-hidden rounded-2xl border border-border bg-white p-4"
        style={{
          shadowColor: "#0F172A",
          shadowOffset: { width: 0, height: 1 },
          shadowOpacity: 0.03,
          shadowRadius: 3,
          elevation: 1,
        }}
        activeOpacity={0.75}
        onPress={() =>
          router.push({ pathname: "/opportunity/[id]", params: { id: item.id } })
        }
      >
        <View className="flex-row items-center justify-between gap-3">
          <View className="flex-1 flex-row items-center gap-2">
            <View className="h-1.5 w-1.5 rounded-full bg-primary" />
            <Text
              className="font-inter-bold text-[9px] uppercase tracking-[0.14em] text-secondary-foreground"
              numberOfLines={1}
            >
              {item.category}
            </Text>
          </View>
          <View className="rounded-full border border-border bg-secondary/50 px-2.5 py-1">
            <Text className="font-inter-bold text-[9px] uppercase tracking-[0.06em] text-secondary-foreground">
              {daysLeftLabel(item)}
            </Text>
          </View>
        </View>

        <Text className="font-inter-bold mt-2.5 text-[16px] leading-6 text-primary-foreground">
          {item.name}
        </Text>

        <View className="mt-3.5 flex-row items-center justify-between border-t border-border/70 pt-3">
          <View className="flex-1 flex-row items-center gap-3">
            <View className="flex-row items-center gap-1">
              <MapPin size={12} color="#94A3B8" />
              <Text
                className="font-inter-medium text-[11px] text-secondary-foreground"
                numberOfLines={1}
              >
                {item.location}
              </Text>
            </View>
            <Text className="font-inter-extrabold text-[13px] text-primary">
              {formatPeso(item.budget)}
            </Text>
          </View>
          <View className="h-7 w-7 items-center justify-center rounded-lg border border-border bg-secondary">
            <ChevronRight size={15} color="#0138A8" />
          </View>
        </View>
      </TouchableOpacity>
    </Animated.View>
  );

  return (
    <View className="flex-1 bg-background">
      <SafeAreaView className="bg-white" edges={["top"]} />

      <Animated.View entering={FadeIn.duration(350)}>
        <ScreenHeader
          eyebrow="Procurement Registry"
          title="Find contracts"
          subtitle={
            loading
              ? "Loading live procurements..."
              : `${companyName ? `${companyName} · ` : ""}${projects.length}${hasMore ? "+" : ""} open procurement${projects.length === 1 && !hasMore ? "" : "s"} from the SK portal`
          }
        />
      </Animated.View>

      <Animated.View entering={FadeInDown.delay(60).duration(400)}>
        <View className="px-6 pb-4 pt-4">
          <View className="h-12 flex-row items-center rounded-xl border border-border bg-white px-3.5">
            <Search size={17} color="#64748B" />
            <TextInput
              className="font-inter-medium ml-2.5 flex-1 text-[14px] text-primary-foreground"
              placeholder="Search project, barangay, category..."
              placeholderTextColor="#94A3B8"
              value={searchQuery}
              onChangeText={setSearchQuery}
            />
            {searchQuery.length > 0 ? (
              <TouchableOpacity onPress={() => setSearchQuery("")} hitSlop={10}>
                <X size={16} color="#94A3B8" />
              </TouchableOpacity>
            ) : null}
          </View>
        </View>
      </Animated.View>

      {categories.length > 1 ? (
        <Animated.View entering={FadeInDown.delay(100).duration(400)}>
          <View className="mb-4">
            <FlatList
              horizontal
              showsHorizontalScrollIndicator={false}
              data={categories}
              keyExtractor={(item) => item}
              contentContainerStyle={{ paddingHorizontal: 24, gap: 8 }}
              renderItem={({ item }) => (
                <TouchableOpacity
                  className={`rounded-xl border px-3.5 py-2 ${
                    activeCategory === item
                      ? "border-primary bg-primary"
                      : "border-border bg-white"
                  }`}
                  onPress={() => {
                    if (item === activeCategory) return;
                    resetListForNewQuery();
                    setActiveCategory(item);
                  }}
                  activeOpacity={0.75}
                >
                  <Text
                    className={`font-inter-bold text-[10px] uppercase tracking-[0.08em] ${
                      activeCategory === item
                        ? "text-white"
                        : "text-secondary-foreground"
                    }`}
                  >
                    {item}
                  </Text>
                </TouchableOpacity>
              )}
            />
          </View>
        </Animated.View>
      ) : null}

      {categoryError ? (
        <View className="mx-6 mb-4 rounded-2xl border border-danger/25 bg-danger/[0.06] p-4">
          <View className="flex-row items-start gap-2.5">
            <RefreshCw size={15} color="#DC2626" style={{ marginTop: 2 }} />
            <View className="flex-1">
              <Text className="font-inter-semibold text-[12px] leading-5 text-danger">
                Category filters unavailable
              </Text>
              <Text className="font-inter mt-0.5 text-[11px] leading-4 text-danger">
                {categoryError} Search and the ordinary opportunity list still
                work.
              </Text>
            </View>
          </View>
          <TouchableOpacity
            className="mt-3 self-start rounded-lg border border-danger/20 bg-white px-3.5 py-2"
            onPress={() => {
              setCategoryError("");
              void loadCategories();
            }}
            activeOpacity={0.8}
          >
            <Text className="font-inter-bold text-[10px] uppercase tracking-[0.1em] text-danger">
              Try again
            </Text>
          </TouchableOpacity>
        </View>
      ) : null}

      {error ? (
        <View className="mx-6 rounded-2xl border border-danger/25 bg-danger/[0.06] p-4">
          <View className="flex-row items-start gap-2.5">
            <RefreshCw size={15} color="#DC2626" style={{ marginTop: 2 }} />
            <Text className="font-inter-semibold flex-1 text-[12px] leading-5 text-danger">
              {error}
            </Text>
          </View>
          <TouchableOpacity
            className="mt-3 self-start rounded-lg border border-danger/20 bg-white px-3.5 py-2"
            onPress={() => {
              setError("");
              setLoading(true);
              setHasMore(true);
              void loadProjects(0, false);
            }}
            activeOpacity={0.8}
          >
            <Text className="font-inter-bold text-[10px] uppercase tracking-[0.1em] text-danger">
              Try again
            </Text>
          </TouchableOpacity>
        </View>
      ) : loading && !refreshing ? (
        <View className="gap-3 px-6">
          {[0, 1, 2, 3].map((item) => (
            <ProjectCardSkeleton key={item} />
          ))}
        </View>
      ) : (
        <FlatList
          data={projects}
          keyExtractor={(item) => item.id}
          renderItem={renderItem}
          contentContainerStyle={{ paddingHorizontal: 24, paddingBottom: 40, gap: 12 }}
          showsVerticalScrollIndicator={false}
          onEndReached={loadMore}
          onEndReachedThreshold={0.4}
          ListFooterComponent={
            loadingMore ? (
              <View className="items-center py-4">
                <ActivityIndicator color="#0138A8" />
              </View>
            ) : undefined
          }
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={onRefresh}
              tintColor="#0138A8"
              colors={["#0138A8"]}
            />
          }
          ListEmptyComponent={
            <View className="items-center px-6 py-[60px]">
              <View className="mb-3 h-12 w-12 items-center justify-center rounded-2xl border border-border bg-white">
                <Inbox size={21} color="#64748B" />
              </View>
              <Text className="font-inter-bold text-[13px] text-primary-foreground">
                No matching procurements
              </Text>
              <Text className="font-inter mt-1 text-center text-[11px] leading-4 text-secondary-foreground">
                {hasActiveFilters
                  ? "Try a different keyword or category."
                  : "No procurements are open for bidding right now."}
              </Text>
            </View>
          }
        />
      )}
    </View>
  );
}
