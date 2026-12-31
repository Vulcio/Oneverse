import type { SungStatisticsQuery } from "../../requests/sung.js";
import type { SongSungBy, SungScopeSummary, SungStatistics } from "../types/sung.js";
import type { EndpointContext } from "./context.js";

/** How often songs are sung (issue #1077). */
export function sungEndpoints({ request }: EndpointContext) {
  return {
    /** The teams and organisations whose sung songs one sees, those with a record only. */
    sungScopes: () => request<SungScopeSummary[]>("/sung/scopes"),
    sungStatistics: (query: SungStatisticsQuery) => {
      const params = new URLSearchParams(Object.entries(query).flatMap(([key, value]) => (value === undefined || value === "" ? [] : [[key, String(value)]])));
      return request<SungStatistics>(`/sung/statistics?${params}`);
    },
    /** One song, in each of one's teams' and organisations' sets that sang it. */
    songSung: (songVersionId: string) => request<SongSungBy[]>(`/song-versions/${songVersionId}/sung`),
  };
}
