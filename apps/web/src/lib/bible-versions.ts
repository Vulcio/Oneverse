import { useBibleVersions as useSharedBibleVersions, type PickerVersion } from "@oneverse/app/bible-versions";
import { apiClient } from "#/lib/api-client";

/** The Bible versions to read a passage in (issue #310), from Songverse's API client. */
export const useBibleVersions = (current?: PickerVersion | null) => useSharedBibleVersions(apiClient, current);
