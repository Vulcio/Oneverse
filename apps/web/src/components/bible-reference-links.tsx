import { Link } from "@tanstack/react-router";
import { Fragment } from "react";
import { formatBibleReference, referenceParts } from "@oneverse/core";

/** Whether any part of a written reference can be read as a Bible passage. */
export function hasBiblePassage(text: string | null | undefined): boolean {
  return !!text && referenceParts(text).some((part) => part.references);
}

/**
 * A song's or a catalogue entry's Reference as written, each part that names
 * a Bible passage a link to it on the Bible page, the rest as plain text
 * (issue #1016).
 */
export function BibleReferenceLinks({ text }: { text: string }) {
  return (
    <span data-testid="bible-reference-links">
      {referenceParts(text).map((part, index) => (
        <Fragment key={index}>
          {index > 0 ? "; " : null}
          {part.references ? (
            <Link to="/bible" search={{ reference: part.references.map((reference) => formatBibleReference(reference)).join("; ") }} className="text-primary hover:underline">
              {part.text}
            </Link>
          ) : (
            part.text
          )}
        </Fragment>
      ))}
    </span>
  );
}
