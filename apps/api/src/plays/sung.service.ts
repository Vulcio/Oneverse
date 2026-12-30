import { BadRequestException, Injectable, NotFoundException } from "@nestjs/common";
import type { SongSung, SongSungBy, SungFilter, SungScope, SungScopeSummary, SungSong, SungStatistics } from "@oneverse/core";
import type { Prisma } from "@oneverse/db";
import { AccessPolicyService } from "../access/access-policy.service.js";
import type { AuthenticatedUser } from "../common/types/authenticated-request.js";
import { PrismaService } from "../prisma/prisma.service.js";
import { catalogKey, entryCodeForms } from "../songbook-catalog/catalog-songs.js";
import { dayOf, firstSungIn, LATELY_MONTHS, monthsBefore, songDates, sungCounts, sungInOrder, type SongDates } from "./sung-counts.js";

/** Whose sets are counted: a team's, or an organisation's own (its services). */
export type SungOwner = { teamId: string } | { organizationId: string };
/** A set's owner, as its rights read it. */
type SetOwner = { ownerTeamId: string | null; ownerOrganizationId: string | null };

const MOST_LISTED = 100;
const OTHERS_LISTED = 50;
const DATES_LISTED = 12;

const today = () => dayOf(new Date());
const asDate = (day: string) => new Date(`${day}T00:00:00Z`);
const COUNTED = { workId: true, songVersionId: true, title: true, date: true } satisfies Prisma.SongPlaySelect;

/** Works that are one song: joined one pair at a time, each found by the first of its lot. */
class SameSongs {
  private readonly parent = new Map<string, string>();
  root = (workId: string): string => {
    const parent = this.parent.get(workId);
    return !parent || parent === workId ? workId : this.root(parent);
  };
  join(a: string, b: string) {
    this.parent.set(this.root(b), this.root(a));
    if (!this.parent.has(a)) this.parent.set(a, a);
  }
  all = () => [...this.parent.keys()];
}

/**
 * How often songs are sung (issue #1077, part of #464), read from the play
 * record: by a team in any of its sets, or in an organisation's own sets,
 * whichever of its teams played. A date counts once. Any version of a song
 * counts, and any owner's copy of the same catalogue number (issue #1039).
 */
