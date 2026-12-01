"use client";

import LogoLoader from "@/components/LogoLoader";
import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import SideBar from "@/components/dashboard/SideBar";
import TopBar from "@/components/dashboard/ui/TopBar";
import PageHeader from "@/components/dashboard/ui/PageHeader";
import { Card, CardHeader } from "@/components/dashboard/ui/Card";
import Select from "@/components/ui/Select";
import { supabase } from "@/lib/supabase";
import { useAuthStore } from "@/lib/useAuthStore";
import { useToast } from "@/lib/useToast";
import {
  BATANGAS_BARANGAY_IDENTITIES,
  BATANGAS_MUNICIPALITIES,
} from "@/lib/batangasBarangays";
import {
  BATANGAS_DISTRICT_NUMBERS,
  districtForMunicipality,
} from "@/lib/batangasDistricts";
import {
  Building2,
  ChevronLeft,
  ChevronRight,
  Loader2,
  MapPin,
  Plus,
  Trash2,
} from "lucide-react";

const PAGE_SIZE = 10;

interface BarangayRow {
  id: number;
  name: string;
  municipality: string | null;
  province: string | null;
  district: number | null;
  created_at: string | null;
}

interface DisplayBarangay {
  key: string;
  row: BarangayRow | null;
  name: string;
  municipality: string;
  district: number | null;
  isBuiltIn: boolean;
}

