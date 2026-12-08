-- Asked by name (a teammate, issue #661): the request shows them by name, never their address.
ALTER TABLE "Connection" ADD COLUMN "askedByName" BOOLEAN NOT NULL DEFAULT false;
