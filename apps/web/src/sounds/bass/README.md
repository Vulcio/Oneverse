# Bass samples

The backing band's bass (issue #738): "Finger Bass YR" from the FreePats project,
recorded by Andrea Biasior from a Yamaha RBX bass guitar
(https://freepats.zenvoid.org/ElectricGuitar/clean-electric-bass.html), released under
CC0 1.0 (public domain dedication).

One file per note, `finger-<MIDI note>.mp3`, E1 (28) to D#2 (39), but F#1 (30) and A#1 (34):
their recordings have about three times the other notes' noise in the attack, so the player
plays them from the next sample, a semitone off. Changed from the originals: levels matched on
the body of the note (0.1 to 1 s), cut to 2.6 s with a 0.5 s fade out, encoded as mono MP3 at
96 kbit/s.
`../build-sounds.py` makes them again.
