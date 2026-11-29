import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInThisContext } from 'node:vm';
import '../logic.js';

const Luna = runInThisContext(readFileSync(new URL('../vendor/luna.global.js',import.meta.url),'utf8') + '\nLuna;');
const logic = globalThis.SelectionInspector;

test('folder selection, direct members, routing changes and safe edits', async () => {
  const engine = new Luna.MockEngine();
  engine.addSession('test',{name:'Inspector',tracks:[]});
  const luna = await Luna.connect({port_:engine.port()});
  try {
    const s = await luna.session(); await s.ready();
    const outer = await s.newFolder({name:'Drums',mode:'container'});
    const folder = await s.newFolder({name:'Rooms',mode:'container',folderUid:outer.id});
    const [mic] = await s.newTrack({name:'Room mic',trackType:'audio',stemFormat:'mono',folderUid:folder.id});
    await s.context.selectionTracks.set([folder.id]);await s.context.lastSelectedTrack.set(folder.id);
    await engine.settled();
    assert.equal(logic.selected(s),folder);
    const view = logic.snapshot(s,folder);
    assert.equal(view.parent,'Drums');
    assert.equal(view.mode,'container');
    assert.deepEqual(view.members,[{name:'Room mic',kind:'Audio',format:'mono'}]);
    await logic.edit(s,folder,'mode','summing');
    await logic.edit(s,folder,'name',' Room pair ');
    await engine.settled();
    assert.equal(folder.name.value,'Room pair');
    assert.equal(folder.folderMode.value,'summing');
    await logic.edit(s,folder,'name','   ');await logic.edit(s,folder,'mode','invalid');
    assert.equal(folder.name.value,'Room pair');assert.equal(folder.isFolder,true);
    await s.context.selectionTracks.set([mic.id]);await engine.settled();
    assert.equal(logic.selected(s),mic);
    await logic.edit(s,folder,'mode','container');assert.equal(folder.folderMode.value,'summing');
    await s.context.selectionTracks.set([]);await engine.settled();
    assert.equal(logic.selected(s),null);
  } finally {await luna.close();}
});

test('aux bus shows every main and send feed and converts back from a folder', async () => {
  const engine = new Luna.MockEngine();
  engine.addSession('test',{name:'Bus inspector',tracks:[]});
  const luna = await Luna.connect({port_:engine.port()});
  try {
    const s = await luna.session();
    await s.ready();
    const aux = await s.newBus({name:'Plate'});
    const [track] = await s.newTrack({name:'Room'});
    await track.outputs.load();
    await track.main.retarget(aux);
    const send = track.outputs.byId('send_1');
    await send.assign(aux);
    await s.context.selectionTracks.set([aux.id]);
    await engine.settled();
    assert.equal(logic.selected(s),aux);
    assert.deepEqual(logic.snapshot(s,aux).members.map(row=>row.format).sort(),['Main output','Send 2']);
    await logic.edit(s,aux,'mode','container');
    assert.equal(aux.isFolder,true);
    await logic.edit(s,aux,'mode','none');
    assert.equal(aux.isFolder,false);
    await send.unassign();
    assert.deepEqual(logic.snapshot(s,aux).members.map(row=>row.format),['Main output']);
  } finally { await luna.close(); }
});

test('audio warp readout distinguishes empty, uniform and mixed audio', () => {
  const clip = (type,alg) => ({property:key=>({value:key==='clip_type'?type:alg})});
  const lane = {clips:{items:[]}};
  assert.equal(logic.audioWarp(lane),'No audio');
  lane.clips.items.push(clip('audio','ua_stretch'),clip('midi',null));
  assert.equal(logic.audioWarp(lane),'LUNA Polyphonic');
  lane.clips.items.push(clip('audio','monophonic'));
  assert.equal(logic.audioWarp(lane),'Mixed');
});

test('Follow Snap resolves zoom, meter, modifier and snap off', () => {
  const snap={enabled:true,adaptive:true,grid:'1_4',modifier:'triplet',denominator:8};
  assert.deepEqual(logic.snapGrid({...snap,quarterPixels:10}),{grid:'bar',modifier:'normal'});
  assert.deepEqual(logic.snapGrid({...snap,quarterPixels:55}),{grid:'1_4',display:'1_4',modifier:'triplet'});
  assert.deepEqual(logic.snapGrid({...snap,quarterPixels:56}),{grid:'beat',display:'1_8',modifier:'normal'});
  assert.deepEqual(logic.snapGrid({...snap,enabled:false}),{grid:'unknown',modifier:'normal'});
});
