"use client";

import { useEffect, useState } from "react";
import { usePublicClient } from "wagmi";
import { parseAbiItem } from "viem";
import { CONTRACT_ADDRESS } from "@/lib/contractConfig";
import { ExternalLink, History, Loader2 } from "lucide-react";

const CEILING_CHANGED_EVENT = parseAbiItem(
  "event AllocationCeilingChanged(string barangay, uint256 ceiling)",
);

const DEPLOY_BLOCK = process.env.NEXT_PUBLIC_CONTRACT_DEPLOY_BLOCK
  ? BigInt(process.env.NEXT_PUBLIC_CONTRACT_DEPLOY_BLOCK)
  : BigInt(0);

interface CeilingChange {
  blockNumber: bigint;
  txHash: string;
  changedBy: string;
  timestamp: number;
  ceiling: number;
  previous: number | null;
}

const sameBarangay = (left: string, right: string) =>
  left.trim().toLowerCase() === right.trim().toLowerCase();

const formatPeso = (amount: number) =>
  new Intl.NumberFormat("en-PH", {
    style: "currency",
    currency: "PHP",
    maximumFractionDigits: 2,
  }).format(amount);

const shortAddress = (address: string) =>
  `${address.slice(0, 6)}…${address.slice(-4)}`;

export default function CeilingHistoryList({
  barangay,
}: {
  barangay: string;
}) {
  const publicClient = usePublicClient();
  const [changes, setChanges] = useState<CeilingChange[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;

    const loadHistory = async () => {
      if (!publicClient) return;

      setIsLoading(true);
      setError(null);

      try {
        const logs = await publicClient.getLogs({
          address: CONTRACT_ADDRESS,
          event: CEILING_CHANGED_EVENT,
          fromBlock: DEPLOY_BLOCK,
          toBlock: "latest",
        });

        const matching = logs
          .filter(
            (log) =>
              typeof log.args.barangay === "string" &&
              sameBarangay(log.args.barangay, barangay),
          )
          .sort((a, b) =>
            a.blockNumber === b.blockNumber
              ? (a.logIndex ?? 0) - (b.logIndex ?? 0)
              : a.blockNumber < b.blockNumber
                ? -1
                : 1,
          );

        const blockCache = new Map<bigint, number>();
        const entries: CeilingChange[] = [];

        // Oldest first so each entry can derive the value it replaced.
        for (let index = 0; index < matching.length; index += 1) {
          const log = matching[index];
          const ceiling = Number(log.args.ceiling ?? BigInt(0)) / 100;
          const previous =
            index > 0 ? Number(matching[index - 1].args.ceiling ?? BigInt(0)) / 100 : null;

          let timestamp = blockCache.get(log.blockNumber) ?? 0;
          if (!timestamp) {
            const block = await publicClient.getBlock({
              blockNumber: log.blockNumber,
            });
            timestamp = Number(block.timestamp) * 1000;
            blockCache.set(log.blockNumber, timestamp);
          }

          let changedBy = "";
          try {
            const transaction = await publicClient.getTransaction({
              hash: log.transactionHash,
            });
            changedBy = transaction.from;
          } catch {
            changedBy = "";
          }

          entries.push({
            blockNumber: log.blockNumber,
            txHash: log.transactionHash,
            changedBy,
            timestamp,
            ceiling,
            previous,
          });
        }

        if (active) {
          setChanges(entries.reverse());
        }
      } catch (err) {
        console.error("Failed to load ceiling history:", err);
        if (active) {
          setError(
            "Ceiling history could not be read from the blockchain RPC right now.",
          );
        }
      } finally {
        if (active) setIsLoading(false);
      }
    };

    void loadHistory();

    return () => {
      active = false;
    };
  }, [barangay, publicClient]);

  if (isLoading) {
    return (
      <div className="flex items-center justify-center gap-2 py-8 text-sm text-secondary-foreground">
        <Loader2 className="h-4 w-4 animate-spin" />
        Loading ceiling history…
      </div>
    );
  }

  if (error) {
    return (
      <p className="rounded-2xl border border-border bg-secondary/40 p-4 text-center text-xs font-medium text-secondary-foreground">
        {error}
      </p>
    );
  }

  if (changes.length === 0) {
    return (
      <div className="flex flex-col items-center gap-2 py-8 text-center">
        <History className="h-8 w-8 text-secondary-foreground/30" />
        <p className="text-sm font-bold text-secondary-foreground">
          No ceiling changes recorded yet.
        </p>
        <p className="text-xs text-secondary-foreground">
          Every update made through the app appears here with who changed it.
        </p>
      </div>
    );
  }

  return (
    <ul className="divide-y divide-border">
      {changes.map((change) => (
        <li
          key={`${change.txHash}-${String(change.blockNumber)}`}
          className="flex flex-wrap items-center justify-between gap-3 py-3"
        >
          <div className="min-w-0">
            <p className="text-sm font-bold text-primary-foreground">
              {change.previous === null
                ? `Set to ${formatPeso(change.ceiling)}`
                : `${formatPeso(change.previous)} → ${formatPeso(change.ceiling)}`}
            </p>
            <p className="mt-0.5 text-[11px] text-secondary-foreground">
              {new Date(change.timestamp).toLocaleString("en-PH", {
                month: "short",
                day: "numeric",
                year: "numeric",
                hour: "numeric",
                minute: "2-digit",
              })}
              {change.changedBy
                ? ` · by ${shortAddress(change.changedBy)}`
                : ""}
            </p>
          </div>
          <a
            href={`https://sepolia.etherscan.io/tx/${change.txHash}`}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 text-[11px] font-bold text-primary hover:underline"
          >
            Transaction
            <ExternalLink className="h-3 w-3" />
          </a>
        </li>
      ))}
    </ul>
  );
}