@Injectable()
export class SungService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: AccessPolicyService,
  ) {}

  /** Whose plays a set's songs are counted in; null for one's own set. */
  ownerOf(set: SetOwner): SungOwner | null {
    return set.ownerOrganizationId ? { organizationId: set.ownerOrganizationId } : set.ownerTeamId ? { teamId: set.ownerTeamId } : null;
  }

  /** The works that are one song with these: started from the same catalogue number by different owners. */
  private async sameSongs(workIds: string[]): Promise<SameSongs> {
    const same = new SameSongs();
    if (workIds.length === 0) return same;
    const select = { entryCode: true, songbook: { select: { sourceCatalogId: true } }, songVersion: { select: { workId: true } } } satisfies Prisma.SongbookEntrySelect;
    const own = await this.prisma.client.songbookEntry.findMany({ where: { entryCode: { not: null }, songbook: { sourceCatalogId: { not: null } }, songVersion: { workId: { in: workIds } } }, select });
    if (own.length === 0) return same;
    const codesOf = new Map<string, Set<string>>();
    for (const { entryCode, songbook } of own) {
      const codes = codesOf.get(songbook.sourceCatalogId!) ?? new Set<string>();
      codesOf.set(songbook.sourceCatalogId!, codes);
      for (const code of entryCodeForms(entryCode!)) codes.add(code);
    }
    const copies = await this.prisma.client.songbookEntry.findMany({ where: { OR: [...codesOf].map(([sourceCatalogId, codes]) => ({ entryCode: { in: [...codes] }, songbook: { sourceCatalogId } })) }, select });
    const first = new Map<string, string>();
    for (const { entryCode, songbook, songVersion } of [...own, ...copies]) {
      const key = catalogKey(songbook.sourceCatalogId!, entryCode!);
      const known = first.get(key);
      if (known) same.join(known, songVersion.workId);
      else first.set(key, songVersion.workId);
    }
    return same;
  }

  private async since(owner: SungOwner): Promise<string | null> {
    const first = await this.prisma.client.songPlay.findFirst({ where: owner, orderBy: { date: "asc" }, select: { date: true } });
    return first ? dayOf(first.date) : null;
  }

  /** How often each of these works was sung before a day (today, when it's later); null when nothing was ever recorded. */
  async countsFor(owner: SungOwner | null, workIds: string[], on?: string | null): Promise<((workId: string) => SongSung) | null> {
    if (!owner || workIds.length === 0) return null;
    const before = on && on < today() ? on : today();
    const since = await this.since(owner);
    if (!since || since >= before) return null;
    const same = await this.sameSongs(workIds);
    const plays = await this.prisma.client.songPlay.findMany({ where: { ...owner, date: { lt: asDate(before) }, workId: { in: [...new Set([...workIds, ...same.all()])] } }, select: COUNTED });
    const songs = songDates(plays, same.root);
    return (workId) => sungCounts(songs.get(same.root(workId))?.dates ?? [], before, since);
  }

  /** Every song sung before today, put together. */
  private async allSongs(owner: SungOwner, before: string, type?: string) {
    const plays = await this.prisma.client.songPlay.findMany({ where: { ...owner, date: { lt: asDate(before) } }, select: { ...COUNTED, typeName: true } });
    const counted = type ? plays.filter((play) => play.typeName === type) : plays;
    const same = await this.sameSongs([...new Set(counted.flatMap((play) => play.workId ?? []))]);
    return { plays, counted, same, songs: songDates(counted, same.root) };
  }

  /**
   * The songs among `where` that a filter lists, in its order, each once: the
   * version sung last when it's among them, else another of the song's.
   */
  async songsInOrder(owner: SungOwner | null, filter: Exclude<SungFilter, "never">, where: Prisma.SongVersionWhereInput): Promise<string[]> {
    if (!owner) return [];
    const before = today();
    const { songs, same } = await this.allSongs(owner, before);
    const order = sungInOrder(songs, filter, before);
    const works = [...new Set([...order.filter((key) => !key.startsWith("title:")), ...same.all()])];
    const found = await this.prisma.client.songVersion.findMany({ where: { AND: [where, { workId: { in: works } }] }, select: { id: true, workId: true }, orderBy: { updatedAt: "desc" } });
    const versions = new Map<string, string[]>();
    for (const { id, workId } of found) versions.set(same.root(workId), [...(versions.get(same.root(workId)) ?? []), id]);
    return order.flatMap((key) => {
      const ids = versions.get(key) ?? [];
      const last = songs.get(key)!.songVersionId;
      return ids.length === 0 ? [] : [last && ids.includes(last) ? last : ids[0]!];
    });
  }

  /** The works sung at least once, with those that are one song with them: a song of no other was never sung. */
  async worksSung(owner: SungOwner | null): Promise<string[]> {
    if (!owner) return [];
    const works = await this.prisma.client.songPlay.findMany({ where: { ...owner, date: { lt: asDate(today()) }, workId: { not: null } }, select: { workId: true }, distinct: ["workId"] });
    const ids = works.map((work) => work.workId!);
    return [...new Set([...ids, ...(await this.sameSongs(ids)).all()])];
  }

  /** The teams they're in and their organisations. */
  private async ownersOf(user: AuthenticatedUser): Promise<{ by: SungScope; owner: SungOwner }[]> {
    const [organizations, teams] = await Promise.all([
      this.prisma.client.organization.findMany({ where: { memberships: { some: { userId: user.id } } }, select: { id: true, name: true }, orderBy: { name: "asc" } }),
      this.prisma.client.team.findMany({ where: { memberships: { some: { userId: user.id } } }, select: { id: true, name: true }, orderBy: { name: "asc" } }),
    ]);
    return [
      ...organizations.map(({ id, name }) => ({ by: { kind: "organization" as const, id, name }, owner: { organizationId: id } })),
      ...teams.map(({ id, name }) => ({ by: { kind: "team" as const, id, name }, owner: { teamId: id } })),
    ];
  }

  async scopes(user: AuthenticatedUser): Promise<SungScopeSummary[]> {
    const found = await Promise.all(
      (await this.ownersOf(user)).map(async ({ by, owner }) => {
        const days = await this.prisma.client.songPlay.groupBy({ by: ["date"], where: { ...owner, date: { lt: asDate(today()) } }, orderBy: { date: "asc" } });
        return days.length ? [{ ...by, since: dayOf(days[0]!.date), dates: days.length }] : [];
      }),
    );
    return found.flat();
  }

  async statistics(user: AuthenticatedUser, query: { teamId?: string; organizationId?: string; months?: number; type?: string }): Promise<SungStatistics> {
    if (!query.teamId === !query.organizationId) throw new BadRequestException(["Give a teamId or an organizationId"]);
    const scope = (await this.ownersOf(user)).find(({ by }) => (query.teamId ? by.kind === "team" && by.id === query.teamId : by.kind === "organization" && by.id === query.organizationId));
    if (!scope) throw new NotFoundException(query.teamId ? "No such team" : "No such organisation");
    const before = today();
    const [since, { plays, counted, same, songs }] = await Promise.all([this.since(scope.owner), this.allSongs(scope.owner, before, query.type)]);
    const from = query.months ? monthsBefore(before, query.months) : null;
    const lately = monthsBefore(before, LATELY_MONTHS);
    const all = [...songs].map(([key, song]) => ({ key, song, count: from ? song.dates.filter((day) => day >= from).length : song.dates.length }));
    const sung = all.filter((one) => one.count > 0);
    const most = [...sung].sort((a, b) => b.count - a.count || b.song.dates.at(-1)!.localeCompare(a.song.dates.at(-1)!) || a.song.title.localeCompare(b.song.title)).slice(0, MOST_LISTED);
    // The first time in any of its events, one type counted or not.
    const ever = query.type ? songDates(plays, same.root) : songs;
    const firstTimes = from && since ? sung.filter(({ key }) => firstSungIn(ever.get(key)!, from, since)).sort((a, b) => b.song.dates[0]!.localeCompare(a.song.dates[0]!)) : [];
    const notLately = all.filter(({ song }) => song.dates.at(-1)! < lately).sort((a, b) => b.song.dates.length - a.song.dates.length || b.song.dates.at(-1)!.localeCompare(a.song.dates.at(-1)!)).slice(0, OTHERS_LISTED);
    const shownAs = await this.shownAs(user, [...most, ...firstTimes, ...notLately].map((one) => one.song));
    const row = ({ song, count }: { song: SongDates; count: number }): SungSong => ({ ...shownAs(song), count, total: song.dates.length, first: song.dates[0]!, last: song.dates.at(-1)! });
    return {
      by: scope.by,
      since,
      from,
      dates: new Set(counted.map((play) => dayOf(play.date)).filter((day) => !from || day >= from)).size,
      plays: sung.reduce((sum, one) => sum + one.count, 0),
      songs: sung.length,
      types: [...new Set(plays.flatMap((play) => play.typeName ?? []))].sort((a, b) => a.localeCompare(b)),
      most: most.map(row),
      firstTimes: firstTimes.map(row),
      notLately: notLately.map(row),
    };
  }

  /** A song's title as it is now, and its page when they open it; as it was sung otherwise. */
  private async shownAs(user: AuthenticatedUser, songs: SongDates[]): Promise<(song: SongDates) => { title: string; songVersionId: string | null }> {
    const ids = [...new Set(songs.flatMap((song) => song.songVersionId ?? []))];
    const visible = new Map((await this.prisma.client.songVersion.findMany({ where: { AND: [{ id: { in: ids } }, await this.access.songsVisibleTo(user)] }, select: { id: true, title: true } })).map((song) => [song.id, song.title]));
    return (song) => {
      const title = song.songVersionId ? visible.get(song.songVersionId) : undefined;
      return { title: title ?? song.title, songVersionId: title === undefined ? null : song.songVersionId };
    };
  }

  /** One song in each of their teams' and organisations' sets that sang it, the most first; who calls checks they see the song. */
  async ofSong(user: AuthenticatedUser, songVersionId: string): Promise<SongSungBy[]> {
    const { workId } = await this.prisma.client.songVersion.findUniqueOrThrow({ where: { id: songVersionId }, select: { workId: true } });
    const works = [...new Set([workId, ...(await this.sameSongs([workId])).all()])];
    const before = today();
    const months = Array.from({ length: 12 }, (_, i) => monthsBefore(`${before.slice(0, 7)}-01`, 11 - i).slice(0, 7));
    const found = await Promise.all(
      (await this.ownersOf(user)).map(async ({ by, owner }): Promise<SongSungBy[]> => {
        const plays = await this.prisma.client.songPlay.findMany({
          where: { ...owner, workId: { in: works }, date: { lt: asDate(before) } },
          select: { date: true, key: true, typeName: true, setlist: { select: { id: true, ownerTeamId: true, ownerOrganizationId: true } } },
          orderBy: { date: "asc" },
        });
        const since = plays.length ? await this.since(owner) : null;
        if (!since) return [];
        // One a day: two teams on one service sang it once.
        const days = new Map<string, (typeof plays)[number]>();
        for (const play of plays) {
          const day = dayOf(play.date);
          const other = days.get(day);
          days.set(day, other ? { ...other, key: other.key ?? play.key, typeName: other.typeName ?? play.typeName, setlist: other.setlist ?? play.setlist } : play);
        }
        const dates = [...days.keys()];
        const year = monthsBefore(before, 12);
        const types = tally([...days].filter(([day]) => day >= year).map(([, play]) => play.typeName));
        const keys = tally([...days.values()].flatMap((play) => play.key ?? []));
        // A set of its own is open to who's in it; one given away since isn't.
        const opens = (set: { ownerTeamId: string | null; ownerOrganizationId: string | null } | null) => !!set && ("teamId" in owner ? set.ownerTeamId === owner.teamId || !!set.ownerOrganizationId : set.ownerOrganizationId === owner.organizationId);
        return [
          {
            ...sungCounts(dates, before, since),
            by,
            last3Months: dates.filter((day) => day >= monthsBefore(before, 3)).length,
            months: months.map((month) => ({ month, count: dates.filter((day) => day.startsWith(month)).length })),
            types: types.map(([name, count]) => ({ name, count })),
            usualKey: keys[0]?.[0] ?? null,
            dates: [...days].reverse().slice(0, DATES_LISTED).map(([date, { setlist }]) => ({ date, setId: opens(setlist) ? setlist!.id : null })),
          },
        ];
      }),
    );
    return found.flat().sort((a, b) => b.total - a.total);
  }
}

/** How many of each, the most first. */
function tally<T>(values: T[]): [T, number][] {
  const counts = new Map<T, number>();
  for (const value of values) counts.set(value, (counts.get(value) ?? 0) + 1);
  return [...counts].sort((a, b) => b[1] - a[1]);
}
