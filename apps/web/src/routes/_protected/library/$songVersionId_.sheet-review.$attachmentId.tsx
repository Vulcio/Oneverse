import { createFileRoute, redirect } from "@tanstack/react-router";
import { SheetReview } from "#/components/sheet-review/sheet-review";
import { apiClient } from "#/lib/api-client";

/** A converted sheet gone over beside its PDF (issue #1054); `songbook`: the one whose songs are gone over, one after the other. */
export const Route = createFileRoute("/_protected/library/$songVersionId_/sheet-review/$attachmentId")({
  validateSearch: (search: Record<string, unknown>): { songbook?: string } => (typeof search.songbook === "string" ? { songbook: search.songbook } : {}),
  beforeLoad: ({ context, params }) => {
    // Sheet music isn't open to them (Admin > Features).
    if (!context.session.features?.includes("sheetMusic")) throw redirect({ to: "/library/$songVersionId", params: { songVersionId: params.songVersionId } });
  },
  loader: async ({ params }) => {
    const [version, files] = await Promise.all([apiClient.getSongVersion(params.songVersionId).catch(() => null), apiClient.listAttachments(params.songVersionId).catch(() => [])]);
    if (!version) throw redirect({ to: "/library" });
    // Corrected since the link was made: the sheet that has its place.
    const file = files.find((one) => one.id === params.attachmentId) ?? files.find((one) => one.type === "MUSICXML" && one.sheetReport);
    if (!file?.sheetReport) throw redirect({ to: "/library/$songVersionId", params: { songVersionId: version.id } });
    return { song: { id: version.id, title: version.title }, file, files };
  },
  component: SheetReviewPage,
});

function SheetReviewPage() {
  const { song, file, files } = Route.useLoaderData();
  const { songbook } = Route.useSearch();
  // One review for the song: correcting its sheet changes the file, not the page.
  return <SheetReview key={song.id} song={song} file={file} files={files} songbookId={songbook} />;
}
