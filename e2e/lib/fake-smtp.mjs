// An SMTP server's stand-in: just enough SMTP for nodemailer, with AUTH PLAIN; "wrong" as the password is
// refused, and so is an address in `refused` (550, no such user).
import { createServer } from "node:net";

export async function startFakeSmtp() {
  const received = [];
  const refused = new Set();
  /** Each time a refused address was tried. */
  const refusals = [];
  const server = createServer((socket) => {
    const mail = { auth: null, from: null, to: [], data: "" };
    let buffer = "";
    let inData = false;
    let awaitingAuth = false;
    const reply = (line) => socket.write(`${line}\r\n`);
    const authenticate = (encoded) => {
      const [, userName, password] = Buffer.from(encoded, "base64").toString("utf8").split("\0");
      mail.auth = { user: userName, password };
      reply(password === "wrong" ? "535 5.7.8 Authentication credentials invalid" : "235 2.7.0 Authentication successful");
    };
    reply("220 stand-in ESMTP");
    socket.on("data", (chunk) => {
      buffer += chunk.toString("utf8");
      while (true) {
        if (inData) {
          const end = buffer.indexOf("\r\n.\r\n");
          if (end < 0) return;
          mail.data = buffer.slice(0, end);
          buffer = buffer.slice(end + 5);
          inData = false;
          received.push({ ...mail, to: [...mail.to] });
          mail.to = [];
          reply("250 2.0.0 queued");
          continue;
        }
        const end = buffer.indexOf("\r\n");
        if (end < 0) return;
        const line = buffer.slice(0, end);
        buffer = buffer.slice(end + 2);
        const verb = line.split(" ")[0].toUpperCase();
        if (awaitingAuth) {
          awaitingAuth = false;
          authenticate(line);
        } else if (verb === "EHLO") reply("250-stand-in\r\n250-AUTH PLAIN\r\n250 8BITMIME");
        else if (verb === "HELO") reply("250 stand-in");
        else if (verb === "AUTH") {
          const [, , initial] = line.split(" ");
          if (initial) authenticate(initial);
          else {
            awaitingAuth = true;
            reply("334 ");
          }
        } else if (verb === "MAIL") {
          mail.from = line.slice(10).replace(/[<>]/g, "").split(" ")[0];
          reply("250 2.1.0 ok");
        } else if (verb === "RCPT") {
          const to = line.slice(8).replace(/[<>]/g, "").split(" ")[0];
          if (refused.has(to)) {
            refusals.push(to);
            reply("550 5.1.1 no such user");
          } else {
            mail.to.push(to);
            reply("250 2.1.5 ok");
          }
        } else if (verb === "DATA") {
          inData = true;
          reply("354 go ahead");
        } else if (verb === "QUIT") {
          reply("221 bye");
          socket.end();
        } else if (verb === "RSET" || verb === "NOOP") reply("250 ok");
        else reply("502 not here");
      }
    });
    socket.on("error", () => {});
  });
  await new Promise((done) => server.listen(0, "127.0.0.1", done));
  return { server, port: server.address().port, received, refused, refusals };
}
