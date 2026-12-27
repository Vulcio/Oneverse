# Credits

Oneverse stands on a lot of open-source work. Thank you to everyone behind:

| Project | What it does here | Licence |
| --- | --- | --- |
| [TipTap](https://tiptap.dev) and [ProseMirror](https://prosemirror.net) | The structured song editor: lines, chords pinned to characters, sections dragged around | MIT |
| [Yjs](https://yjs.dev) | Typing in the same song together | MIT |
| [React](https://react.dev) | The web apps' UI | MIT |
| [TanStack Start, Router and Table](https://tanstack.com) | Server rendering, routing and tables in the web app | MIT |
| [Vite](https://vite.dev) | Building and serving the web app | MIT |
| [Tailwind CSS](https://tailwindcss.com), [shadcn/ui](https://ui.shadcn.com) and [Base UI](https://base-ui.com) | Styling and the accessible building blocks (dialogs, menus, tabs) | MIT |
| [Lucide](https://lucide.dev) | Icons | ISC |
| [dnd-kit](https://dndkit.com) | Drag and drop (sets, songbooks, the song's order) | MIT |
| [pdf.js](https://mozilla.github.io/pdf.js/) | Reading a PDF chart's words and chords, with where they are on the page | Apache-2.0 |
| [Tesseract.js](https://tesseract.projectnaptha.com) | Reading the words and chords in a scan or a photo of a chart | Apache-2.0 |
| [libheif](https://github.com/strukturag/libheif) with [libde265](https://github.com/strukturag/libde265), as [libheif-js](https://github.com/catdad-experiments/libheif-js) | Reading an iPhone's HEIC photos, in the browser | LGPL-3.0 |
| [Mediabunny](https://mediabunny.dev) | Reading a video's other languages out of its file, in the browser | MPL-2.0 |
| [mtx-decompressor](https://www.npmjs.com/package/mtx-decompressor) | Reading the fonts inside PowerPoint files | MPL-2.0 |
| [Apache POI](https://poi.apache.org) | The definitions of PowerPoint's ready-made shapes, from the ECMA-376 standard ([licence](../apps/api/licenses/apache-poi-LICENSE.txt)) | Apache-2.0 |
| [PptxGenJS](https://gitbrent.github.io/PptxGenJS/) and [@pdfme/pdf-lib](https://github.com/pdfme/pdf-lib) | Saving a deck as PowerPoint, and a set as PDF; the PDFs the end-to-end tests read | MIT |
| [Lottie](https://airbnb.io/lottie/) | Animated logos | MIT |
| [Paper Shaders](https://github.com/paper-design/shaders) | Some of the screens' moving backgrounds, and the slides' picture filters ([licence](../packages/core/licenses/paper-shaders-LICENSE.txt)) | Apache-2.0 |
| [react-easy-crop](https://github.com/ValentinH/react-easy-crop) | Cropping avatars and song images | MIT |
| [i18next](https://www.i18next.com) and react-i18next | English and French | MIT |
| [NestJS](https://nestjs.com) | The API | MIT |
| [Model Context Protocol SDK](https://github.com/modelcontextprotocol/typescript-sdk) | The MCP server AI apps connect to | Apache-2.0 |
| [Better Auth](https://www.better-auth.com) | Accounts, sessions, passkeys, Google sign-in, API tokens | MIT |
| [Prisma](https://www.prisma.io) and [PostgreSQL](https://www.postgresql.org) | The database and its migrations | Apache-2.0 / PostgreSQL |
| [BullMQ](https://bullmq.io), [ioredis](https://github.com/redis/ioredis) and [Redis](https://redis.io) | Background jobs, Sync play's sessions | MIT / MIT / RSALv2-SSPL-AGPL |
| [ws](https://github.com/websockets/ws) | Sync play's WebSocket | MIT |
| [sharp](https://sharp.pixelplumbing.com) | Image thumbnails and resizing | Apache-2.0 |
| [Signalsmith Stretch](https://signalsmith-audio.co.uk/code/stretch/) | Transposing the stems as they play | MIT |
| [RNNoise](https://gitlab.xiph.org/xiph/rnnoise) (through FFmpeg's `arnndn`) and a [rnnoise-models](https://github.com/GregorR/rnnoise-models) model | Cleaning up a sung take | BSD-3-Clause / not copyrighted |
| [FFmpeg](https://ffmpeg.org) with [libopus](https://opus-codec.org) | Recorded takes turned into Opus: silence trimmed, level evened out (EBU R128), noise reduced (run by the Worker, not linked) | LGPL-2.1+ / BSD-3-Clause |
| [jose](https://github.com/panva/jose) | Checking API tokens | MIT |
| [AWS SDK for JavaScript](https://github.com/aws/aws-sdk-js-v3) | Cloudflare R2 storage (S3-compatible) | Apache-2.0 |
| [Resend](https://resend.com) | Sending email | MIT (SDK) |
| [zod](https://zod.dev) and [nestjs-zod](https://github.com/BenLorantfy/nestjs-zod) | Song, arrangement and request schemas, shared by the API and its clients | MIT |
| [nanoid](https://github.com/ai/nanoid) | Section, line and chord IDs | MIT |
| [Astro](https://astro.build) and [Starlight](https://starlight.astro.build) | The documentation site and the website | MIT |
| [Playwright](https://playwright.dev) and [Vitest](https://vitest.dev) | End-to-end and unit tests, documentation screenshots | Apache-2.0 / MIT |
| [Vite+](https://viteplus.dev) (with [Oxlint](https://oxc.rs)), [pnpm](https://pnpm.io), [TypeScript](https://www.typescriptlang.org) | The workspace and its checks | MIT / MIT / Apache-2.0 |

## Sounds

- **Piano**: the Accurate-Salamander Grand Piano V6.3 by C. Yamauchi, a remastering of Alexander Holm's Salamander Grand Piano, both [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/) ([what was changed](../apps/web/src/sounds/piano/README.md)).
- **Bass**: Finger Bass YR from the FreePats project, recorded by Andrea Biasior, CC0 ([details](../apps/web/src/sounds/bass/README.md)).
- **Drums**: Virtuosity Drums by Versilian Studios and Karoryfer Samples, CC0 ([details](../apps/web/src/sounds/drums/README.md)).

## Data

Song and artist details come from outside services, each used within its
terms: [MusicBrainz](https://musicbrainz.org) (credits, recordings and
works, CC0), [Wikidata](https://www.wikidata.org) (CC0) and
[Wikipedia](https://www.wikipedia.org) (artist bios, shown with their CC
BY-SA attribution), [Deezer](https://developers.deezer.com), [Apple
Music / iTunes](https://developer.apple.com/musickit/) and
[Spotify](https://developer.spotify.com) (artwork, artist pictures,
links), and [YouTube](https://developers.google.com/youtube/iframe_api_reference)
(the embedded player).
