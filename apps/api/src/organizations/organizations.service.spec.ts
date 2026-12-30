import { afterEach, describe, expect, it, vi } from "vite-plus/test";

vi.mock("@oneverse/db", () => ({ prisma: {}, Prisma: {} }));
const settings = { mode: "MULTI", anyoneCreates: false, reviewRequests: false };
vi.mock("./organization-settings.js", () => ({ getEffectiveOrganizationSettings: async () => settings }));
const { OrganizationsService, assertNotLookalike, joinTeamOrganization, leaveTree, singleOrganization } = await import("./organizations.service.js");

const lookalike = (match?: "same" | "close") => ({ source: "organization" as const, id: "org_1", name: "Grace Church", city: "Lyon", match });

/** The refusal's body: its code, what it looks like. */
function refusal(run: () => void) {
  try {
    run();
  } catch (error) {
    return (error as { getResponse(): { code: string; looksLike: unknown[] } }).getResponse();
  }
  return null;
}

describe("assertNotLookalike (issue #533)", () => {
  it("refuses the same organisation, with only the same ones, even with a note", () => {
    expect(refusal(() => assertNotLookalike([lookalike("close"), lookalike("same")], "It's another one"))).toMatchObject({ code: "ORGANIZATION_EXISTS", looksLike: [lookalike("same")] });
  });

  it("asks why a close one isn't the same, and lets it through with a note", () => {
    expect(refusal(() => assertNotLookalike([lookalike("close")], ""))).toMatchObject({ code: "ORGANIZATION_LOOKS_LIKE", looksLike: [lookalike("close")] });
    expect(refusal(() => assertNotLookalike([lookalike("close")], "Our sister church"))).toBeNull();
    expect(refusal(() => assertNotLookalike([], null))).toBeNull();
  });
});

describe("an organisation's teams (issue #241)", () => {
  it("the one organisation of an instance is the oldest", async () => {
    const findFirst = vi.fn(async () => ({ id: "org_1" }));
    expect(await singleOrganization({ organization: { findFirst } } as never)).toEqual({ id: "org_1" });
    expect(findFirst).toHaveBeenCalledWith({ orderBy: { createdAt: "asc" }, select: { id: true } });
  });

  it("puts people joining a team in its organisation, and does nothing for a team of none", async () => {
    const createMany = vi.fn();
    const db = (organizationId: string | null) => ({ team: { findUnique: async () => ({ organizationId }) }, organizationMembership: { createMany } });
    await joinTeamOrganization(db("org_1") as never, "team_1", ["user_1", "user_2"]);
    expect(createMany).toHaveBeenCalledWith({ data: [{ organizationId: "org_1", userId: "user_1" }, { organizationId: "org_1", userId: "user_2" }], skipDuplicates: true });
    await joinTeamOrganization(db(null) as never, "team_1", ["user_3"]);
    await joinTeamOrganization(db("org_1") as never, "team_1", []);
    expect(createMany).toHaveBeenCalledTimes(1);
  });

  it("takes teams out of the tree: not under a group, their subgroups not under them", async () => {
    const updateMany = vi.fn();
    await leaveTree({ team: { updateMany } } as never, ["team_1"]);
    expect(updateMany).toHaveBeenCalledWith({ where: { OR: [{ id: { in: ["team_1"] } }, { parentId: { in: ["team_1"] } }] }, data: { parentId: null } });
  });
});

