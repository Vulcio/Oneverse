import {
  composeBuiltInTemplate,
  composeScreenTheme,
  filterScreenTemplates,
  SCREEN_BACKGROUND_THEMES,
  screenPresetsListed,
  SCREEN_CONTENT_THEMES,
  SCREEN_EFFECTS,
  SCREEN_TEMPLATES,
  orderScreenTemplates,
  screenBuiltInPart,
  type ScreenPartKind,
  type ScreenPartSummary,
  type ScreenTemplateTag,
  type ScreenSummary,
  type ScreenThemeSummary,
  type ScreenWidgetDefault,
} from "@oneverse/core";
import { useRouteContext, useRouter } from "@tanstack/react-router";
import { CircleAlert, Copy, MonitorUp, Palette, Pencil, Plus, Users } from "lucide-react";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@oneverse/ui/components/dropdown-menu";
import { toast } from "@oneverse/ui/components/toast";
import { useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@oneverse/ui/components/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@oneverse/ui/components/card";
import { ConfirmButton } from "@oneverse/ui/components/confirm-button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@oneverse/ui/components/tabs";
import { partDocument, ScreenThemeEditor, TagPicker, type ThemeDraft } from "#/components/screen-theme-editor";
import { ScreenThemePreview } from "#/components/screen-theme-preview";
import { apiClient } from "#/lib/api-client";
import { FieldError } from "@oneverse/ui/components/field";
import { groupText } from "@oneverse/ui/lib/texts";

/** The templates, then each kind of part, then the widgets a template places (a tab of Screens before issue #431). */
const VIEWS = ["templates", "content", "background", "effects", "widgets"] as const;
type View = (typeof VIEWS)[number];

/** What each kind of part is previewed with, besides itself (issue #281). */
const PREVIEW_WITH: Record<ScreenPartKind, { content: string; background: string; effects: string | null }> = {
  content: { content: "classic", background: "classic", effects: null },
  background: { content: "classic", background: "classic", effects: "pulse" },
  effects: { content: "classic", background: "concert", effects: null },
};

/** A part on its own, as a screen would show it with the built-in parts around it. */
function partPreview(kind: ScreenPartKind, document: unknown) {
  const around = PREVIEW_WITH[kind];
  return composeScreenTheme({
    content: kind === "content" ? document : screenBuiltInPart("content", around.content),
    background: kind === "background" ? document : screenBuiltInPart("background", around.background),
    effects: kind === "effects" ? document : around.effects ? screenBuiltInPart("effects", around.effects) : null,
  });
}

/**
 * Screens > Templates (issues #194, #281): templates - built-in and saved,
 * filtered by their tags - and their parts, each kind on its own: content
 * themes (the words), background themes and effects. Built-in ones are
 * customized into one's own; saved ones are changed (theirs, or a team's
 * they're an admin of) or deleted.
 */
/** What a template's card plays (issue #402): a passage for one made for scripture alone, else the sample song. */
/** What a template is previewed with: a passage or a deck (issue #682) for one made for that alone, else a song. */
const sampleFor = (template: { madeFor?: readonly string[] }) => (template.madeFor?.length === 1 && (template.madeFor[0] === "scripture" || template.madeFor[0] === "slides") ? template.madeFor[0] : "songs");

export function TemplatesTab({
  themes,
  parts,
  widgetDefaults,
  initialView,
  widgets,
  screens = [],
}: {
  themes: ScreenThemeSummary[];
  parts: ScreenPartSummary[];
  widgetDefaults: ScreenWidgetDefault[];
  initialView?: View;
  /** The Widgets view's content: the gallery of widgets and their default looks. */
  widgets: ReactNode;
  /** The screens one can change, for a template's "Use on…" (issue #357). */
  screens?: ScreenSummary[];
}) {
  const { t } = useTranslation();
  const router = useRouter();
  const { teams } = useRouteContext({ from: "/_protected" });
  const [view, setView] = useState<View>(initialView ?? "templates");
  const [tags, setTags] = useState<ScreenTemplateTag[]>([]);
  const [draft, setDraft] = useState<ThemeDraft | null>(null);
  const changed = () => router.invalidate();

  const builtIns = filterScreenTemplates(
    orderScreenTemplates(SCREEN_TEMPLATES).map((one) => ({ ...one, tags: one.template.tags })),
    tags,
  );
  // The rest of the built-in ones under "More templates" (issue #431), unless tags pick among them all.
  const [more, setMore] = useState(false);
  const folded = tags.length === 0 && !more;
  const shownBuiltIns = folded ? builtIns.filter((one) => !one.more) : builtIns;
  const hidden = builtIns.length - shownBuiltIns.length;
  const saved = filterScreenTemplates(
    themes.map((one) => ({ ...one, tags: one.template.tags })),
    tags,
  );
  const newTemplate = (from: (typeof SCREEN_TEMPLATES)[number] | null): ThemeDraft => ({
    kind: "template",
    name: from ? groupText(t, "screens.templates", `${from.id}.name`) : t("screens.newTemplateName"),
    tags: from?.template.tags ?? [],
    versesPerSlide: from?.template.versesPerSlide ?? 1,
    passages: from?.template.passages,
    grid: from?.template.grid ?? null,
    masks: from?.template.masks ?? [],
    titleWidgets: from?.template.titleWidgets ?? true,
    madeFor: from?.template.madeFor ?? [],
    refs: from
      ? { content: { builtIn: from.content }, background: { builtIn: from.background }, effects: from.effects ? { builtIn: from.effects } : null }
      : { content: { builtIn: "classic" }, background: { builtIn: "classic" }, effects: null },
  });

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          <Palette className="size-5" />
          {t("screens.themesTitle")}
        </CardTitle>
        <CardDescription>{t("screens.themesDescription")}</CardDescription>
      </CardHeader>
      <CardContent>
        <Tabs value={view} onValueChange={(value) => setView(value as View)}>
          <TabsList data-testid="templates-views">
            {VIEWS.map((one) => (
              <TabsTrigger key={one} value={one} data-testid={`templates-view-${one}`}>
                {t(`screens.views.${one}`)}
              </TabsTrigger>
            ))}
          </TabsList>
          <TabsContent value="templates" className="flex flex-col gap-6 pt-4">
            <div className="flex flex-wrap items-center gap-3">
              <Button type="button" size="sm" onClick={() => setDraft(newTemplate(null))} data-testid="new-theme">
                <Plus />
                {t("screens.newTemplate")}
              </Button>
              <TagPicker value={tags} onChange={setTags} testId="templates-tags" />
            </div>
            {saved.length > 0 ? (
              <section className="flex flex-col gap-3">
                <h3 className="text-sm font-semibold">{t("screens.savedThemes")}</h3>
                <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3" data-testid="saved-themes">
                  {saved.map((theme) => (
                    <li key={theme.id} className="flex flex-col gap-2" data-testid={`saved-theme-${theme.name}`}>
                      <ScreenThemePreview theme={theme.theme} assets={theme.assets} sample={sampleFor(theme.template)} versesPerSlide={theme.template.versesPerSlide} passages={theme.template.passages} />
                      <Tags tags={theme.template.tags} />
                      {theme.updates?.length ? (
                        // A preset it uses as it was has changed since (issue #428): its look is kept until they take the new one.
                        <div className="flex items-center gap-2 rounded-md border border-warning/40 bg-warning/10 px-2 py-1.5 text-xs" data-testid="theme-updates">
                          <CircleAlert className="size-4 shrink-0 text-warning" aria-hidden />
                          <span className="min-w-0 flex-1">{t("screens.presetChanged", { parts: theme.updates.map((kind) => t(`screens.parts.kinds.${kind}`)).join(", ") })}</span>
                          {theme.canEdit ? (
                            <Button
                              size="sm"
                              variant="outline"
                              className="h-7 text-xs"
                              onClick={async () => {
                                const look = Object.fromEntries(Object.entries(theme.template.look).filter(([kind]) => !theme.updates!.includes(kind as ScreenPartKind)));
                                await apiClient.updateScreenTheme(theme.id, { template: { ...theme.template, look } as never });
                                await changed();
                              }}
                              data-testid="theme-update"
                            >
                              {t("screens.presetUpdate")}
                            </Button>
                          ) : null}
                        </div>
                      ) : null}
                      <div className="flex items-center gap-2">
                        <p className="min-w-0 flex-1 truncate text-sm font-medium">{theme.name}</p>
                        <TeamMark team={theme.teamName} />
                        <UseOn screens={screens} template={{ id: theme.id }} madeFor={theme.template.madeFor} onChanged={changed} />
                        {theme.canEdit ? (
                          <>
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() =>
                                setDraft({ kind: "template", id: theme.id, name: theme.name, ownerTeamId: theme.ownerTeamId, tags: theme.template.tags, versesPerSlide: theme.template.versesPerSlide, passages: theme.template.passages, grid: theme.template.grid, masks: theme.template.masks, titleWidgets: theme.template.titleWidgets, madeFor: theme.template.madeFor ?? [], tweaks: theme.template.tweaks, look: theme.template.look, updates: theme.updates, refs: theme.parts })
                              }
                              data-testid="edit-theme"
                            >
                              <Pencil />
                              {t("screens.editTheme")}
                            </Button>
                            <ConfirmButton
                              label={t("screens.deleteTheme")}
                              confirmLabel={t("screens.confirmDeleteTheme")}
                              busyLabel={t("screens.deletingTheme")}
                              cancelLabel={t("admin.cancel")}
                              busy={false}
                              onConfirm={async () => {
                                await apiClient.deleteScreenTheme(theme.id);
                                await changed();
                              }}
                            />
                          </>
                        ) : null}
                      </div>
                    </li>
                  ))}
                </ul>
              </section>
            ) : null}
            <section className="flex flex-col gap-3">
              <h3 className="text-sm font-semibold">{t("screens.builtIn")}</h3>
              {builtIns.length === 0 && saved.length === 0 ? <p className="text-sm text-muted-foreground">{t("screens.noTemplatesTagged")}</p> : null}
              <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3" data-testid="builtin-themes">
                {shownBuiltIns.map((template) => (
                  <li key={template.id} className="flex flex-col gap-2" data-testid={`builtin-theme-${template.id}`}>
                    <ScreenThemePreview theme={composeBuiltInTemplate(template.id)!} sample={sampleFor(template.template)} versesPerSlide={template.template.versesPerSlide} passages={template.template.passages} />
                    <Tags tags={template.tags} />
                    <div className="flex items-start gap-2">
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-medium">{groupText(t, "screens.templates", `${template.id}.name`)}</p>
                        <p className="text-xs text-muted-foreground">{groupText(t, "screens.templates", `${template.id}.description`)}</p>
                      </div>
                      <UseOn screens={screens} template={{ builtIn: template.id }} madeFor={template.template.madeFor} onChanged={changed} />
                      <Button size="sm" variant="outline" onClick={() => setDraft(newTemplate(template))} data-testid="customize-theme">
                        {t("screens.customize")}
                      </Button>
                    </div>
                  </li>
                ))}
              </ul>
              {hidden > 0 ? (
                <Button type="button" variant="outline" size="sm" className="self-start" onClick={() => setMore(true)} data-testid="builtin-themes-more">
                  {t("screens.moreTemplates", { count: hidden })}
                </Button>
              ) : null}
            </section>
          </TabsContent>
          {(["content", "background", "effects"] as const).map((kind) => (
            <TabsContent key={kind} value={kind} className="pt-4">
              <PartsList kind={kind} parts={parts.filter((one) => one.kind === kind)} onOpen={setDraft} onChanged={changed} />
            </TabsContent>
          ))}
          <TabsContent value="widgets" className="flex flex-col gap-4 pt-4">
            <p className="text-sm text-muted-foreground">{t("screens.widgetsDescription")}</p>
            {widgets}
          </TabsContent>
        </Tabs>
      </CardContent>
      {draft ? (
        <ScreenThemeEditor
          key={`${draft.kind}:${draft.id ?? "new"}`}
          draft={draft}
          teams={teams}
          parts={parts}
          templates={themes}
          widgetDefaults={widgetDefaults}
          onClose={() => setDraft(null)}
          onSaved={async (saved) => {
            // A part saved from a template stays in the template's editor; anything else closes it.
            // Closed once the page has it (issue #428): opened again at once, it's what was just saved.
            await changed();
            if (draft.kind !== "template" || !("kind" in saved)) setDraft(null);
          }}
        />
      ) : null}
    </Card>
  );
}

