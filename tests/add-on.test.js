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

test('warp edits apply to one selected audio track and ignore stale or protected targets', async () => {
  const track = {id:'t',trackType:{value:'audio'},frozen:{value:false},property:()=>({value:-1})};
  const lane = {clips:{items:[]}};
  const calls = [];
  const session = {id:'s',context:{selectionTracks:{value:['t']},lastSelectedTrack:{value:'t'}},
    tracks:{byId:id=>id==='t'?track:null},buses:{byId:()=>null},playlistFor:()=>lane,
    command:(...args)=>calls.push(args)};
  await logic.edit(session,track,'warp','varispeed');
  assert.deepEqual(calls,[['set_alg_type',{session_uid:'s',track_uid:'t',context_type:'main',
    suppress_groups:true,alg_type:'varispeed',warp_commit_type:'none'}]]);
  track.property=()=>({value:4});
  assert.equal(logic.trackWarpKey(4),'varispeed');
  await logic.edit(session,track,'warp','varispeed');
  lane.clips.items.push({clipType:{value:'audio'},property:()=>({value:'monophonic'})});
  await logic.edit(session,track,'warp','varispeed');
  assert.equal(calls.length,2,'choosing the current track algorithm clears a clip override');
  lane.clips.items=[];
  await logic.edit(session,track,'warp','clip_effect');
  track.frozen.value=true;
  await logic.edit(session,track,'warp','polyphonic');
  track.frozen.value=false;
  lane.clips.items.push({property:()=>({value:'ara'})});
  await logic.edit(session,track,'warp','polyphonic');
  lane.clips.items=[];
  session.context.selectionTracks.value=[];
  await logic.edit(session,track,'warp','polyphonic');
  assert.equal(calls.length,2);
});

test('clip warp sends one explicit clip UID and skips repeated and protected edits', async () => {
  const calls = [];
  const session = {id:'session',command:(...args)=>calls.push(args)};
  const track = {trackType:{value:'audio'},frozen:{value:false}};
  const algorithm = {value:'varispeed'};
  const clip = {id:'target',clipType:{value:'audio'},property:()=>algorithm};
  await logic.setClipWarp(session,track,clip,'varispeed');
  await logic.setClipWarp(session,track,clip,'monophonic');
  algorithm.value='ara';
  await logic.setClipWarp(session,track,clip,'polyphonic');
  assert.deepEqual(calls,[['set_alg_type',{session_uid:'session',context_type:'main',
    clip_uids:['target'],suppress_groups:true,alg_type:'monophonic',warp_commit_type:'none'}]]);
});

test('Follow Snap resolves zoom, meter, modifier and snap off', () => {
  const snap={enabled:true,adaptive:true,grid:'1_4',modifier:'triplet',denominator:8};
  assert.deepEqual(logic.snapGrid({...snap,quarterPixels:10}),{grid:'bar',modifier:'normal'});
  assert.deepEqual(logic.snapGrid({...snap,quarterPixels:55}),{grid:'1_4',display:'1_4',modifier:'triplet'});
  assert.deepEqual(logic.snapGrid({...snap,quarterPixels:56}),{grid:'beat',display:'1_8',modifier:'normal'});
  assert.deepEqual(logic.snapGrid({...snap,enabled:false}),{grid:'unknown',modifier:'normal'});
});
