(async () => {
  const {until,check,send,resize} = PanelTest;
  const id = name => document.getElementById(name);
  async function checkToggle(field) {
    const trigger = id(field), list = id(field+'-list'), value = trigger.value;
    const caption = trigger.parentElement.previousElementSibling;
    await PanelTest.mouse(caption);
    check(list.hidden && document.activeElement!==trigger,field+' caption is passive');
    await PanelTest.mouse(trigger);
    check(!list.hidden && trigger.getAttribute('aria-expanded')==='true',field+' opens');
    check([...list.children].every(option=>getComputedStyle(option).textTransform==='uppercase'),field+' options display in caps');
    const options = [...list.children];
    const visibleHeight = options.slice(0,5).reduce((total,option)=>total+option.offsetHeight,0);
    check(list.clientHeight===visibleHeight,field+' fits up to five complete options');
    check((list.scrollHeight>list.clientHeight)===(options.length>5),field+' scrolls only past five options');
    const downward = list.getBoundingClientRect().top >= trigger.getBoundingClientRect().bottom - 1;
    await PanelTest.mouse(trigger);
    check(list.hidden && trigger.getAttribute('aria-expanded')==='false',field+' closes on second click');
    check(trigger.value===value,field+' preserves selection');
    check(downward,field+' opens below the trigger');
  }
  async function choose(field,value) {
    id(field).click();
    const list = id(field+'-list');
    check(!list.hidden,field+' opens');
    const option = [...list.children].find(item=>item.value===value);
    check(!!option,field+' choice '+value);
    await PanelTest.mouse(option);
    await until(()=>list.hidden,field+' closes after choosing');
  }
  const peer = await Luna.connect();
  try {
    if(fixture.live){
      await peer.sessions.ready();
      const s=peer.sessions.current();
      check(!!s,'live session open');
      await Promise.all([s.tracks.load(),s.buses.load(),s.context.refreshSelection(),s.playlists.load()]);
      const track=SelectionInspector.selected(s);
      if(track){
        await until(()=>!id('folder').hidden && id('name').value===track.name.value,'live selected track');
        check(id('kind').textContent===SelectionInspector.kind(track)+' track','live track type');
        const lane=track.trackType && s.playlistFor(track);
        if(lane){
          await Promise.all([lane.clips.load(),lane.compiledClips.load()]);
          const segment=selectedClipSegment(s,track,lane),clip=segment && lane.clips.byId(segment.clipUid.value);
          await until(()=>clip ? !id('clip-panel').hidden && id('clip-name').value===clip.name.value : id('clip-panel').hidden,'live clip visibility and name');
        }
      }else await until(()=>id('folder').hidden && id('status').textContent.startsWith('Select'),'live empty selection');
      send({pass:'Real LUNA selection matches an independent client'});
      return;
    }
    const s = await peer.session();await s.ready();
    const f = await s.newFolder({name:'Rooms',mode:'container'});
    const [t] = await s.newTrack({name:'Close mic',trackType:'audio',folderUid:f.id});
    await s.context.selectionTracks.set([f.id]);await s.context.lastSelectedTrack.set(f.id);
    await until(()=>!id('folder').hidden && id('name').value==='Rooms');
    await until(()=>id('members').textContent.includes('Close mic'),'member list');
    await resize(251,540);
    check(document.documentElement.scrollWidth===document.documentElement.clientWidth,'narrow width');
    await f.setFolderMode('summing');await until(()=>id('mode').value==='summing');
    await checkToggle('mode');
    await choose('mode','container');
    await until(()=>f.folderMode.value==='container' && !id('mode').disabled);
    function editAppearance(field){
      const style=getComputedStyle(field),selection=getComputedStyle(field,'::selection');
      return [style.outlineStyle,style.backgroundColor,style.caretColor,selection.backgroundColor,selection.color].join('|');
    }
    id('name').dispatchEvent(new MouseEvent('dblclick'));
    const renameAppearance=editAppearance(id('name'));id('name').value='Ambience';
    id('name').dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',cancelable:true}));
    await until(()=>f.name.value==='Ambience' && !id('name').disabled);
    id('name').dispatchEvent(new MouseEvent('dblclick'));id('name').value='Discard';
    id('name').dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',cancelable:true}));
    await until(()=>id('name').value==='Ambience');
    await t.name.set('Far mic');await until(()=>id('members').textContent.includes('Far mic'));
    await s.context.selectionTracks.set([t.id]);await until(()=>id('kind').textContent==='Audio track' && id('name').value==='Far mic');
    check(id('bus-settings').hidden && !id('audio-settings').hidden,'audio fields');
    await until(()=>id('version').value===t.playlistUid.value && id('groups').textContent==='None');
    panelMockEngine.setValue(t.path,'follows','ticks');
    await until(()=>id('tempo').value==='ticks' && !id('tempo').disabled);
    const beat=Luna.TICKS_PER_BEAT;
    panelMockEngine.addSource(s.sessionPackageUid.value,'qa_source',{name:'Pulse.wav',lengthNs:2e9});
    const pkg=s.sessionPackageUid.value, sourceId='qa_source';
    const addTempo=bpm=>panelMockEngine.addAnalysis(pkg,sourceId,'tempo',{data:{tempoData:[{bpm}]}});
    const addInstrument=instrument=>panelMockEngine.addAnalysis(pkg,sourceId,'instrument',{instrument});
    addTempo(108);addInstrument('Piano');
    const analysisReads=kind=>panelMockEngine.requests.filter(request=>
      request.path.startsWith('/workspace/sessions/'+pkg+'/audio/'+sourceId+'/analysis/'+kind+'/file/data?')).length;
    const audioLane=s.playlistFor(t);
    const watched=path=>inspectorTestWatches[0].some(w=>w.active && w.path===path);
    const timingPaths=[s.musical.tempoMap.path,s.musical.timeSignatures.path];
    const clipPaths=[audioLane.compiledClips.path,...timingPaths];
    const a=await s.insertClip({trackUid:t.id,sourceUid:'qa_source',startTick:beat,stopTick:3*beat,name:'Room pulse'});
    await s.selectTimeline({tracks:[t],startTick:beat,stopTick:beat});
    check(id('clip-panel').hidden,'cursor hides all clip controls');
    await s.selectTimeline({tracks:[t],startTick:beat,stopTick:3*beat});
    await until(()=>!id('clip-panel').hidden && id('clip-name').value==='Room pulse','single audio clip');
    await until(()=>id('candidate').textContent.includes('108') && id('clip-instrument').textContent==='Piano','initial analysis');
    check(analysisReads('tempo')===1 && analysisReads('instrument')===1,'one initial read per analysis: '+[analysisReads('tempo'),analysisReads('instrument')]);
    addTempo(96);
    await until(()=>id('candidate').textContent.includes('96'),'updated tempo');
    check(analysisReads('tempo')===2 && analysisReads('instrument')===1,'tempo update reads only tempo');
    addInstrument('Drums');
    await until(()=>id('clip-instrument').textContent==='Drums','updated instrument');
    check(analysisReads('tempo')===2 && analysisReads('instrument')===2,'instrument update reads only instrument');
    check(clipPaths.every(watched),'audio clip acquires compiled clips and timing');
    check(!id('audio-settings').hidden && (id('folder').compareDocumentPosition(id('clip-panel')) & Node.DOCUMENT_POSITION_FOLLOWING),'track above clip');
    check(document.documentElement.scrollWidth===document.documentElement.clientWidth,'clip fits narrow dock');
    panelMockEngine.setValue(t.path,'alg_type',1);
    panelMockEngine.setValue(a.path,'alg_type','varispeed');
    await until(()=>id('warp').value==='monophonic' && id('clip-warp').value==='varispeed',
      'track field keeps its own algorithm after a clip override');
    panelMockEngine.setValue(a.path,'alg_type','undefined');
    await until(()=>id('clip-warp').textContent==='Default' && id('warp').value==='monophonic',
      'clip field shows its own default');
    for(const width of [318,251,220]){
      await resize(width,850);
      check(document.documentElement.scrollWidth===document.documentElement.clientWidth,'compact panel fits '+width);
      const rect=selector=>document.querySelector(selector).getBoundingClientRect();
      const left=rect('#clip-align'),right=rect('#clip-set-tempo'),reset=rect('#clip-reset');
      check(left.top===right.top && left.right<=right.left && reset.top>=left.bottom &&
        reset.left===left.left && reset.right===right.right,'compact tempo actions at '+width);
      for(const button of [id('clip-align'),id('clip-set-tempo')]){
        const label=button.querySelector('.short-label');
        const range=document.createRange();
        range.selectNodeContents(label);
        const text=range.getBoundingClientRect(),box=button.getBoundingClientRect();
        check(text.width>0 && text.left>=box.left && text.right<=box.right &&
          text.top>=box.top && text.bottom<=box.bottom,'tempo label fits '+button.id+' at '+width);
      }
      if(width<=251){
        const page=document.documentElement;
        check(page.scrollHeight<=page.clientHeight && rect('#clip-instrument').bottom<=page.clientHeight,
          'expanded Source Info fits without scrolling at '+width);
      }
      const times=[...id('clip-time').children].map(el=>el.getBoundingClientRect());
      check(times.length===3 && times[0].right<=times[1].left && times[1].right<=times[2].left &&
        Math.max(...times.map(r=>r.top))<Math.min(...times.map(r=>r.bottom)),'three timing columns at '+width);
    }
    await resize(251,540);
    await checkToggle('clip-warp');
    await checkToggle('warp');
    id('warp').click();
    check([...id('warp-list').children].map(button=>button.value).join(',')===
      'ua_stretch,polyphonic,monophonic,varispeed,razor_blade','verified track warp choices');
    id('warp').click();
    id('clip-name').dispatchEvent(new MouseEvent('dblclick'));
    check(getComputedStyle(id('clip-name')).webkitUserSelect==='text','active name allows selection');
    id('clip-name').value='Renamed pulse';id('clip-name').dispatchEvent(new KeyboardEvent('keydown',{key:'Enter'}));
    await until(()=>a.name.value==='Renamed pulse' && !id('clip-mute').disabled,'clip rename');
    await PanelTest.mouse(id('clip-mute'));
    await until(()=>a.muted.value===true && id('clip-mute').getAttribute('aria-pressed')==='true','clip mute');
    const grid=id('clip-grid'),modifier=id('clip-modifier');
    grid.click();
    check([...id('clip-grid-list').children].map(b=>b.value).join(',')==='unknown,bar,1_2,1_4,1_8,1_16,1_32,1_64,snap','all divisions and follow snap');
    grid.click();check(id('clip-grid-list').hidden,'repeat grid click closes');
    await choose('clip-grid','1_64');await until(()=>grid.value==='1_64' && !modifier.disabled);
    await choose('clip-modifier','triplet');await until(()=>modifier.value==='triplet' && !grid.disabled);
    await s.context.gridEnable.set(true);await s.context.grid.set('1_8');panelMockEngine.setValue(s.context.path,'grid_modifier','dotted');
    await choose('clip-grid','snap');
    await until(()=>grid.textContent.includes('1/8') && modifier.value==='dotted' && modifier.disabled);
    await choose('clip-grid','1_16');
    await until(()=>grid.value==='1_16' && !modifier.disabled && modifier.value==='triplet');
    panelMockEngine.setValue(a.path,'pitch',1);
    const pitch=id('clip-pitch');
    await until(()=>!pitch.disabled && pitch.value==='0.0','pitch ready');
    pitch.scrollIntoView({block:'center'});
    const rect=pitch.getBoundingClientRect(),x=Math.round(rect.left+rect.width/2),y=Math.round(rect.top+rect.height/2);
    const moveMouse=(mouse,offset)=>send({mouse,x,y:y+offset});
    moveMouse('down',0);moveMouse('drag',-12);
    await until(()=>Math.abs(a.property('pitch').value-2**(.4/12))<.00001,'live pitch before mouse-up');
    moveMouse('drag',-24);moveMouse('drag',-18);moveMouse('up',-18);
    await until(()=>Math.abs(a.property('pitch').value-2**(.6/12))<.00001 && !id('clip-mute').disabled,'final scrub value');
    // A time-based clip spanning two tempos can change length in ticks. The host
    // can publish its new selection before the compiled clip arrives at that range.
    const originalEdit=panelMockEngine.clipEdit;
    panelMockEngine.clipEdit=function(base,command,args){
      if(command!=='move_clips')return originalEdit.call(this,base,command,args);
      const start=args.location,stop=3*beat+Math.round((start-beat)*.75);
      this.setValue(s.context.path,'selection_start',start);
      this.setValue(s.context.path,'selection_stop',stop);
      setTimeout(()=>{
        this.setValue(a.path,'start',start);
        this.setValue(a.path,'stop',stop);
      },75);
      return null;
    };
    try{
      const start=id('clip-start');
      start.scrollIntoView({block:'center'});
      const box=start.getBoundingClientRect(),x=box.left+box.width/2,y=box.top+box.height/2;
      const mouse=(phase,offset)=>send({mouse:phase,x:Math.round(x),y:Math.round(y)+offset});
      mouse('down',0);mouse('drag',-12);
      await until(()=>a.start.value===beat+4*Luna.TICKS_PER_DISPLAY_TICK,'first Start move');
      mouse('drag',-24);
      await until(()=>a.start.value===beat+8*Luna.TICKS_PER_DISPLAY_TICK,'held Start keeps tracking');
      mouse('drag',0);mouse('up',0);
      await until(()=>a.start.value===beat && a.stop.value===3*beat && !id('clip-mute').disabled &&
        !id('clip-panel').hidden,'Start returns to original position with clip selected');
    }finally{panelMockEngine.clipEdit=originalEdit;}
    check(getComputedStyle(id('clip-time')).webkitUserSelect==='none','caption drag selection suppressed');
    const selectAll=new KeyboardEvent('keydown',{key:'a',metaKey:true,cancelable:true,bubbles:true});
    document.body.dispatchEvent(selectAll);check(selectAll.defaultPrevented,'page select all suppressed');
    await s.selectTimeline({tracks:[t],startTick:beat+1,stopTick:3*beat});
    await until(()=>id('clip-panel').hidden && !id('audio-settings').hidden,'partial range hides clip');
    check(timingPaths.every(path=>!watched(path)),'partial range releases clip timing');
    const b=await s.insertClip({trackUid:t.id,sourceUid:'qa_source',startTick:4*beat,stopTick:6*beat,name:'Second clip'});
    await s.selectTimeline({tracks:[t],startTick:beat,stopTick:6*beat});
    await until(()=>id('clip-panel').hidden,'multiple clips hidden');
    await s.selectTimeline({tracks:[t],startTick:beat,stopTick:3*beat});
    await until(()=>id('clip-name').value==='Renamed pulse' && !id('clip-panel').hidden);
    id('clip-name').dispatchEvent(new MouseEvent('dblclick'));id('clip-name').value='Uncommitted';
    await s.selectTimeline({tracks:[t],startTick:4*beat,stopTick:6*beat});
    await until(()=>id('clip-name').value==='Second clip' && id('clip-name').readOnly);
    check(a.name.value==='Renamed pulse' && b.name.value==='Second clip','switch cancels draft rename');
    await s.selectTimeline({tracks:[t],startTick:4*beat,stopTick:4*beat});await until(()=>id('clip-panel').hidden);
    check(clipPaths.every(path=>!watched(path)),'audio cursor releases compiled clips and timing');
    check(watched(audioLane.clips.path) && watched(a.path),'audio header retains track warp watchers');
    const before=analysisReads('instrument');
    addInstrument('Bass');
    await panelMockEngine.settled();
    check(analysisReads('instrument')===before,'hidden clip does not read analysis changes');
    await s.selectTimeline({tracks:[t],startTick:beat,stopTick:3*beat});
    await until(()=>id('clip-instrument').textContent==='Bass' && !id('clip-panel').hidden,'reselection reads current analysis');
    check(analysisReads('instrument')===before+1,'one instrument read on reselection');
    await s.selectTimeline({tracks:[t],startTick:beat,stopTick:beat});
    await until(()=>id('clip-panel').hidden && clipPaths.every(path=>!watched(path)),'header releases clip streams again');
    await checkToggle('tempo');
    id('tempo').click();
    check(id('tempo-list').querySelector('[aria-pressed=true]').textContent==='Follow tempo','current tempo marked');
    id('tempo-list').dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}));
    check(id('tempo-list').hidden && document.activeElement===id('tempo'),'tempo cancels and restores focus');
    await choose('tempo','time');
    await until(()=>t.property('follows').value==='time' && id('tempo').textContent==='Unsynced');
    await s.newPlaylists([t.id]);
    await until(()=>!id('version').disabled);
    await checkToggle('version');
    id('version').click();
    check(!id('version-list').hidden && id('version-list').children.length===2,'existing version choices');
    check([...id('version-list').children].some(row=>row.getAttribute('aria-pressed')==='true'),'active version marked');
    id('version-list').dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}));
    check(id('version-list').hidden,'version picker cancels');
    id('version').click();
    const choice=id('version-list').querySelector('[aria-pressed=true]');
    let clicked=false;
    choice.addEventListener('click',()=>{clicked=true;},{once:true});
    await PanelTest.mouse(choice);
    await until(()=>clicked && id('version-list').hidden,'native click reaches version option');
    await s.context.selectionTracks.set([f.id]);await until(()=>id('kind').textContent==='Folder track');
    await s.moveToFolder([t],null);await until(()=>id('members').textContent==='No member tracks');
    const output = await s.newBus({name:'Print Bus'});
    const bus = await s.newBus({name:'Plate Return'});
    await t.outputs.load();
    await t.outputs.byId('send_0').assign(bus);
    await s.context.selectionTracks.set([bus.id]);
    await until(()=>id('name').value==='Plate Return' && id('members').textContent.includes('Send 1'));
    check(id('members').textContent.includes('Far mic'),'live incoming send');
    check(id('kind').textContent==='Bus track' && id('mode').value==='none','aux selection');
    check(getComputedStyle(id('routing')).display==='none','folder fields hidden');
    await bus.main.retarget(output);
    await until(()=>id('output').textContent.split(', ').includes('Print Bus'));
    await t.outputs.byId('send_0').unassign();
    await until(()=>id('members').textContent==='No channels feed this bus');
    for (const value of ['container','summing','none']) {
      await choose('mode',value);
      await until(()=>bus.folderMode.value===value && !id('mode').disabled);
      check(id('kind').textContent===(value==='none'?'Bus track':'Folder track'),'header follows conversion');
    }
    check(document.documentElement.scrollWidth===document.documentElement.clientWidth,'bus panel fits narrow dock');
    const [keys]=await s.newTrack({trackType:'instrument',name:'Stage piano'});
    panelMockEngine.setValue(keys.path,'midi_input_source','All');
    panelMockEngine.setValue(keys.path,'midi_input_channel',0);
    panelMockEngine.addNode('/plugins/qa.piano',{properties:{name:'Ravel'}});
    panelMockEngine.addNode(keys.path+'/effects/instrument',{properties:{plugin_name:null,plugin_id:'qa.piano'}});
    const selectTrack=async(track)=>{await s.context.selectionTracks.set([track.id]);await s.context.lastSelectedTrack.set(track.id);};
    await selectTrack(keys);
    await until(()=>!id('instrument-settings').hidden && id('instrument-name').textContent==='Ravel' && !id('midi-input').disabled);
    check(id('audio-settings').hidden && id('clip-panel').hidden && id('bus-settings').hidden,'instrument track scope');
    await checkToggle('midi-channel');
    await choose('midi-channel','1');await until(()=>keys.property('midi_input_channel').value===1 && !id('midi-input').disabled);
    await choose('midi-input','Stage Keys');await until(()=>keys.property('midi_input_source').value==='Stage Keys');
    await keys.property('midi_input_channel').set(0);await until(()=>id('midi-channel').textContent==='All channels');
    await s.newPlaylists([keys.id]);await until(()=>!id('instrument-version').disabled);
    const first=SelectionInspector.trackVersions(s,keys)[0];
    await choose('instrument-version',first.id);await until(()=>keys.playlistUid.value===first.id);
    const active=()=>inspectorTestWatches[0].filter(w=>w.active);
    const slot=keys.path+'/effects/instrument';
    check(active().some(w=>w.path===slot && !w.recursive),'selected instrument slot watched');
    check(!active().some(w=>w.path===s.path || /\/(meters|controls|compiled_clips|tempo_map|outputs|groups)(\/|$)/.test(w.path)),'idle instrument omits session, audio and mixer streams');
    const midiLane=s.playlistFor(keys);
    const {clip:chords}=await midiLane.createNotes([{pitch:60,velocity:80,startTick:beat/8,stopTick:beat/2},
      {pitch:67,velocity:100,startTick:beat+beat/8,stopTick:beat*1.5}]);
    await chords.name.set('Keys intro');await chords.midi.ready();
    const selectMidi=(lo,hi)=>s.selectTimeline({tracks:[keys],startTick:lo,stopTick:hi});
    await selectMidi(chords.start.value,chords.stop.value);
    await until(()=>!id('clip-panel').hidden && id('clip-kind').textContent==='MIDI clip' && id('note-range').textContent.includes('2 notes'));
    check(!id('instrument-settings').hidden && id('clip-name').value==='Keys intro','both sections are visible');
    check(id('clip-levels').hidden && id('clip-fades').closest('details').hidden && id('clip-quantize').textContent==='Quantize notes','MIDI controls only');
    check(id('clip-apply').disabled,'neutral note edit disabled');
    async function enter(field,value){
      const input=id(field);input.dispatchEvent(new MouseEvent('dblclick'));
      check(input===document.activeElement && editAppearance(input)===renameAppearance,'editable field matches track rename focus and selection');
      check(input.selectionStart===0 && input.selectionEnd===input.value.length,'double-click selects the editable value');
      input.value=value;
      input.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',cancelable:true}));
      await until(()=>input.readOnly && !id('clip-mute').disabled);
    }
    await enter('clip-transpose','2');await enter('clip-velocity-scale','50');
    await until(()=>!id('clip-apply').disabled);id('clip-apply').click();
    await until(()=>chords.midi.notes.items[0]?.pitch===62 && chords.midi.notes.items[1]?.velocity===50 &&
      id('clip-apply').disabled && !id('clip-panel').hidden && s.context.focus.value==='timeline','staged note edits and selection restoration');
    const {clip:secondMidi}=await midiLane.createNotes([{pitch:72,velocity:90,startTick:beat*8,stopTick:beat*9}]);
    await secondMidi.midi.ready();
    await selectMidi(chords.start.value,secondMidi.stop.value);
    await until(()=>id('clip-panel').hidden,'range spanning two MIDI clips hides the section');
    await selectMidi(chords.start.value,chords.stop.value);
    await until(()=>!id('clip-panel').hidden && !id('clip-transpose').disabled);
    await enter('clip-transpose','7');await until(()=>!id('clip-apply').disabled);
    await selectMidi(secondMidi.start.value,secondMidi.stop.value);
    await until(()=>id('note-range').textContent.includes('1 note ·') && id('clip-apply').disabled && id('clip-transpose').value==='0',
      'a different MIDI clip clears unapplied values');
    check(secondMidi.midi.notes.items[0].pitch===72,'neighbor retains its notes');
    await selectMidi(chords.start.value+1,chords.stop.value);
    await until(()=>id('clip-panel').hidden,'partial MIDI range hides the clip');
    await selectMidi(chords.start.value,chords.start.value);
    await until(()=>!active().some(w=>w.path===chords.midi.path || w.path===midiLane.compiledClips.path),'MIDI subscriptions released on cursor selection');
    await selectTrack(t);await until(()=>!id('audio-settings').hidden && !active().some(w=>w.path===slot));
    await selectTrack(keys);await until(()=>active().filter(w=>w.path===slot).length===1);
    panelMockEngine.setValue(slot,'plugin_name','Acoustic piano');await until(()=>id('instrument-name').textContent==='Acoustic piano');
    panelMockEngine.addSession('qa_other',{name:'Other session',focused:false});
    await peer.sessions.focusedUid.set('qa_other');await until(()=>!active().some(w=>w.path.startsWith(s.path+'/')));
    await peer.sessions.focusedUid.set(s.id);await until(()=>id('instrument-name').textContent==='Acoustic piano' && active().filter(w=>w.path===slot).length===1);
    check(!active().some(w=>w.path.startsWith('/sessions/qa_other/')),'old subscriptions released across session switches');
    send({pass:'MIDI clip selection, staged edits, neighboring clips and watch release; instrument routing, audio clips, buses and folders'});
  } catch(error) {send({error:String(error) + " · " + document.body.innerText + " · " + error.stack});}
  finally {await peer.close();}
})();
