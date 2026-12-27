import { BadRequestException, Body, Controller, Delete, Get, HttpCode, HttpStatus, Param, Patch, Post, Put, Query, UploadedFile, UseInterceptors } from "@nestjs/common";
import { ApiBearerAuth, ApiConsumes, ApiOperation, ApiTags } from "@nestjs/swagger";
import { SignedIn } from "../common/decorators/signed-in.decorator.js";
import type { UploadedDiskFile } from "../common/uploads.js";
import { DECK_FILE_LIMITS } from "../decks/deck-files.js";
import { UploadInterceptor } from "../uploads/upload.interceptor.js";
import type { AuthenticatedUser } from "../common/types/authenticated-request.js";
import {
  AddSetlistItemDto,
  CreateSetlistDto,
  ReorderSetlistItemsDto,
  AddSetSegmentDto,
  UpdateSetSegmentDto,
  SetArrangementDto,
  SetlistOfflineQueryDto,
  UpdateSetlistDto,
  AddSetMediaFromMediaDto,
  FollowMediaCollectionDto,
  KeepSetMediaDto,
  SetMediaUploadQueryDto,
  UpdateSetlistItemDto,
} from "./dto/setlist.dto.js";
import { SetChartPreferencesDto } from "../arrangements/dto/arrangement.dto.js";
import { ShareDto } from "../people/people.dto.js";
import { SetlistSharingService } from "./setlist-sharing.service.js";
import { SetlistsService } from "./setlists.service.js";
import { SongOwnershipService } from "./song-ownership.service.js";
import { SetAvailabilityService } from "./set-availability.service.js";
import { SetEditRequestsService } from "./set-edit-requests.service.js";
import { AnswerSongRequestDto, DecideSetEditRequestDto } from "./dto/setlist.dto.js";

/** Item-changing endpoints return the whole updated set, so the client never has to re-fetch. */
@ApiTags("setlists")
@ApiBearerAuth()
@Controller("setlists")
export class SetlistsController {
  constructor(
    private readonly setlists: SetlistsService,
    private readonly sharing: SetlistSharingService,
    private readonly ownership: SongOwnershipService,
    private readonly availabilityOf: SetAvailabilityService,
    private readonly editRequests: SetEditRequestsService,
  ) {}

  @Get()
  list(@SignedIn() user: AuthenticatedUser) {
    return this.setlists.list(user);
  }

  @Get("for-song/:songVersionId")
  @ApiOperation({
    summary: "The sets a song could go in",
    description:
      "Sets the user can change whose date isn't over (upcoming soonest first, then undated), each with `hasSong` (the song is in it already) and `canAddSong` (it may go in it: a team set takes the team's songs, songs in songbooks shared with the team and approved global ones). Issue #330.",
  })
  forSong(@SignedIn() user: AuthenticatedUser, @Param("songVersionId") songVersionId: string) {
    return this.setlists.forSong(user, songVersionId);
  }

  @Post()
  create(@SignedIn() user: AuthenticatedUser, @Body() dto: CreateSetlistDto) {
    return this.setlists.create(user, dto);
  }

  /** Who can play on the date the set was made for (issue #520): for those who can edit it. */
  @Get(":setlistId/availability")
  availability(@SignedIn() user: AuthenticatedUser, @Param("setlistId") setlistId: string) {
    return this.availabilityOf.forSet(user, setlistId);
  }

  /** Asking to edit a date's set one only views (issue #578): those who edit it are told. */
  @Post(":setlistId/edit-requests")
  askToEdit(@SignedIn() user: AuthenticatedUser, @Param("setlistId") setlistId: string) {
    return this.editRequests.ask(user, setlistId);
  }

  /** The asks to edit it, for those who edit it through its date (issue #578). */
  @Get(":setlistId/edit-requests")
  editRequestsOf(@SignedIn() user: AuthenticatedUser, @Param("setlistId") setlistId: string) {
    return this.editRequests.list(user, setlistId);
  }

  @Put(":setlistId/edit-requests/:requestId")
  decideEditRequest(@SignedIn() user: AuthenticatedUser, @Param("setlistId") setlistId: string, @Param("requestId") requestId: string, @Body() dto: DecideSetEditRequestDto) {
    return this.editRequests.decide(user, setlistId, requestId, dto.grant);
  }

  @Get(":setlistId")
  findOne(@SignedIn() user: AuthenticatedUser, @Param("setlistId") setlistId: string) {
    return this.setlists.findOne(user, setlistId);
  }

  @Patch(":setlistId")
  update(
    @SignedIn() user: AuthenticatedUser,
    @Param("setlistId") setlistId: string,
    @Body() dto: UpdateSetlistDto,
  ) {
    return this.setlists.update(user, setlistId, dto);
  }

