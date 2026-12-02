# SELECTION INSPECTOR

Version 1.0.2 follows the selected audio track, instrument track, bus, or folder in LUNA’s right browser. Select a bus to see its type, output destinations, parent folder, and the channels feeding it through main outputs or sends. Select a folder to see its member routing and direct members in session order.

Double-click a name to edit it. Return commits and Escape cancels. On aux buses, Folder Mode switches between Off, Container, and Summing. Choosing Off on a folder returns its direct members to the session root using LUNA’s native operation.

## Installation

Download **Selection Inspector.lunaaddon** from the GitHub release and open it in LUNA 3.1.2 or later. Open **SELECTION INSPECTOR** from the **Workflow** category to use it in the right browser.

## Screenshots

Select a clip to see its controls below the parent track. Select the track header to return to the track controls alone.

**Audio clip** · Gain, pitch, fades, tempo, and transient quantize.

![Room Variation audio clip below its Room Kit track, with the waveform visible in the arranger](tests/screenshots/01-audio-clip.png)

**MIDI clip** · Timing, note transpose, velocity scale, and note quantize.

![Verse Chords MIDI clip below the Velvet Keys instrument track, with notes visible in the arranger](tests/screenshots/02-midi-clip.png)

| Audio track | Instrument track |
| --- | --- |
| ![Room Kit tempo mode, warp algorithm, track version, and edit group](tests/screenshots/03-audio-track.png) | ![Velvet Keys instrument, MIDI input, input channel, and track version](tests/screenshots/04-instrument-track.png) |

| Aux bus | Folder |
| --- | --- |
| ![Rhythm Bus routing and the two tracks feeding it](tests/screenshots/05-aux-bus.png) | ![Rhythm Section container folder and its two member tracks](tests/screenshots/06-folder.png) |

## Track and clip controls

On audio tracks, double-click the header to rename, choose a tempo mode, or switch between existing track versions. The Warp Algorithm menu sets the selected audio track’s algorithm and applies it to its clips, including when edit grouping is on. The track field always shows the track’s own setting. Choose that setting again to apply it to clips with individual overrides. You can also set it on an empty track. Undo reverts the change in one step. The panel shows edit-group membership.

On instrument tracks, double-click the header to rename. The panel shows the loaded instrument and lets you choose a MIDI input, input channel, or existing track version.

Selecting a single visible audio clip adds its inspector directly beneath the track. LUNA reports the playlist and time range. A cursor, partial range, or selection spanning several clips hides the section. A range matching one complete visible segment is treated as a clip selection.

Double-click a value to type, drag vertically to hear and see changes as you move, or Option-click gain, pitch, fade and quantize values to reset them. Pitch steps by 0.1 semitone. Warp Type sets the algorithm for the selected audio clip. Neighboring clips and the track default keep their settings. Fade curve and shape require an existing fade. Set Session Tempo changes the starting tempo event. Quantize Transients can be applied repeatedly.

Selecting one complete visible MIDI segment on an instrument track opens its clip section. Double-click its name to rename, toggle Mute, or edit Start and End. Stage a transpose and velocity scale, then choose Apply to Notes to edit the notes starting within the segment in one undo step. Quantize Notes uses the grid, modifier, swing, strength and range settings and can be applied repeatedly.

## Development

Run `node --test tests/add-on.test.js` for the mock-engine tests. The panel includes the browser SDK. To build a package from the source directory, use the LUNA Builder SDK 3.1.2 CLI and run `ua-builder pack . --out "Selection Inspector.lunaaddon"`.

The WebKit and disposable-session checks are in `tests/webkit` and `tests/live`. The live checks require macOS and a running LUNA session. The SDK license and notices are in `vendor`.
