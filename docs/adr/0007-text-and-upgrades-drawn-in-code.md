# 7. Text and upgrades are drawn by our code, around unchanged artwork

Status: accepted · 2026-12-02

## Context

Customers want words on their designs: a name, a date, "the best dad". The
first version asked the agent to collect the text and then told the image model
"no text", because image models misspell letters. The agent promised the text,
and the customer never got it.

The new chat also offers upgrades after a design is made: a frame, an effect, a
font that suits the purpose. If an image model redrew the design to add them,
the picture the customer liked could change in ways nobody asked for.

## Decision

Text is a list of layers stored on the version (content, font, colour,
position, size) and drawn by sharp with font files that ship with the API.
Pango handles the right-to-left ordering, so Hebrew mixed with digits and
English comes out right.

Every version now has a third file, the print file: the artwork and the text
at print resolution, the shape of the product's print area. The mockup is
built from the print file, not from the artwork.

An upgrade is a style from a fixed catalog in code. The agent looks at the
design and picks three styles; it never writes the instruction. The image
model is told to keep the artwork exactly as it is and only add the frame or
effect. The text layers are restyled by our code. The three previews are made
up front, so the one the customer picks is saved as is, with nothing generated
again.

## Consequences

The printer gets exactly what the customer saw, text included. Text edits and
moves re-render two files in milliseconds and cost nothing.

The web app loads the same font files as the API, so the editor preview and
the print file use the same typeface. Line height can still differ slightly
between the browser and Pango.

The container needs `fontconfig-config` for sharp's text renderer, but no
system fonts, since the fonts are passed to it as files.

An upgrade round is three paid images. It is capped per design and counts
toward the daily image limit. The image model may still alter a detail despite
the instruction, so the original stays next to the previews and is never
deleted.