  @Delete(":setlistId")
  @HttpCode(HttpStatus.NO_CONTENT)
  remove(@SignedIn() user: AuthenticatedUser, @Param("setlistId") setlistId: string): Promise<void> {
    return this.setlists.remove(user, setlistId);
  }

  @Get(":setlistId/song-candidates")
  candidates(
    @SignedIn() user: AuthenticatedUser,
    @Param("setlistId") setlistId: string,
    @Query("q") query: string | undefined,
  ) {
    return this.setlists.candidates(user, setlistId, query);
  }

  @Post(":setlistId/items")
  addItem(
    @SignedIn() user: AuthenticatedUser,
    @Param("setlistId") setlistId: string,
    @Body() dto: AddSetlistItemDto,
  ) {
    return this.setlists.addItem(user, setlistId, dto);
  }

  /** A music leader puts the song asked for in its place (`songVersionId`), or declines it (issue #621). */
  @Post(":setlistId/items/:itemId/answer")
  @HttpCode(HttpStatus.OK)
  answerRequest(@SignedIn() user: AuthenticatedUser, @Param("setlistId") setlistId: string, @Param("itemId") itemId: string, @Body() dto: AnswerSongRequestDto) {
    return this.setlists.answerRequest(user, setlistId, itemId, dto);
  }

  /** The teams a segment may be given to (issue #887), for who edits the set. */
  @Get(":setlistId/segment-teams")
  segmentTeams(@SignedIn() user: AuthenticatedUser, @Param("setlistId") setlistId: string) {
    return this.setlists.segmentTeams(user, setlistId);
  }

  /** A segment of the set (issue #887): Welcome, Worship, Message. */
  @Post(":setlistId/segments")
  addSegment(@SignedIn() user: AuthenticatedUser, @Param("setlistId") setlistId: string, @Body() dto: AddSetSegmentDto) {
    return this.setlists.addSegment(user, setlistId, dto);
  }

  @Patch(":setlistId/segments/:segmentId")
  updateSegment(@SignedIn() user: AuthenticatedUser, @Param("setlistId") setlistId: string, @Param("segmentId") segmentId: string, @Body() dto: UpdateSetSegmentDto) {
    return this.setlists.updateSegment(user, setlistId, segmentId, dto);
  }

  /** Its items stay, in the segment above it. */
  @Delete(":setlistId/segments/:segmentId")
  removeSegment(@SignedIn() user: AuthenticatedUser, @Param("setlistId") setlistId: string, @Param("segmentId") segmentId: string) {
    return this.setlists.removeSegment(user, setlistId, segmentId);
  }

  @Put(":setlistId/items/order")
  reorder(
    @SignedIn() user: AuthenticatedUser,
    @Param("setlistId") setlistId: string,
    @Body() dto: ReorderSetlistItemsDto,
  ) {
    return this.setlists.reorder(user, setlistId, dto.itemIds);
  }

  @Patch(":setlistId/items/:itemId")
  updateItem(
    @SignedIn() user: AuthenticatedUser,
    @Param("setlistId") setlistId: string,
    @Param("itemId") itemId: string,
    @Body() dto: UpdateSetlistItemDto,
  ) {
    return this.setlists.updateItem(user, setlistId, itemId, dto);
  }

