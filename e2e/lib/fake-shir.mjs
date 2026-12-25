// A stand-in for shir.fr (issue #925; SHIR_FR_URL): the ZIP of its song
// sheets at /chant/chordpro.zip, with made-up songs in its own shape
// (http://shir.fr/wiki/Contribuer), and a 304 when it's asked again with
// its ETag. `requests` lists what it was asked; `down` makes it fail.
import { createServer } from "node:http";
import { strToU8, zipSync } from "fflate";

export const FAKE_SHIR_PORT = Number(process.env.FAKE_SHIR_PORT ?? 3989);

const RIVER = `{t:Chante la rivière}
{st:Jeanne Essai – Paul Exemple}
{c:River Song © 1999 Example Music / LTC}
{c:shir.fr 26/04/20 – JEM9991 ≈ASA999}
{key:G}
[G]Chante la rivière, elle des[D]cend,
[C]Chante la montagne et le [G]vent.

{soc}
[G]Voici le ma[D]tin,
[C]Voici la lu[G]mière.
{eoc}

{c:Pont}
[Em]Marche encore, [D]marche encore.

{c:Modulation +1 ton}
{soc}
[A]Voici le ma[E]tin,
[D]Voici la lu[A]mière.
{eoc}


#tags: matin, eau
#https://www.youtube.com/watch?v=xxxxxxxxxxx vidéo
`;
const OTHER = `{t:Chante la rivière}
{st:Inconnu}
{c:© 1850 Domaine public}
{c:shir.fr 25/12/15 – JEM9992}
{key:D}
[D]Une autre rivière.
`;

export async function startFakeShir({ port = FAKE_SHIR_PORT } = {}) {
  const zip = Buffer.from(zipSync({ "Chante la rivière — Jeanne Essai – Paul Exemple.chordpro": strToU8(RIVER), "Chante la rivière.chordpro": strToU8(OTHER) }));
  const state = { requests: [], down: false };
  const server = createServer((req, res) => {
    state.requests.push({ path: req.url, ifNoneMatch: req.headers["if-none-match"] ?? null });
    if (state.down) return res.writeHead(503).end();
    if (req.url !== "/chant/chordpro.zip") return res.writeHead(404).end();
    if (req.headers["if-none-match"] === '"songs-1"') return res.writeHead(304).end();
    res.writeHead(200, { "Content-Type": "application/zip", "Content-Length": zip.length, ETag: '"songs-1"', "Last-Modified": "Sat, 12 Sep 2020 06:52:06 GMT" }).end(zip);
  });
  await new Promise((resolve) => server.listen(port, resolve));
  return Object.assign(state, { close: () => new Promise((resolve) => server.close(resolve)) });
}
