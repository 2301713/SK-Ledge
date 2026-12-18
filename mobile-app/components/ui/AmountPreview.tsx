import {
  describePesoInput,
  formatPesoAmount,
  parsePesoInput,
} from "@/lib/money";
import { CheckCircle, CircleAlert } from "lucide-react-native";
import React from "react";
import { Text, View } from "react-native";

/**
 * Live translation of a typed peso amount for mobile forms.
 * Keeps the interpretation aligned with the existing money helpers.
 */
export default function AmountPreview({
  value,
  unit = "centavos",
}: {
  value: string;
  /** The storage unit of the field being edited. */
  unit?: "centavos" | "pesos";
}) {
  if (!value.trim()) return null;

  const parsed = parsePesoInput(value);
  if (!parsed.ok) {
    return (
      <View accessibilityLiveRegion="polite" className="mt-1.5 flex-row items-start gap-1.5">
        <CircleAlert size={13} color="#DC2626" style={{ marginTop: 1 }} />
        <Text className="font-inter-medium flex-1 text-xs text-danger">
          {parsed.error}
        </Text>
      </View>
    );
  }

  const described = describePesoInput(value);
  const unitNote =
    unit === "pesos"
      ? parsed.hasCentavos
        ? `Will be saved as ${formatPesoAmount(parsed.centavos)} in pesos.`
        : `Whole pesos — will be saved as ${formatPesoAmount(parsed.centavos)} in pesos.`
      : parsed.hasCentavos
        ? `Will be recorded as ${parsed.centavos.toLocaleString("en-PH")} centavos.`
        : `Whole pesos — will be recorded as ${parsed.centavos.toLocaleString("en-PH")} centavos (${formatPesoAmount(parsed.centavos)}).`;

  return (
    <View className="mt-2 flex-row items-start gap-2 rounded-xl border border-border bg-secondary/40 px-3 py-2">
      <CheckCircle size={14} color="#10B981" style={{ marginTop: 1 }} />
      <View className="flex-1">
        <Text className="font-inter-semibold text-[11px] leading-4 text-primary-foreground">
          {described.ok ? described.text : null}
        </Text>
        <Text className="font-inter mt-0.5 text-[10px] text-secondary-foreground">
          {unitNote}
        </Text>
      </View>
    </View>
  );
}
