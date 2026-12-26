import type { AwayDays } from "@oneverse/core";
import { useCallback, useEffect, useState } from "react";
import { FieldError } from "@oneverse/ui/components/field";
import { AwayDaysCard } from "./away-days-card";
import { usePlanning } from "../host";

/**
 * One's own days away (issue #235), read and changed here: in Settings, on
 * Oneverse's calendar and in Plan's Calendar section. `onChanged`: the dates
 * shown beside it read them again.
 */
export function MyAwayDays({ title, description, onChanged }: { title?: string; description?: string; onChanged?: () => void }) {
  const { api } = usePlanning();
  const [away, setAway] = useState<AwayDays[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(async () => setAway(await api.listMyAway()), [api]);
  useEffect(() => {
    void load().catch((err: unknown) => setError(err instanceof Error ? err.message : String(err)));
  }, [load]);
  const act = async (work: () => Promise<unknown>) => {
    setError(null);
    try {
      await work();
      await load();
      onChanged?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };
  return (
    <div className="flex flex-col gap-2">
      {away ? (
        <AwayDaysCard
          title={title}
          description={description}
          away={away}
          onAdd={(range) => act(() => api.addMyAway(range))}
          onUpdate={(id, range) => act(() => api.updateMyAway(id, range))}
          onRemove={(id) => act(() => api.removeMyAway(id))}
        />
      ) : null}
      {error ? <FieldError>{error}</FieldError> : null}
    </div>
  );
}