/** The service on a fake database: who's in the organisation, and in its teams, with which role. */
function service(organization: Record<string, string>, teams: { teamId: string; name: string; admins: string[]; members: string[] }[] = []) {
  const removed: string[] = [];
  const role = (where: { organizationId_userId?: { userId: string }; organizationId?: string; userId?: string }) => organization[where.organizationId_userId?.userId ?? where.userId ?? ""];
  const tx = { teamEventAssignment: { deleteMany: vi.fn() }, teamEventAnswer: { deleteMany: vi.fn() }, teamMembership: { deleteMany: vi.fn() }, organizationMembership: { delete: vi.fn(async ({ where }: { where: { id: string } }) => removed.push(where.id)) } };
  const client = {
    organizationMembership: {
      findUnique: async ({ where }: { where: { organizationId_userId: { userId: string } } }) => (role(where) ? { id: `m_${where.organizationId_userId.userId}`, role: role(where) } : null),
      count: async ({ where }: { where: { userId: { not: string } } }) => Object.entries(organization).filter(([user, one]) => one === "ADMIN" && user !== where.userId.not).length,
      update: vi.fn(),
      findMany: async () => [],
    },
    teamMembership: {
      findMany: async ({ where }: { where: { userId: string } }) => teams.filter((team) => [...team.admins, ...team.members].includes(where.userId)).map((team) => ({ teamId: team.teamId, role: team.admins.includes(where.userId) ? "ADMIN" : "MEMBER", team: { name: team.name } })),
      count: async ({ where }: { where: { teamId: string; userId: { not: string } } }) => teams.find((team) => team.teamId === where.teamId)!.admins.filter((user) => user !== where.userId.not).length,
    },
    $transaction: async (run: (db: typeof tx) => Promise<void>) => run(tx),
  };
  return { organizations: new OrganizationsService({ client } as never, {} as never, {} as never, {} as never), removed, tx };
}

const as = (id: string, isGlobalAdmin = false) => ({ id, isGlobalAdmin, awaitingApproval: false });

describe("OrganizationsService: members and admins", () => {
  afterEach(() => {
    settings.mode = "MULTI";
  });

  it("is turned off with no organisations", async () => {
    settings.mode = "NONE";
    await expect(service({}).organizations.mode()).rejects.toThrow("Organisations are turned off");
  });

  it("counts a global admin as one of its admins, and nobody else outside it", async () => {
    const { organizations } = service({ user_ana: "MEMBER" });
    expect(await organizations.roleOf(as("user_ana"), "org_1")).toBe("MEMBER");
    expect(await organizations.roleOf(as("user_root", true), "org_1")).toBe("ADMIN");
    expect(await organizations.roleOf(as("user_x"), "org_1")).toBeNull();
  });

  it("never leaves it without an admin", async () => {
    const { organizations } = service({ user_ana: "ADMIN", user_ben: "MEMBER" });
    await expect(organizations.setRole(as("user_ana"), "org_1", "user_ana", "MEMBER")).rejects.toThrow("at least one admin");
    await expect(organizations.leave(as("user_ana"), "org_1")).rejects.toThrow("at least one admin");
    await expect(organizations.setRole(as("user_ben"), "org_1", "user_ana", "MEMBER")).rejects.toThrow("Organisation admin role required");
  });

  it("takes someone out of its teams with it, unless they're a team's only admin", async () => {
    const teams = [
      { teamId: "team_band", name: "Band", admins: ["user_ben"], members: [] },
      { teamId: "team_choir", name: "Choir", admins: ["user_cleo"], members: ["user_ben"] },
    ];
    const blocked = service({ user_ana: "ADMIN", user_ben: "MEMBER" }, teams);
    await expect(blocked.organizations.removeMember(as("user_ana"), "org_1", "user_ben")).rejects.toThrow("They're the only admin of Band");
    expect(blocked.removed).toEqual([]);

    teams[0]!.admins.push("user_dan");
    const { organizations, removed, tx } = service({ user_ana: "ADMIN", user_ben: "MEMBER" }, teams);
    await organizations.removeMember(as("user_ana"), "org_1", "user_ben");
    expect(tx.teamMembership.deleteMany).toHaveBeenCalledWith({ where: { userId: "user_ben", teamId: { in: ["team_band", "team_choir"] } } });
    expect(removed).toEqual(["m_user_ben"]);
  });

  it("can't be left when it's the instance's only one", async () => {
    settings.mode = "SINGLE";
    await expect(service({ user_ben: "MEMBER" }).organizations.leave(as("user_ben"), "org_1")).rejects.toThrow(expect.objectContaining({ response: expect.objectContaining({ message: ["Everyone is in this instance's organisation"] }) }));
  });
});