/**
 * A kind of part (issue #281): the user's and their teams', each previewed
 * with built-in parts around it, to change or delete (not while a template
 * uses it); the built-in ones, to customize into one's own.
 */
function PartsList({ kind, parts, onOpen, onChanged }: { kind: ScreenPartKind; parts: ScreenPartSummary[]; onOpen: (draft: ThemeDraft) => void; onChanged: () => Promise<void> }) {
  const { t } = useTranslation();
  const [error, setError] = useState<string | null>(null);
  const builtIns = kind === "content" ? SCREEN_CONTENT_THEMES : kind === "background" ? screenPresetsListed(SCREEN_BACKGROUND_THEMES) : SCREEN_EFFECTS;
  return (
    <div className="flex flex-col gap-6" data-testid={`parts-${kind}`}>
      <p className="text-sm text-muted-foreground">{t(`screens.parts.about.${kind}`)}</p>
      <div>
        <Button type="button" size="sm" onClick={() => onOpen({ kind, name: t(`screens.parts.newName.${kind}`), document: partDocument(kind, { builtIn: kind === "effects" ? "pulse" : "classic" }, []) })} data-testid={`new-part-${kind}`}>
          <Plus />
          {t(`screens.parts.new.${kind}`)}
        </Button>
      </div>
      {error ? (
        <FieldError>
          {error}
        </FieldError>
      ) : null}
      {parts.length > 0 ? (
        <section className="flex flex-col gap-3">
          <h3 className="text-sm font-semibold">{t("screens.parts.saved")}</h3>
          <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {parts.map((part) => (
              <li key={part.id} className="flex flex-col gap-2" data-testid={`saved-part-${part.name}`}>
                <ScreenThemePreview theme={partPreview(kind, part.document)} assets={part.assets} />
                <div className="flex items-center gap-2">
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium">{part.name}</p>
                    <p className="text-xs text-muted-foreground">{t("screens.parts.usedBy", { count: part.templates })}</p>
                  </div>
                  <TeamMark team={part.teamName} />
                  {part.canEdit ? (
                    <>
                      <Button size="sm" variant="outline" onClick={() => onOpen({ kind, id: part.id, name: part.name, ownerTeamId: part.ownerTeamId, document: part.document, assets: part.assets })} data-testid="edit-part">
                        <Pencil />
                        {t("screens.parts.edit")}
                      </Button>
                      <ConfirmButton
                        label={t("screens.deleteTheme")}
                        confirmLabel={t("screens.confirmDeleteTheme")}
                        busyLabel={t("screens.deletingTheme")}
                        cancelLabel={t("admin.cancel")}
                        busy={false}
                        onConfirm={async () => {
                          setError(null);
                          try {
                            await apiClient.deleteScreenPart(part.id);
                            await onChanged();
                          } catch (err) {
                            setError(err instanceof Error ? err.message : String(err));
                          }
                        }}
                      />
                    </>
                  ) : null}
                </div>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      <section className="flex flex-col gap-3">
        <h3 className="text-sm font-semibold">{t("screens.parts.builtInTitle")}</h3>
        <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {builtIns.map((one) => (
            <li key={one.id} className="flex flex-col gap-2" data-testid={`builtin-part-${one.id}`}>
              <ScreenThemePreview theme={partPreview(kind, one.part)} />
              <div className="flex items-center gap-2">
                <p className="min-w-0 flex-1 truncate text-sm font-medium">{groupText(t, `screens.parts.builtIn.${kind}`, one.id)}</p>
                <Button size="sm" variant="outline" onClick={() => onOpen({ kind, name: t("screens.parts.copyOf", { name: groupText(t, `screens.parts.builtIn.${kind}`, one.id) }), document: one.part })} data-testid="customize-part">
                  <Copy />
                  {t("screens.customize")}
                </Button>
              </div>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}

/**
 * A template put on a screen in one tap (issue #357): the screens one can
 * change, its template for songs - or for Bible passages or decks
 * (issue #682), for a template made for them alone - set to this one.
 */
function UseOn({ screens, template, madeFor, onChanged }: { screens: ScreenSummary[]; template: { builtIn: string } | { id: string }; madeFor?: readonly string[]; onChanged: () => Promise<void> | void }) {
  const { t } = useTranslation();
  const mine = screens.filter((one) => one.canManage);
  if (mine.length === 0) return null;
  const only = madeFor?.length === 1 ? madeFor[0] : null;
  async function use(screen: ScreenSummary) {
    const data =
      "builtIn" in template
        ? only === "scripture"
          ? { scriptureThemeTemplate: template.builtIn }
          : only === "slides"
            ? { slidesThemeTemplate: template.builtIn }
            : { themeTemplate: template.builtIn }
        : only === "scripture"
          ? { scriptureThemeId: template.id }
          : only === "slides"
            ? { slidesThemeId: template.id }
            : { themeId: template.id };
    try {
      await apiClient.updateScreen(screen.id, data);
      toast.success(t("screens.usedOn", { name: screen.name }));
      await onChanged();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : String(err));
    }
  }
  return (
    <DropdownMenu>
      <DropdownMenuTrigger render={<Button type="button" size="sm" variant="outline" data-testid="use-on" />}>
        <MonitorUp />
        {t("screens.useOn")}
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        {mine.map((screen) => (
          <DropdownMenuItem key={screen.id} onClick={() => void use(screen)} data-testid={`use-on-${screen.name}`}>
            {screen.name}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function Tags({ tags }: { tags: readonly ScreenTemplateTag[] }) {
  const { t } = useTranslation();
  if (tags.length === 0) return null;
  return (
    <div className="flex flex-wrap gap-1" data-testid="template-tags">
      {tags.map((tag) => (
        <span key={tag} className="rounded-full bg-muted px-2 py-0.5 text-xs text-muted-foreground">
          {t(`screens.tags.${tag}`)}
        </span>
      ))}
    </div>
  );
}

function TeamMark({ team }: { team: string | null }) {
  const { t } = useTranslation();
  if (!team) return null;
  return (
    <span className="flex shrink-0 items-center gap-1 text-xs text-muted-foreground">
      <Users className="size-3.5" aria-hidden />
      {t("screens.teamTheme", { team })}
    </span>
  );
}
