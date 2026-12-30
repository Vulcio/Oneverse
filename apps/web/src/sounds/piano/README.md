# Piano samples

The backing band's piano (issue #739), which also plays sheet music (issue #1044): the Accurate-Salamander Grand Piano V6.3 by C. Yamauchi
(https://www.ir.isas.jaxa.jp/~cyamauch/AccurateSalamander/), a remastering of Alexander Holm's
Salamander Grand Piano (a Yamaha C5), both under the Creative Commons Attribution 3.0 licence
(https://creativecommons.org/licenses/by/3.0/). Taken from Jeff Learman's FLAC copy of it,
https://github.com/jlearman/zynthian-salamander-grand.

`piano-<MIDI note>-<level>.mp3`. Changed from the originals: only every third note from C2 (36)
to C6 (84) and three of the sixteen velocity layers (5, 9 and 13, for soft, a hit and an
accent) are kept; the player plays the notes between a semitone up or down. Leading silence
trimmed, cut to 4 s with a 1 s fade out, resampled to 44.1 kHz, encoded as stereo MP3 at
96 kbit/s. `../build-sounds.py` makes them again.
