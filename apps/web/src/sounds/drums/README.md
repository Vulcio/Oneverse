# Drum samples

The drum grooves' kit (issues #105 and #738): "Virtuosity Drums" by Versilian Studios and
Karoryfer Samples (https://github.com/sfzinstruments/virtuosity_drums), released under CC0 1.0
(public domain dedication).

`<drum>-<level>-<take>.mp3`: for each drum the grooves play, three levels (0 soft, for
ghost notes; 1 a hit; 2 an accent) of two takes each, which the player alternates. Changed from
the originals: the kit's close, overhead and room microphones mixed for each hit, leading silence
trimmed, cut short with a fade out, the levels of each drum matched on their first 50 ms (the
player sets the loudness from the velocity, the layer only the tone), encoded as stereo MP3 at
112 kbit/s. `../build-sounds.py` makes them again.