  @Post(":setlistId/items/:itemId/slides")
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: "Turns a text item, photos, a video or audio into slides", description: "A deck made from its text, a slide a paragraph (the set's team's when you may make one for it, else yours); the item then shows the deck, where it was. Photos, a video or audio of the set's own (issue #906) become a presentation as they are." })
  turnIntoSlides(@SignedIn() user: AuthenticatedUser, @Param("setlistId") setlistId: string, @Param("itemId") itemId: string) {
    return this.setlists.turnIntoSlides(user, setlistId, itemId);
  }

  @Post(":setlistId/items/:itemId/media")
  @UseInterceptors(UploadInterceptor("file", {
    limit: DECK_FILE_LIMITS.video,
    allowed: { service: SetlistsService, check: (sets, { user, params }, bytes) => sets.assertCanAddMedia(user, String(params.setlistId), String(params.itemId), bytes) },
  }))
  @ApiConsumes("multipart/form-data")
  @ApiOperation({ summary: "Adds a photo, a track or a video's file, language or subtitles to an item of the set's own", description: "For an item added with `media` (issue #906). A photo goes last: JPEG, PNG, WebP, AVIF or GIF, up to 20 MB, 100 photos at most. A track goes last too: MP3, AAC (M4A), WAV, Ogg or FLAC, up to 100 MB, 50 tracks at most. A video takes the place of the one there was: MP4, MOV or WebM, up to 300 MB; it isn't converted, so it plays where the screen's browser can play what's in it. With `track`, the file goes with the video that's there (issue #996): `audio`, another language it's heard in, one of a track's files, up to 20; `captions`, subtitles, SubRip or WebVTT, up to 5 MB, 40 of them." })
  addMedia(@SignedIn() user: AuthenticatedUser, @Param("setlistId") setlistId: string, @Param("itemId") itemId: string, @Query() about: SetMediaUploadQueryDto, @UploadedFile() file: UploadedDiskFile | undefined) {
    if (!file) throw new BadRequestException("A file is required");
    return this.setlists.addMedia(user, setlistId, itemId, file, about);
  }

  @Post(":setlistId/items/:itemId/media/from-media")
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: "Puts photos, tracks or a video from Media in an item of the set's own", description: "For an item added with `media` (issue #910): what the user sees in Media, in this order, last - a video in the place of the one there was. Each is shown as it usually is (its crop and point of interest, where it starts and stops), and stays in the set whatever happens to it in Media. Or all of a collection, in an item with nothing in it yet." })
  addMediaFromMedia(@SignedIn() user: AuthenticatedUser, @Param("setlistId") setlistId: string, @Param("itemId") itemId: string, @Body() asked: AddSetMediaFromMediaDto) {
    return this.setlists.addMediaFromMedia(user, setlistId, itemId, asked);
  }

  @Get(":setlistId/items/:itemId/media/collection")
  @ApiOperation({ summary: "What changed in the collection an item was made from", description: "Since it was put in, updated or left as it is (issue #910): what was added, the item's slides of what was taken out, and whether its order changed. `changes` is null when nothing did, when the item wasn't made from one, or when the user doesn't see it." })
  mediaCollectionChanges(@SignedIn() user: AuthenticatedUser, @Param("setlistId") setlistId: string, @Param("itemId") itemId: string) {
    return this.setlists.mediaCollectionChanges(user, setlistId, itemId);
  }

  @Post(":setlistId/items/:itemId/media/collection")
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: "Takes what changed in an item's collection, or leaves it", description: "`take`: what was added goes in, what was taken out goes, and the crops, parts and names chosen in the set stay. Else the item stays as it is, and nothing more is said until the collection changes again." })
  followMediaCollection(@SignedIn() user: AuthenticatedUser, @Param("setlistId") setlistId: string, @Param("itemId") itemId: string, @Body() { take }: FollowMediaCollectionDto) {
    return this.setlists.followMediaCollection(user, setlistId, itemId, take);
  }

  @Post(":setlistId/items/:itemId/media/keep")
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: "Keeps an item's photos, tracks or video in Media", description: "The set's team's, or its owner's for a personal set (issue #910), by whoever changes the item. `kept`: how many weren't there." })
  keepMedia(@SignedIn() user: AuthenticatedUser, @Param("setlistId") setlistId: string, @Param("itemId") itemId: string, @Body() { slides }: KeepSetMediaDto) {
    return this.setlists.keepMedia(user, setlistId, itemId, slides);
  }

  @Delete(":setlistId/items/:itemId")
  removeItem(
    @SignedIn() user: AuthenticatedUser,
    @Param("setlistId") setlistId: string,
    @Param("itemId") itemId: string,
  ) {
    return this.setlists.removeItem(user, setlistId, itemId);
  }

  /**
   * The set and every song in it as the song view below gives it, in one
   * request: what a device keeps to play the set offline (issue #50,
   * docs/offline.md). The mobile app uses it too.
   */
  @Get(":setlistId/offline")
  @ApiOperation({
    summary: "A set to keep offline",
    description:
      "The set (as GET /setlists/:id returns it) and, for every item, its song view (as GET /setlists/:id/items/:itemId/song returns it): arrangement, the set's key, the viewer's chart preferences and notes. Only what the viewer can already read. A passage's verses only where its Bible may be kept offline - or, with for=screens, shown on screens.",
  })
  offlineCopy(@SignedIn() user: AuthenticatedUser, @Param("setlistId") setlistId: string, @Query() query: SetlistOfflineQueryDto) {
    return this.setlists.offlineCopy(user, setlistId, { passages: query.for === "screens" ? "screen" : "offline" });
  }

  /** Its quizzes played from Live and still open (issue #709), as its console and screens show them: anyone who can open the set. */
  @Get(":setlistId/quiz-runs")
  quizRuns(@SignedIn() user: AuthenticatedUser, @Param("setlistId") setlistId: string) {
    return this.setlists.quizRuns(user, setlistId);
  }

  /** One song of the set, readable by anyone who can open the set (guests included), with the viewer's private note. */
  @Get(":setlistId/items/:itemId/song")
  songView(
    @SignedIn() user: AuthenticatedUser,
    @Param("setlistId") setlistId: string,
    @Param("itemId") itemId: string,
  ) {
    return this.setlists.songView(user, setlistId, itemId);
  }

  /** Gives this song its own arrangement for this set, which the set then plays. */
  @Post(":setlistId/items/:itemId/set-arrangement")
  setArrangement(
    @SignedIn() user: AuthenticatedUser,
    @Param("setlistId") setlistId: string,
    @Param("itemId") itemId: string,
    @Body() dto: SetArrangementDto,
  ) {
    return this.setlists.setArrangement(user, setlistId, itemId, dto.name);
  }

  /** The viewer's own chart preferences (hidden chords, simpler chords) for this song as the set plays it. */
  @Put(":setlistId/items/:itemId/chart-preferences")
  setMyChartPreferences(
    @SignedIn() user: AuthenticatedUser,
    @Param("setlistId") setlistId: string,
    @Param("itemId") itemId: string,
    @Body() dto: SetChartPreferencesDto,
  ) {
    return this.setlists.setMyChartPreferences(user, setlistId, itemId, dto.preferences);
  }

  /** Asks the song's owner to hand it to the set's team (or hands it over, if it's yours). Returns the updated set. */
  @Post(":setlistId/items/:itemId/ownership-request")
  async requestOwnership(
    @SignedIn() user: AuthenticatedUser,
    @Param("setlistId") setlistId: string,
    @Param("itemId") itemId: string,
  ) {
    await this.ownership.request(user, setlistId, itemId);
    return this.setlists.findOne(user, setlistId);
  }

  /** Share link and guests (editors only). */
  @Get(":setlistId/sharing")
  getSharing(@SignedIn() user: AuthenticatedUser, @Param("setlistId") setlistId: string) {
    return this.sharing.sharing(user, setlistId);
  }

  /** Shares it by name (issue #921) with one's people or teammates, to view or to edit. */
  @Put(":setlistId/shares/users/:userId")
  shareWithUser(@SignedIn() user: AuthenticatedUser, @Param("setlistId") setlistId: string, @Param("userId") id: string, @Body() dto: ShareDto) {
    return this.sharing.share(user, setlistId, { kind: "user", id }, dto.canEdit);
  }

  /** With a team one is in: its members, now and later. */
  @Put(":setlistId/shares/teams/:teamId")
  shareWithTeam(@SignedIn() user: AuthenticatedUser, @Param("setlistId") setlistId: string, @Param("teamId") id: string, @Body() dto: ShareDto) {
    return this.sharing.share(user, setlistId, { kind: "team", id }, dto.canEdit);
  }

  /** With an organisation one is in, to view: `canEdit` must be false. */
  @Put(":setlistId/shares/organizations/:organizationId")
  shareWithOrganization(@SignedIn() user: AuthenticatedUser, @Param("setlistId") setlistId: string, @Param("organizationId") id: string, @Body() dto: ShareDto) {
    return this.sharing.share(user, setlistId, { kind: "organization", id }, dto.canEdit);
  }

  @Delete(":setlistId/shares/users/:userId")
  unshareUser(@SignedIn() user: AuthenticatedUser, @Param("setlistId") setlistId: string, @Param("userId") id: string) {
    return this.sharing.unshare(user, setlistId, { kind: "user", id });
  }

  @Delete(":setlistId/shares/teams/:teamId")
  unshareTeam(@SignedIn() user: AuthenticatedUser, @Param("setlistId") setlistId: string, @Param("teamId") id: string) {
    return this.sharing.unshare(user, setlistId, { kind: "team", id });
  }

  @Delete(":setlistId/shares/organizations/:organizationId")
  unshareOrganization(@SignedIn() user: AuthenticatedUser, @Param("setlistId") setlistId: string, @Param("organizationId") id: string) {
    return this.sharing.unshare(user, setlistId, { kind: "organization", id });
  }

  /** Turns the share link on, or replaces it (the old one stops working). */
  @Post(":setlistId/share-link")
  resetShareLink(@SignedIn() user: AuthenticatedUser, @Param("setlistId") setlistId: string) {
    return this.sharing.resetLink(user, setlistId);
  }

  @Delete(":setlistId/share-link")
  removeShareLink(@SignedIn() user: AuthenticatedUser, @Param("setlistId") setlistId: string) {
    return this.sharing.removeLink(user, setlistId);
  }

  @Delete(":setlistId/guests/:userId")
  removeGuest(
    @SignedIn() user: AuthenticatedUser,
    @Param("setlistId") setlistId: string,
    @Param("userId") guestUserId: string,
  ) {
    return this.sharing.removeGuest(user, setlistId, guestUserId);
  }

  /** A guest leaving a set shared with them. */
  @Post(":setlistId/leave")
  @HttpCode(HttpStatus.NO_CONTENT)
  leave(@SignedIn() user: AuthenticatedUser, @Param("setlistId") setlistId: string): Promise<void> {
    return this.sharing.leave(user, setlistId);
  }
}