export default function AdminBarangaysPage() {
  const router = useRouter();
  const toast = useToast();
  const {
    currentUser,
    isLoading,
    setCurrentUser,
    setIsLoading,
    setUserProfile,
  } = useAuthStore();

  const [rows, setRows] = useState<BarangayRow[]>([]);
  const [name, setName] = useState("");
  const [municipality, setMunicipality] = useState("");
  const [district, setDistrict] = useState("");
  const [districtFilter, setDistrictFilter] = useState<"all" | number>("all");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [isSaving, setIsSaving] = useState(false);
  const [removingId, setRemovingId] = useState<number | null>(null);
  const authAttemptedRef = useRef(false);

  useEffect(() => {
    const loadUser = async () => {
      try {
        const {
          data: { user },
          error: authError,
        } = await supabase.auth.getUser();

        if (authError || !user) {
          router.push("/login");
          return;
        }

        const { data: profileData, error: profileError } = await supabase
          .from("profiles")
          .select(
            "id, username, full_name, role_type, barangay, email, approval_status",
          )
          .eq("id", user.id)
          .single();

        if (profileError || !profileData) {
          router.push("/login");
          return;
        }

        if (profileData.role_type !== "Admin") {
          router.push("/unauthorized");
          return;
        }

        const profile = {
          id: profileData.id,
          username: profileData.username,
          full_name: profileData.full_name || profileData.username,
          role_type: profileData.role_type,
          barangay: profileData.barangay || "N/A",
          email: profileData.email,
          approval_status: profileData.approval_status,
        };

        setCurrentUser(profile);
        setUserProfile(profile);

        const { data: barangayRows, error: barangaysError } = await supabase
          .from("barangays")
          .select("id, name, municipality, province, district, created_at")
          .order("name", { ascending: true });

        if (barangaysError) throw barangaysError;
        setRows((barangayRows ?? []) as BarangayRow[]);
      } catch (error) {
        console.error("Failed to load barangays", error);
        toast.error("Could not load the barangay registry.");
      } finally {
        setIsLoading(false);
      }
    };

    if (!authAttemptedRef.current) {
      authAttemptedRef.current = true;
      loadUser();
    }
  }, [router, setCurrentUser, setIsLoading, setUserProfile, toast]);

  // The built-in Batangas registry already works system-wide; show it next to
  // admin-registered barangays so the full catalog is visible in one place.
  const allBarangays = useMemo<DisplayBarangay[]>(() => {
    const builtIn: DisplayBarangay[] = BATANGAS_BARANGAY_IDENTITIES.map(
      (identity) => ({
        key: `builtin-${identity.canonical}`,
        row: null,
        name: identity.barangay,
        municipality: identity.municipality,
        district: districtForMunicipality(identity.municipality),
        isBuiltIn: true,
      }),
    );

    const registered: DisplayBarangay[] = rows.map((row) => ({
      key: `registered-${row.id}`,
      row,
      name: row.name,
      municipality: row.municipality || "—",
      district: row.district,
      isBuiltIn: false,
    }));

    return [...builtIn, ...registered].sort((a, b) =>
      `${a.name}, ${a.municipality}`.localeCompare(
        `${b.name}, ${b.municipality}`,
      ),
    );
  }, [rows]);

  const filteredRows = useMemo(() => {
    const term = search.trim().toLowerCase();

    return allBarangays.filter((row) => {
      const matchesDistrict =
        districtFilter === "all" || row.district === districtFilter;
      const matchesSearch =
        !term ||
        `${row.name} ${row.municipality}`.toLowerCase().includes(term);
      return matchesDistrict && matchesSearch;
    });
  }, [allBarangays, districtFilter, search]);

  const totalPages = Math.max(1, Math.ceil(filteredRows.length / PAGE_SIZE));
  const currentPage = Math.min(page, totalPages);
  const visibleRows = filteredRows.slice(
    (currentPage - 1) * PAGE_SIZE,
    currentPage * PAGE_SIZE,
  );

  const handleMunicipalityChange = (value: string) => {
    setMunicipality(value);
    const suggested = districtForMunicipality(value);
    if (suggested) {
      setDistrict(String(suggested));
    }
  };

  const handleAdd = async () => {
    const trimmedName = name.trim();
    const trimmedMunicipality = municipality.trim();

    if (!trimmedName || !trimmedMunicipality) {
      toast.error("Enter the barangay name and choose its municipality.");
      return;
    }

    const districtValue = district ? Number(district) : null;

    const isBuiltIn = BATANGAS_BARANGAY_IDENTITIES.some(
      (identity) =>
        identity.barangay.toLowerCase() === trimmedName.toLowerCase() &&
        identity.municipality.toLowerCase() ===
          trimmedMunicipality.toLowerCase(),
    );
    const existing =
      isBuiltIn ||
      rows.some(
        (row) =>
          row.name.trim().toLowerCase() === trimmedName.toLowerCase() &&
          (row.municipality ?? "").trim().toLowerCase() ===
            trimmedMunicipality.toLowerCase(),
      );

    if (existing) {
      toast.error("That barangay is already in the registry.");
      return;
    }

    setIsSaving(true);
    try {
      const { data, error } = await supabase
        .from("barangays")
        .insert({
          name: trimmedName,
          municipality: trimmedMunicipality,
          province: "Batangas",
          district: districtValue,
        })
        .select("id, name, municipality, province, district, created_at")
        .single();

      if (error) throw error;

      setRows((prev) => [...prev, data as BarangayRow]);
      setName("");
      toast.success(`${trimmedName} is now available in the completion profile.`);
    } catch (error) {
      console.error("Failed to register barangay", error);
      toast.error(
        error instanceof Error
          ? error.message
          : "Could not register the barangay.",
      );
    } finally {
      setIsSaving(false);
    }
  };

  const handleRemove = async (row: BarangayRow) => {
    setRemovingId(row.id);
    try {
      const { error } = await supabase
        .from("barangays")
        .delete()
        .eq("id", row.id);

      if (error) throw error;

      setRows((prev) => prev.filter((item) => item.id !== row.id));
      toast.success(`${row.name} removed from the registry.`);
    } catch (error) {
      console.error("Failed to remove barangay", error);
      toast.error("Could not remove the barangay.");
    } finally {
      setRemovingId(null);
    }
  };

  if (isLoading) return <LogoLoader />;

  return (
    <div className="flex min-h-screen flex-col gap-2 bg-background p-2 sm:gap-4 sm:p-4 lg:flex-row">
      {currentUser && (
        <SideBar
          userName={currentUser.full_name}
          roleType={currentUser.role_type}
          barangay={currentUser.barangay}
        />
      )}

      <main className="min-w-0 flex-1 space-y-6 py-2 animate-fadein">
        <TopBar
          userName={currentUser?.full_name ?? "Admin"}
          userEmail={currentUser?.email}
          hideSearch
        />

        <PageHeader
          eyebrow="Admin Dashboard"
          title="Barangay Registry"
          subtitle="Built-in Batangas barangays are listed below. Register additional barangays here; they appear in the completion profile and COA district filters."
        />

        <Card>
          <CardHeader
            eyebrow="Registration"
            title="Add a Barangay"
            subtitle="Choose the municipality to auto-fill its Batangas legislative district."
          />

          <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
            <div className="space-y-2">
              <label className="block text-[10px] font-bold uppercase tracking-wider text-secondary-foreground">
                Barangay Name
              </label>
              <input
                type="text"
                value={name}
                onChange={(event) => setName(event.target.value)}
                placeholder="e.g. Poblacion"
                className="w-full rounded-xl border border-border bg-white px-4 py-3 text-sm font-semibold text-primary-foreground outline-none transition focus:border-primary focus:ring-2 focus:ring-primary/20"
              />
            </div>

            <div className="space-y-2">
              <label className="block text-[10px] font-bold uppercase tracking-wider text-secondary-foreground">
                Municipality / City
              </label>
              <Select
                leading
                value={municipality}
                onChange={handleMunicipalityChange}
              >
                <option value="">Select municipality</option>
                {BATANGAS_MUNICIPALITIES.map((option) => (
                  <option key={option} value={option}>
                    {option}
                  </option>
                ))}
              </Select>
            </div>

            <div className="space-y-2">
              <label className="block text-[10px] font-bold uppercase tracking-wider text-secondary-foreground">
                District
              </label>
              <Select
                leading
                value={district}
                onChange={setDistrict}
              >
                <option value="">Not assigned</option>
                {BATANGAS_DISTRICT_NUMBERS.map((number) => (
                  <option key={number} value={String(number)}>
                    District {number}
                  </option>
                ))}
              </Select>
            </div>
          </div>

          <div className="mt-5 flex justify-end">
            <button
              type="button"
              onClick={() => void handleAdd()}
              disabled={isSaving}
              className="inline-flex items-center gap-2 rounded-xl bg-primary px-5 py-2.5 text-sm font-bold text-white shadow-sm transition hover:bg-primary/90 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {isSaving ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Plus className="h-4 w-4" />
              )}
              Register Barangay
            </button>
          </div>
        </Card>

        <Card>
          <CardHeader
            eyebrow="Registry"
            title="Barangay Registry"
            subtitle={`${filteredRows.length} of ${allBarangays.length} shown · ${rows.length} admin-registered · ${BATANGAS_BARANGAY_IDENTITIES.length} built-in.`}
          />

          <div className="mb-4">
                          <input
                type="text"
                value={search}
                onChange={(event) => {
                  setSearch(event.target.value);
                  setPage(1);
                }}
                placeholder="Search barangay or municipality…"
              className="w-full rounded-xl border border-border bg-white px-4 py-2.5 text-sm font-semibold text-primary-foreground outline-none transition focus:border-primary focus:ring-2 focus:ring-primary/20 md:max-w-sm"
            />
          </div>

          <div className="mb-4 flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setDistrictFilter("all");
                setPage(1);
              }}
              className={`rounded-xl px-4 py-2 text-xs font-bold uppercase tracking-widest transition ${
                districtFilter === "all"
                  ? "bg-primary text-white shadow-sm"
                  : "border border-border bg-white text-secondary-foreground hover:bg-secondary"
              }`}
            >
              All Districts
            </button>
            {BATANGAS_DISTRICT_NUMBERS.map((number) => (
              <button
                key={number}
                type="button"
                onClick={() => {
                  setDistrictFilter(number);
                  setPage(1);
                }}
                className={`rounded-xl px-4 py-2 text-xs font-bold uppercase tracking-widest transition ${
                  districtFilter === number
                    ? "bg-primary text-white shadow-sm"
                    : "border border-border bg-white text-secondary-foreground hover:bg-secondary"
                }`}
              >
                District {number}
              </button>
            ))}
          </div>

          <div className="overflow-x-auto">
            <table className="w-full min-w-[620px] text-left text-sm">
              <thead>
                <tr className="border-b border-border text-[10px] font-bold uppercase tracking-widest text-secondary-foreground">
                  <th className="px-4 py-3">Barangay</th>
                  <th className="px-4 py-3">Municipality / City</th>
                  <th className="px-4 py-3">District</th>
                  <th className="px-4 py-3">Source</th>
                  <th className="px-4 py-3 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {visibleRows.map((row) => (
                  <tr
                    key={row.key}
                    className="transition-colors hover:bg-secondary/50"
                  >
                    <td className="px-4 py-3.5">
                      <div className="flex items-center gap-2.5">
                        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-secondary text-secondary-foreground">
                          <MapPin className="h-4 w-4" />
                        </span>
                        <span className="font-semibold text-primary-foreground">
                          {row.name}
                        </span>
                      </div>
                    </td>
                    <td className="px-4 py-3.5 text-primary-foreground">
                      {row.municipality}
                    </td>
                    <td className="px-4 py-3.5">
                      <span className="rounded-full border border-border bg-secondary px-2.5 py-1 text-xs font-bold text-secondary-foreground">
                        {row.district ? `District ${row.district}` : "Unassigned"}
                      </span>
                    </td>
                    <td className="px-4 py-3.5">
                      <span
                        className={`rounded-full px-2.5 py-1 text-[10px] font-bold uppercase tracking-widest ${
                          row.isBuiltIn
                            ? "bg-secondary text-secondary-foreground"
                            : "bg-success/10 text-success"
                        }`}
                      >
                        {row.isBuiltIn ? "Built-in" : "Registered"}
                      </span>
                    </td>
                    <td className="px-4 py-3.5 text-right">
                      {row.row ? (
                        <button
                          type="button"
                          onClick={() => void handleRemove(row.row!)}
                          disabled={removingId === row.row.id}
                          className="rounded-lg p-1.5 text-secondary-foreground transition hover:bg-danger/10 hover:text-danger disabled:opacity-50"
                          aria-label={`Remove ${row.name}`}
                        >
                          {removingId === row.row.id ? (
                            <Loader2 className="h-4 w-4 animate-spin" />
                          ) : (
                            <Trash2 className="h-4 w-4" />
                          )}
                        </button>
                      ) : (
                        <span className="text-[10px] font-bold uppercase tracking-widest text-secondary-foreground/60">
                          Default
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>

            {filteredRows.length === 0 && (
              <div className="flex flex-col items-center gap-2 py-12 text-center">
                <Building2 className="h-9 w-9 text-secondary-foreground/30" />
                <p className="text-sm font-bold text-secondary-foreground">
                  No barangays match this filter.
                </p>
                <p className="text-xs text-secondary-foreground">
                  Try another district or clear the search.
                </p>
              </div>
            )}
          </div>

          {filteredRows.length > 0 && (
            <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-border pt-4">
              <p className="text-[11px] font-semibold text-secondary-foreground">
                Showing {(currentPage - 1) * PAGE_SIZE + 1}-
                {Math.min(currentPage * PAGE_SIZE, filteredRows.length)} of{" "}
                {filteredRows.length} · Page {currentPage} of {totalPages}
              </p>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setPage(Math.max(1, currentPage - 1))}
                  disabled={currentPage <= 1}
                  className="inline-flex items-center gap-1 rounded-lg border border-border bg-white px-3 py-1.5 text-xs font-bold text-primary-foreground transition hover:bg-secondary disabled:cursor-not-allowed disabled:opacity-40"
                >
                  <ChevronLeft className="h-3.5 w-3.5" />
                  Previous
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setPage(Math.min(totalPages, currentPage + 1))
                  }
                  disabled={currentPage >= totalPages}
                  className="inline-flex items-center gap-1 rounded-lg border border-border bg-white px-3 py-1.5 text-xs font-bold text-primary-foreground transition hover:bg-secondary disabled:cursor-not-allowed disabled:opacity-40"
                >
                  Next
                  <ChevronRight className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          )}
        </Card>
      </main>
    </div>
  );
}
