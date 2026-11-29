import assert from 'node:assert/strict';
import {mkdtemp} from 'node:fs/promises';
import {homedir,tmpdir} from 'node:os';
import {dirname,join} from 'node:path';
import {pathToFileURL} from 'node:url';
import '../../logic.js';

async function run() {
  const sdk=process.env.LUNA_SDK_CLI ? dirname(process.env.LUNA_SDK_CLI) :
    join(homedir(),'.codex/plugins/cache/luna-builder-sdk/ua-luna-builder/3.1.2/sdk');
  const {Luna}=await import(pathToFileURL(join(sdk,'index.js')));
  const driver=await Luna.connect();
  let scratch,observer,original;
  try {
    await driver.sessions.ready();
    const session=driver.sessions.current();
    await session?.reload({children:false,flatvalue:true});
    assert(!session?.transport.playing.value,'Stop playback before the disposable-session suite');
    original=session?.sessionPackageUid.value;
    const directoryPath=await mkdtemp(join(tmpdir(),'selection-inspector-qa-'));
    scratch=await driver.sessions.create({name:'Selection Inspector regression',directoryPath});
    await driver.sessions.focusedUid.set(scratch.id);
    await scratch.ready();
    const folder=await scratch.newFolder({name:'Group',mode:'container'});
    const bus=await scratch.newBus({name:'Return'});
    const [audio]=await scratch.newTrack({name:'Mic',trackType:'audio',folderUid:folder.id});
    const [keys]=await scratch.newTrack({name:'Keys',trackType:'instrument',folderUid:folder.id});
    const lane=scratch.playlistFor(keys);
    const {clip}=await lane.createNotes([{pitch:60,velocity:80,startTick:0,stopTick:Luna.TICKS_PER_BEAT}]);
    observer=await Luna.connect();
    await observer.sessions.ready();
    const other=observer.sessions.current();
    assert.equal(other.id,scratch.id);
    await other.ready();
    for(const [channel,kind] of [[folder,'Folder'],[bus,'Bus'],[audio,'Audio'],[keys,'Instrument']]){
      await scratch.selectTimeline({tracks:[channel],startTick:0,stopTick:0});
      await Luna.settle(()=>SelectionInspector.selected(other)?.id===channel.id,'independent track selection');
      assert.equal(SelectionInspector.kind(SelectionInspector.selected(other)),kind);
    }
    await scratch.selectTimeline({tracks:[keys],startTick:clip.start.value,stopTick:clip.stop.value});
    await SelectionInspector.edit(scratch,keys,'name','Keyboard');
    await Luna.settle(()=>other.tracks.byId(keys.id).name.value==='Keyboard','track rename');
    await other.context.refreshSelection();
    assert.deepEqual([other.context.selectionStart.value,other.context.selectionStop.value],[clip.start.value,clip.stop.value]);
    console.log('Disposable session passed for track kinds, MIDI range and rename');
  } finally {
    try {
      await observer?.close();
      if(scratch)await scratch.close();
      if(scratch && original)await driver.sessions.openOrFocus(original);
    } finally {await driver.close();}
  }
}
if(process.env.UA_LIVE==='1')await run();
