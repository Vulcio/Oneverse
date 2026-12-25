/**
 * Someone's groups and the groups above them (issue #549): a place open to
 * "Tech" is open to the members of Media, Sound and Lights under it.
 */
export async function withGroupsAbove(prisma: PrismaClientLike, teamIds: Iterable<string>): Promise<Set<string>> {
  const reach = new Set(teamIds);
  let next = [...reach];
  // Groups nest a few levels at most; the guard stops a loop.
  for (let depth = 0; next.length > 0 && depth < 10; depth++) {
    const parents = (await prisma.team.findMany({ where: { id: { in: next }, parentId: { not: null } }, select: { parentId: true } })).map((row) => row.parentId!).filter((id) => !reach.has(id));
    parents.forEach((id) => reach.add(id));
    next = parents;
  }
  return reach;
}

type PrismaClientLike = { team: { findMany: (args: { where: { id: { in: string[] }; parentId: { not: null } }; select: { parentId: true } }) => Promise<{ parentId: string | null }[]> } };
