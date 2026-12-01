import { describe, expect, it } from "vite-plus/test";
import { presenterChoices, syncStanding, syncStatus } from "../index.js";

const session = (online: boolean) => ({ leader: { id: "u1", name: "Ana", online } });

describe("a device in a live session (issues #13, #561)", () => {
  it("stands out of it, leading it, following someone, or in it with nobody leading", () => {
    expect(syncStanding({ joined: false, leading: false, session: session(true) })).toBe("off");
    expect(syncStanding({ joined: true, leading: true, session: session(true) })).toBe("leading");
    expect(syncStanding({ joined: true, leading: false, session: session(true) })).toBe("following");
    expect(syncStanding({ joined: true, leading: false, session: null })).toBe("on");
  });

  it("is told it's connecting until there's a session, then who leads", () => {
    const device = { joined: true, connecting: true, leading: false, canLead: false };
    expect(syncStatus({ ...device, joined: false, session: null })).toBe("off");
    expect(syncStatus({ ...device, session: null })).toBe("connecting");
    expect(syncStatus({ ...device, session: session(true) })).toBe("leaderOnline");
    expect(syncStatus({ ...device, connecting: false, session: session(false) })).toBe("leaderOffline");
    expect(syncStatus({ ...device, connecting: false, leading: true, session: session(true) })).toBe("leading");
  });

  it("with nobody leading, may lead or waits for someone who can", () => {
    expect(syncStatus({ joined: true, connecting: false, leading: false, canLead: true, session: null })).toBe("noLeader");
    expect(syncStatus({ joined: true, connecting: false, leading: false, canLead: false, session: null })).toBe("waitingForLeader");
  });

  it("lets whoever moves the screens hand them to the others in the set, each once", () => {
    const members = [
      { id: "u1", name: "Ana", leading: true },
      { id: "u2", name: "Ben", leading: false },
      { id: "u2", name: "Ben", leading: false },
      { id: "u3", name: "Me", leading: false },
      { id: "s1", name: "Screen", leading: false, screen: true },
    ];
    expect(presenterChoices(members, "u3").map((member) => member.id)).toEqual(["u2"]);
  });
});
